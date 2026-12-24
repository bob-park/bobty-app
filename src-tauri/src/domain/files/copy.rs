//! Copies one file so that an existing one is never left broken.

use crate::domain::ssh::{EntryKind, Remote, RemotePath, RemoteWriter};
use crate::shared::error::{AppError, AppResult};
use std::io;
use std::path::Path;
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::watch;
use uuid::Uuid;

/// Asks a running copy to stop. Cheap to clone.
#[derive(Clone)]
pub struct CancelFlag(watch::Sender<bool>);

impl CancelFlag {
    pub fn new() -> Self {
        Self(watch::Sender::new(false))
    }

    pub fn cancel(&self) {
        self.0.send_replace(true);
    }

    pub fn is_cancelled(&self) -> bool {
        *self.0.borrow()
    }

    /// Runs `work` unless cancelled meanwhile.
    pub async fn guard<T>(&self, work: impl Future<Output = AppResult<T>>) -> AppResult<T> {
        let mut changes = self.0.subscribe();
        tokio::select! {
            biased;
            _ = changes.wait_for(|cancelled| *cancelled) => Err(AppError::Cancelled),
            result = work => result,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Replace {
    /// Fails when the target exists.
    No,
    /// The old file stays complete until the new one is.
    Safely,
    /// Empties the old file first. Only after the user agreed.
    Directly,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Done,
    /// `Safely` isn't possible here. Nothing was changed.
    NeedsDirect,
}

type OnBytes<'a> = &'a (dyn Fn(u64) + Sync);

const BUFFER: usize = 256 * 1024;

pub fn io_error(e: io::Error) -> AppError {
    match e.kind() {
        io::ErrorKind::NotFound => AppError::NotFound,
        io::ErrorKind::PermissionDenied => AppError::PermissionDenied,
        io::ErrorKind::AlreadyExists => AppError::AlreadyExists,
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => AppError::NoSpace,
        _ => AppError::Io(e),
    }
}

/// `job` names the unfinished file, so it must be this file's alone. Trying again with the same
/// one cleans up after a lost connection.
pub async fn upload(
    r: &Remote,
    from: &Path,
    to: &RemotePath,
    how: Replace,
    job: Uuid,
    on_bytes: OnBytes<'_>,
    cancel: &CancelFlag,
) -> AppResult<Outcome> {
    let mut source = fs::File::open(from).await.map_err(io_error)?;
    let found = source.metadata().await.map_err(io_error)?;
    if how == Replace::Directly {
        let writer = r.overwrite(to).await?;
        send(&mut source, found.len(), writer, on_bytes, cancel).await?;
        return Ok(Outcome::Done);
    }

    let mut target = to.clone();
    let mut old = None;
    if how == Replace::Safely {
        // Behind a link, the file it leads to is replaced.
        target = r.resolve(to).await?;
        let entry = r.lstat(&target).await?.ok_or(AppError::NotFound)?;
        if entry.kind != EntryKind::File {
            return Err(AppError::AlreadyExists);
        }
        old = Some(entry);
    }
    let folder = target.parent().ok_or(AppError::AlreadyExists)?;
    let part = folder.join(part_name(job).as_bytes());
    let aside = folder.join(format!(".bobty-{job}.old").as_bytes());

    // Nobody else may read the new content before it has the old file's mode.
    let mode = if old.is_some() {
        0o600
    } else {
        mode_of(&found)
    };
    let mut again = false;
    let writer = match r.create_new(&part, mode).await {
        Err(AppError::PermissionDenied) if old.is_some() => return Ok(Outcome::NeedsDirect),
        Err(AppError::Remote(_)) if r.lstat(&part).await?.is_some() => {
            again = true;
            // The last try stopped between the two renames below. The old file comes back first,
            // so that the user is asked again and its mode is known.
            if how == Replace::No
                && r.lstat(&target).await?.is_none()
                && r.lstat(&aside).await?.is_some()
            {
                r.rename_new(&aside, &target).await?;
                r.remove_file(&part).await?;
                return Err(AppError::AlreadyExists);
            }
            r.remove_file(&part).await?;
            r.create_new(&part, mode).await?
        }
        writer => writer?,
    };
    let work = async {
        if let Some(old) = &old {
            let new = r.lstat(&part).await?.ok_or(AppError::NotFound)?;
            if new.owner != old.owner {
                return Ok(Outcome::NeedsDirect);
            }
        }
        let sent = send(&mut source, found.len(), writer, on_bytes, cancel).await?;
        let arrived = r.lstat(&part).await?.map(|e| e.size);
        if arrived != Some(sent) {
            return Err(AppError::Remote(format!("{arrived:?} of {sent} bytes")));
        }
        // From here on it isn't cancelled: the swap must not stop halfway.
        let Some(old) = &old else {
            r.rename_new(&part, &target).await?;
            return Ok(Outcome::Done);
        };
        if let Some(mode) = old.mode {
            r.set_mode(&part, mode).await?;
        }
        if !r.rename_over(&part, &target).await? {
            match r.rename_new(&target, &aside).await {
                // It may have happened all the same.
                Err(AppError::Disconnected) => return Err(AppError::ReplaceInterrupted),
                moved => moved?,
            }
            if let Err(e) = r.rename_new(&part, &target).await {
                let back = r.rename_new(&aside, &target).await;
                return Err(back.map_or(AppError::ReplaceInterrupted, |()| e));
            }
            again = true;
        }
        Ok(Outcome::Done)
    };
    let result = work.await;
    if matches!(result, Ok(Outcome::Done)) {
        if again && let Err(e) = r.remove_file(&aside).await {
            log::info!("no old file removed: {e}");
        }
    } else if !matches!(result, Err(AppError::ReplaceInterrupted))
        // Otherwise the next try needs it, to see what happened.
        && let Err(e) = r.remove_file(&part).await
    {
        log::warn!("an unfinished file stays on the server: {e}");
    }
    result
}

/// Sends `size` bytes, however long the file has become since. Returns how many were sent.
async fn send(
    source: &mut fs::File,
    size: u64,
    mut writer: RemoteWriter,
    on_bytes: OnBytes<'_>,
    cancel: &CancelFlag,
) -> AppResult<u64> {
    let mut source = source.take(limit(size));
    let mut buffer = vec![0; BUFFER];
    let mut sent = 0;
    loop {
        let n = source.read(&mut buffer).await.map_err(io_error)?;
        if n == 0 {
            break;
        }
        cancel.guard(writer.write_all(&buffer[..n])).await?;
        sent += n as u64;
        on_bytes(n as u64);
    }
    cancel.guard(writer.finish()).await?;
    whole(sent, size)
}

pub async fn download(
    r: &Remote,
    from: &RemotePath,
    to: &Path,
    how: Replace,
    job: Uuid,
    on_bytes: OnBytes<'_>,
    cancel: &CancelFlag,
) -> AppResult<Outcome> {
    let found = r.stat(from).await?.ok_or(AppError::NotFound)?;
    if how == Replace::Directly {
        let mut file = fs::OpenOptions::new();
        let mut file = file
            .write(true)
            .truncate(true)
            .open(to)
            .await
            .map_err(io_error)?;
        receive(r, from, found.size, &mut file, on_bytes, cancel).await?;
        return Ok(Outcome::Done);
    }

    let mut target = to.to_path_buf();
    let mut old = None;
    if how == Replace::Safely {
        target = fs::canonicalize(to).await.map_err(io_error)?;
        let found = fs::metadata(&target).await.map_err(io_error)?;
        if !found.is_file() {
            return Err(AppError::AlreadyExists);
        }
        old = Some(found);
    }
    let folder = target.parent().ok_or(AppError::AlreadyExists)?;
    let part = folder.join(part_name(job));
    let _ = fs::remove_file(&part).await;
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(if old.is_some() {
        0o600
    } else {
        found.mode.unwrap_or(0o666) & 0o777
    });
    let mut file = match options.open(&part).await.map_err(io_error) {
        Err(AppError::PermissionDenied) if old.is_some() => return Ok(Outcome::NeedsDirect),
        file => file?,
    };
    let work = async {
        if let Some(old) = &old {
            let new = file.metadata().await.map_err(io_error)?;
            if owner(&new) != owner(old) {
                return Ok(Outcome::NeedsDirect);
            }
        }
        receive(r, from, found.size, &mut file, on_bytes, cancel).await?;
        // Windows doesn't rename an open file.
        drop(file);
        match &old {
            Some(old) => fs::set_permissions(&part, old.permissions())
                .await
                .map_err(io_error)?,
            // ponytail: a file that appears between this check and the rename is lost. The systems
            // have no common "rename unless it exists".
            None if fs::symlink_metadata(&target).await.is_ok() => {
                return Err(AppError::AlreadyExists);
            }
            None => {}
        }
        fs::rename(&part, &target).await.map_err(io_error)?;
        Ok(Outcome::Done)
    };
    let result = work.await;
    if !matches!(result, Ok(Outcome::Done))
        && let Err(e) = fs::remove_file(&part).await
    {
        log::warn!("an unfinished file stays: {e}");
    }
    result
}

async fn receive(
    r: &Remote,
    from: &RemotePath,
    size: u64,
    file: &mut fs::File,
    on_bytes: OnBytes<'_>,
    cancel: &CancelFlag,
) -> AppResult<()> {
    let mut reader = cancel.guard(r.read(from)).await?;
    let mut buffer = vec![0; BUFFER];
    let mut left = limit(size);
    let mut received = 0;
    while left > 0 {
        let most = left.min(BUFFER as u64) as usize;
        let n = cancel.guard(reader.read(&mut buffer[..most])).await?;
        if n == 0 {
            break;
        }
        file.write_all(&buffer[..n]).await.map_err(io_error)?;
        left -= n as u64;
        received += n as u64;
        on_bytes(n as u64);
    }
    whole(received, size)?;
    file.flush().await.map_err(io_error)?;
    file.sync_all().await.map_err(io_error)
}

/// A file that grows, like a log, is copied up to the size it had. Size 0 may mean "unknown", as
/// in `/proc`.
fn limit(size: u64) -> u64 {
    if size == 0 { u64::MAX } else { size }
}

fn whole(copied: u64, size: u64) -> AppResult<u64> {
    if copied < size {
        Err(AppError::SourceChanged)
    } else {
        Ok(copied)
    }
}

fn part_name(job: Uuid) -> String {
    format!(".bobty-{job}.part")
}

/// For a new file on the server. Its umask still applies.
fn mode_of(_found: &std::fs::Metadata) -> u32 {
    #[cfg(unix)]
    return std::os::unix::fs::MetadataExt::mode(_found) & 0o777;
    #[cfg(not(unix))]
    0o666
}

#[cfg(unix)]
fn owner(m: &std::fs::Metadata) -> (u32, u32) {
    use std::os::unix::fs::MetadataExt;
    (m.uid(), m.gid())
}

#[cfg(not(unix))]
fn owner(_: &std::fs::Metadata) {}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::domain::ssh::test_sftp::{SftpOptions, TestFiles};
    use std::fs;
    use std::os::unix::fs::{PermissionsExt, symlink};
    use std::sync::atomic::{AtomicU64, Ordering};

    const BIG: usize = 3 * 1024 * 1024;

    /// This computer's folder, and a server.
    struct Case {
        files: TestFiles,
        local: tempfile::TempDir,
    }

    impl Case {
        async fn new(options: SftpOptions) -> Self {
            Self {
                files: TestFiles::start(options).await,
                local: tempfile::tempdir().unwrap(),
            }
        }

        async fn up(&self, how: Replace) -> Result<Outcome, &'static str> {
            let (from, to) = (self.local.path().join("a"), self.files.path("a"));
            let (id, flag) = (Uuid::new_v4(), CancelFlag::new());
            let r = upload(&self.files.remote, &from, &to, how, id, &|_| {}, &flag).await;
            r.map_err(|e| e.code())
        }

        async fn down(&self, how: Replace) -> Result<Outcome, &'static str> {
            let (from, to) = (self.files.path("a"), self.local.path().join("a"));
            let (id, flag) = (Uuid::new_v4(), CancelFlag::new());
            let r = download(&self.files.remote, &from, &to, how, id, &|_| {}, &flag).await;
            r.map_err(|e| e.code())
        }

        fn write(&self, local: &[u8], server: &[u8]) {
            fs::write(self.local.path().join("a"), local).unwrap();
            fs::write(self.files.at("a"), server).unwrap();
        }

        fn server(&self) -> Vec<u8> {
            fs::read(self.files.at("a")).unwrap()
        }

        fn leftovers(&self) -> Vec<String> {
            [self.files.at(""), self.local.path().into()]
                .iter()
                .flat_map(|dir| fs::read_dir(dir).unwrap())
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .filter(|name| name.contains("bobty"))
                .collect()
        }
    }

    fn mode(path: &Path) -> u32 {
        fs::metadata(path).unwrap().permissions().mode() & 0o7777
    }

    fn set_mode(path: &Path, mode: u32) {
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    }

    #[tokio::test]
    async fn new_files_arrive_whole_with_their_mode() {
        let c = Case::new(SftpOptions::default()).await;
        let content: Vec<u8> = (0..BIG + 3).map(|i| (i % 251) as u8).collect();
        let here = c.local.path().join("a");
        fs::write(&here, &content).unwrap();
        set_mode(&here, 0o750);
        let (sent, flag) = (AtomicU64::new(0), CancelFlag::new());
        let count = |n| {
            sent.fetch_add(n, Ordering::Relaxed);
        };
        let to = c.files.path("a");
        let id = Uuid::new_v4();
        let r = upload(&c.files.remote, &here, &to, Replace::No, id, &count, &flag).await;
        assert_eq!(r.unwrap(), Outcome::Done);
        assert_eq!(sent.load(Ordering::Relaxed), content.len() as u64);
        assert!(c.server() == content);
        assert_eq!(mode(&c.files.at("a")), 0o750);

        fs::remove_file(&here).unwrap();
        assert_eq!(c.down(Replace::No).await, Ok(Outcome::Done));
        assert!(fs::read(&here).unwrap() == content);
        assert_eq!(mode(&here), 0o750);
        assert!(c.leftovers().is_empty());
        // Neither replaces without being told to.
        assert_eq!(c.up(Replace::No).await, Err("ALREADY_EXISTS"));
        assert_eq!(c.down(Replace::No).await, Err("ALREADY_EXISTS"));
        assert!(c.leftovers().is_empty());
    }

    #[tokio::test]
    async fn empty_files_arrive() {
        let c = Case::new(SftpOptions::default()).await;
        fs::write(c.local.path().join("a"), "").unwrap();
        assert_eq!(c.up(Replace::No).await, Ok(Outcome::Done));
        assert!(c.server().is_empty());
    }

    #[tokio::test]
    async fn replace_keeps_mode_and_link() {
        for posix_rename in [true, false] {
            let c = Case::new(SftpOptions {
                posix_rename,
                ..Default::default()
            })
            .await;
            fs::write(c.local.path().join("a"), "new").unwrap();
            fs::create_dir(c.files.at("deep")).unwrap();
            fs::write(c.files.at("deep/real"), "old").unwrap();
            set_mode(&c.files.at("deep/real"), 0o640);
            symlink(c.files.at("deep/real"), c.files.at("a")).unwrap();
            assert_eq!(c.up(Replace::Safely).await, Ok(Outcome::Done));
            assert!(c.files.at("a").is_symlink());
            assert_eq!(c.server(), b"new");
            assert_eq!(mode(&c.files.at("deep/real")), 0o640);
            assert_eq!(fs::read_dir(c.files.at("deep")).unwrap().count(), 1);
        }
    }

    #[tokio::test]
    async fn cancel_keeps_the_original_and_leaves_no_part() {
        let c = Case::new(SftpOptions::default()).await;
        let (here, there) = (c.local.path().join("a"), c.files.path("a"));
        for up in [true, false] {
            let new = vec![b'n'; BIG];
            if up {
                c.write(&new, b"old");
            } else {
                c.write(b"old", &new);
            }
            let flag = CancelFlag::new();
            let stop = |_| flag.cancel();
            let (r, id) = (&c.files.remote, Uuid::new_v4());
            let result = if up {
                upload(r, &here, &there, Replace::Safely, id, &stop, &flag).await
            } else {
                download(r, &there, &here, Replace::Safely, id, &stop, &flag).await
            };
            assert_eq!(result.unwrap_err().code(), "CANCELLED");
            let kept = if up {
                c.server()
            } else {
                fs::read(&here).unwrap()
            };
            assert_eq!(kept, b"old");
            assert!(c.leftovers().is_empty());
        }
    }

    #[tokio::test]
    async fn lost_connection_keeps_the_original() {
        let c = Case::new(SftpOptions {
            fail_after_bytes: Some(1024 * 1024),
            ..Default::default()
        })
        .await;
        c.write(&vec![b'n'; BIG], b"old");
        assert_eq!(c.up(Replace::Safely).await, Err("DISCONNECTED"));
        assert_eq!(c.server(), b"old");
    }

    #[tokio::test]
    async fn a_second_try_removes_what_the_first_left() {
        let c = Case::new(SftpOptions::default()).await;
        c.write(b"new", b"old");
        let id = Uuid::new_v4();
        fs::write(c.files.at(&format!(".bobty-{id}.part")), "half").unwrap();
        fs::write(c.files.at(&format!(".bobty-{id}.old")), "older").unwrap();
        fs::write(c.local.path().join(format!(".bobty-{id}.part")), "half").unwrap();
        let (here, there) = (c.local.path().join("a"), c.files.path("a"));
        let (r, flag) = (&c.files.remote, CancelFlag::new());
        upload(r, &here, &there, Replace::Safely, id, &|_| {}, &flag)
            .await
            .unwrap();
        assert_eq!(c.server(), b"new");
        download(r, &there, &here, Replace::Safely, id, &|_| {}, &flag)
            .await
            .unwrap();
        assert!(c.leftovers().is_empty());
    }

    #[tokio::test]
    async fn works_without_posix_rename() {
        let c = Case::new(SftpOptions {
            posix_rename: false,
            ..Default::default()
        })
        .await;
        c.write(b"new", b"old");
        assert_eq!(c.up(Replace::Safely).await, Ok(Outcome::Done));
        assert_eq!(c.server(), b"new");
        assert!(c.leftovers().is_empty());
    }

    #[tokio::test]
    async fn a_failed_swap_puts_the_original_back() {
        let options = SftpOptions {
            posix_rename: false,
            ..Default::default()
        };
        *options.fail_swap.lock().unwrap() = 1;
        let c = Case::new(options).await;
        c.write(b"new", b"old");
        assert_eq!(c.up(Replace::Safely).await, Err("REMOTE_FAILED"));
        assert_eq!(c.server(), b"old");
        assert!(c.leftovers().is_empty());
    }

    #[tokio::test]
    async fn foreign_owner_needs_direct() {
        let c = Case::new(SftpOptions {
            foreign_owner: true,
            ..Default::default()
        })
        .await;
        c.write(b"new", b"old one");
        assert_eq!(c.up(Replace::Safely).await, Ok(Outcome::NeedsDirect));
        assert_eq!(c.server(), b"old one");
        assert!(c.leftovers().is_empty());
        assert_eq!(c.up(Replace::Directly).await, Ok(Outcome::Done));
        assert_eq!(c.server(), b"new");
    }

    #[tokio::test]
    async fn read_only_folder_needs_direct() {
        let c = Case::new(SftpOptions::default()).await;
        for up in [true, false] {
            c.write(
                if up { b"new" } else { b"old" },
                if up { b"old" } else { b"new" },
            );
            let folder = if up {
                c.files.at("")
            } else {
                c.local.path().into()
            };
            set_mode(&folder, 0o555);
            let try_it = async |how| {
                if up {
                    c.up(how).await
                } else {
                    c.down(how).await
                }
            };
            let safely = try_it(Replace::Safely).await;
            let before = fs::read(folder.join("a")).unwrap();
            let directly = try_it(Replace::Directly).await;
            set_mode(&folder, 0o755);
            assert_eq!(safely, Ok(Outcome::NeedsDirect));
            assert_eq!(before, b"old");
            assert_eq!(directly, Ok(Outcome::Done));
            assert_eq!(fs::read(folder.join("a")).unwrap(), b"new");
        }
    }

    #[tokio::test]
    async fn a_file_that_shrinks_while_sending_fails() {
        let c = Case::new(SftpOptions::default()).await;
        let here = c.local.path().join("a");
        fs::write(&here, vec![1; BIG]).unwrap();
        let shrink = |_| {
            let file = fs::OpenOptions::new().write(true).open(&here).unwrap();
            file.set_len(1000).unwrap();
        };
        let (to, flag) = (c.files.path("a"), CancelFlag::new());
        let (r, id) = (&c.files.remote, Uuid::new_v4());
        let result = upload(r, &here, &to, Replace::No, id, &shrink, &flag).await;
        assert_eq!(result.unwrap_err().code(), "SOURCE_CHANGED");
        assert!(!c.files.at("a").exists());
        assert!(c.leftovers().is_empty());
    }

    #[tokio::test]
    async fn download_replaces_atomically() {
        let c = Case::new(SftpOptions::default()).await;
        c.write(b"old", &vec![b'n'; BIG]);
        let here = c.local.path().join("a");
        set_mode(&here, 0o600);
        let (from, flag) = (c.files.path("a"), CancelFlag::new());
        let whole = |_| assert_eq!(fs::read(&here).unwrap(), b"old", "until the end");
        let (r, id) = (&c.files.remote, Uuid::new_v4());
        let result = download(r, &from, &here, Replace::Safely, id, &whole, &flag).await;
        assert_eq!(result.unwrap(), Outcome::Done);
        assert_eq!(fs::read(&here).unwrap().len(), BIG);
        assert_eq!(mode(&here), 0o600);
        assert!(c.leftovers().is_empty());
    }
}
