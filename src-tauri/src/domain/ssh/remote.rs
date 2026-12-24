//! Files on a server. Hides `russh-sftp` from the rest of the app.

use super::connect::Client;
use super::remote_path::RemotePath;
use crate::shared::error::{AppError, AppResult};
use russh::ChannelMsg;
use russh::client::Handle;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::fs::{File, Metadata};
use russh_sftp::client::{Config, SftpSession};
use russh_sftp::protocol::{FileAttributes, OpenFlags, StatusCode};
use serde::Serialize;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::task::JoinSet;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EntryKind {
    File,
    Folder,
    Link,
    Other,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteEntry {
    pub path: RemotePath,
    pub name: String,
    pub kind: EntryKind,
    /// A folder, or a link to one.
    pub leads_to_folder: bool,
    pub size: u64,
    /// Milliseconds.
    pub modified: Option<i64>,
    #[serde(skip)]
    pub mode: Option<u32>,
    #[serde(skip)]
    pub owner: Option<(u32, u32)>,
}

impl RemoteEntry {
    fn new(path: RemotePath, a: &FileAttributes) -> Self {
        // Without permissions the type is unknown.
        let kind = match a.permissions {
            None => EntryKind::Other,
            Some(_) if a.is_dir() => EntryKind::Folder,
            Some(_) if a.is_symlink() => EntryKind::Link,
            Some(_) if a.is_regular() => EntryKind::File,
            Some(_) => EntryKind::Other,
        };
        Self {
            name: String::from_utf8_lossy(path.name()).into_owned(),
            path,
            kind,
            leads_to_folder: kind == EntryKind::Folder,
            size: a.size.unwrap_or(0),
            modified: a.mtime.map(|s| i64::from(s) * 1000),
            mode: a.permissions.map(|p| p & 0o7777),
            owner: a.uid.zip(a.gid),
        }
    }
}

struct Inner {
    sftp: SftpSession,
    handle: Arc<Handle<Client>>,
}

/// The files of one connection. Cheap to clone.
#[derive(Clone)]
pub struct Remote(Arc<Inner>);

impl Remote {
    pub(super) async fn open(handle: Arc<Handle<Client>>) -> AppResult<Self> {
        let mut channel = handle.channel_open_session().await?;
        channel.request_subsystem(true, "sftp").await?;
        loop {
            match channel.wait().await {
                Some(ChannelMsg::Success) => break,
                Some(ChannelMsg::WindowAdjusted { .. }) => {}
                _ if handle.is_closed() => return Err(AppError::Disconnected),
                _ => return Err(AppError::SftpUnavailable),
            }
        }
        // A slow disk may need long to sync a big file. A dead connection is noticed by keepalive.
        let config = Config {
            request_timeout_secs: 60,
            ..Default::default()
        };
        let sftp = SftpSession::new_with_config(channel.into_stream(), config)
            .await
            .map_err(|e| {
                log::warn!("sftp did not start: {e}");
                AppError::SftpUnavailable
            })?;
        Ok(Self(Arc::new(Inner { sftp, handle })))
    }

    pub fn is_closed(&self) -> bool {
        self.0.handle.is_closed()
    }

    fn error(&self, e: SftpError) -> AppError {
        match e {
            _ if self.is_closed() => AppError::Disconnected,
            SftpError::Status(s) => match s.status_code {
                StatusCode::NoSuchFile => AppError::NotFound,
                StatusCode::PermissionDenied => AppError::PermissionDenied,
                StatusCode::NoConnection | StatusCode::ConnectionLost => AppError::Disconnected,
                code => AppError::Remote(format!("{code}: {}", s.error_message)),
            },
            // The channel is gone, or nobody answers any more.
            SftpError::Timeout | SftpError::UnexpectedBehavior(_) => AppError::Disconnected,
            e => AppError::Remote(e.to_string()),
        }
    }

    pub async fn home(&self) -> AppResult<RemotePath> {
        self.resolve(&RemotePath::new(".")).await
    }

    /// The folder a typed path leads to, seen from `folder`. A file leads to its folder.
    pub async fn find_folder(&self, folder: &RemotePath, text: &str) -> AppResult<RemotePath> {
        let text = text.trim();
        if text.contains('\0') {
            return Err(AppError::NotFound);
        }
        let path = match text.strip_prefix('~') {
            Some(rest) if rest.is_empty() || rest.starts_with('/') => self
                .home()
                .await?
                .go(rest.trim_start_matches('/').as_bytes()),
            _ => folder.go(text.as_bytes()),
        };
        match self.stat(&path).await? {
            None => Err(AppError::NotFound),
            Some(found) if found.kind == EntryKind::Folder => Ok(path),
            Some(_) => Ok(path.parent().unwrap_or(path)),
        }
    }

    /// Follows every link.
    pub async fn resolve(&self, p: &RemotePath) -> AppResult<RemotePath> {
        let path = self.0.sftp.canonicalize(p.as_bytes()).await;
        path.map(|p| RemotePath::new(p.into_bytes()))
            .map_err(|e| self.error(e))
    }

    /// For people. Without names no real file can have: a path made of them leads elsewhere.
    pub async fn list(&self, dir: &RemotePath) -> AppResult<Vec<RemoteEntry>> {
        let mut entries = self.list_plain(dir).await?;
        entries.retain(|e| !e.name.is_empty() && !e.name.contains('/'));
        let mut links = JoinSet::new();
        for (i, entry) in entries.iter().enumerate() {
            if entry.kind == EntryKind::Link {
                let (remote, path) = (self.clone(), entry.path.clone());
                links.spawn(async move { (i, remote.stat(&path).await) });
            }
        }
        while let Some(done) = links.join_next().await {
            if let Ok((i, Ok(Some(target)))) = done {
                entries[i].leads_to_folder = target.kind == EntryKind::Folder;
                entries[i].size = target.size;
            }
        }
        Ok(entries)
    }

    /// Without looking where links lead.
    pub async fn list_plain(&self, dir: &RemotePath) -> AppResult<Vec<RemoteEntry>> {
        let found = self.0.sftp.read_dir(dir.as_bytes()).await;
        let found = found.map_err(|e| self.error(e))?;
        Ok(found
            .map(|e| {
                let name = e.file_name();
                let mut entry = RemoteEntry::new(dir.join(name.as_bytes()), &e.metadata());
                // `path.name()` would cut a name with a slash in it.
                entry.name = name.to_string_lossy().into_owned();
                entry
            })
            .collect())
    }

    /// `None` when nothing is there.
    pub async fn lstat(&self, p: &RemotePath) -> AppResult<Option<RemoteEntry>> {
        self.entry(p, self.0.sftp.symlink_metadata(p.as_bytes()).await)
    }

    pub async fn stat(&self, p: &RemotePath) -> AppResult<Option<RemoteEntry>> {
        self.entry(p, self.0.sftp.metadata(p.as_bytes()).await)
    }

    fn entry(
        &self,
        p: &RemotePath,
        found: Result<Metadata, SftpError>,
    ) -> AppResult<Option<RemoteEntry>> {
        match found.map_err(|e| self.error(e)) {
            Ok(a) => Ok(Some(RemoteEntry::new(p.clone(), &a))),
            Err(AppError::NotFound) => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub async fn create_folder(&self, p: &RemotePath) -> AppResult<()> {
        self.free(p).await?;
        let done = self.0.sftp.create_dir(p.as_bytes()).await;
        done.map_err(|e| self.error(e))
    }

    /// Empty. Fails when `p` exists.
    pub async fn create_file(&self, p: &RemotePath) -> AppResult<()> {
        // Servers answer an existing name only with "Failure".
        self.free(p).await?;
        self.create_new(p, 0o644).await?.finish().await
    }

    pub async fn set_mode(&self, p: &RemotePath, mode: u32) -> AppResult<()> {
        let attributes = FileAttributes {
            permissions: Some(mode),
            ..FileAttributes::empty()
        };
        let done = self.0.sftp.set_metadata(p.as_bytes(), attributes).await;
        done.map_err(|e| self.error(e))
    }

    /// Fails when `to` exists.
    pub async fn rename_new(&self, from: &RemotePath, to: &RemotePath) -> AppResult<()> {
        // OpenSSH refuses by itself, but answers only "Failure"; other servers may replace.
        self.free(to).await?;
        let done = self.0.sftp.rename(from.as_bytes(), to.as_bytes()).await;
        done.map_err(|e| self.error(e))
    }

    /// Replaces `to` in one step. False: this server can't.
    pub async fn rename_over(&self, from: &RemotePath, to: &RemotePath) -> AppResult<bool> {
        let done = self
            .0
            .sftp
            .posix_rename(from.as_bytes(), to.as_bytes())
            .await;
        done.map_err(|e| self.error(e))
    }

    async fn free(&self, p: &RemotePath) -> AppResult<()> {
        match self.lstat(p).await? {
            None => Ok(()),
            Some(_) => Err(AppError::AlreadyExists),
        }
    }

    pub async fn remove_file(&self, p: &RemotePath) -> AppResult<()> {
        let done = self.0.sftp.remove_file(p.as_bytes()).await;
        done.map_err(|e| self.error(e))
    }

    /// A file, or a folder with everything in it. Links are removed, not followed.
    pub async fn remove_tree(&self, p: &RemotePath) -> AppResult<()> {
        let entry = self.lstat(p).await?.ok_or(AppError::NotFound)?;
        self.remove_entry(entry).await
    }

    fn remove_entry(
        &self,
        entry: RemoteEntry,
    ) -> std::pin::Pin<Box<dyn Future<Output = AppResult<()>> + Send + '_>> {
        Box::pin(async move {
            if entry.kind != EntryKind::Folder {
                return self.remove_file(&entry.path).await;
            }
            for child in self.list_plain(&entry.path).await? {
                if child.name.contains('/') {
                    return Err(AppError::Remote("a name with a slash".into()));
                }
                self.remove_entry(child).await?;
            }
            let done = self.0.sftp.remove_dir(entry.path.as_bytes()).await;
            done.map_err(|e| self.error(e))
        })
    }

    pub async fn read(&self, p: &RemotePath) -> AppResult<RemoteReader> {
        let file = self.0.sftp.open(p.as_bytes()).await;
        Ok(RemoteReader {
            file: file.map_err(|e| self.error(e))?,
            remote: self.clone(),
        })
    }

    /// Fails when `p` exists.
    pub async fn create_new(&self, p: &RemotePath, mode: u32) -> AppResult<RemoteWriter> {
        let attributes = FileAttributes {
            permissions: Some(mode),
            ..FileAttributes::empty()
        };
        let flags = OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE;
        self.write(p, flags, attributes).await
    }

    /// Empties the existing file first.
    pub async fn overwrite(&self, p: &RemotePath) -> AppResult<RemoteWriter> {
        let flags = OpenFlags::TRUNCATE | OpenFlags::WRITE;
        self.write(p, flags, FileAttributes::empty()).await
    }

    async fn write(
        &self,
        p: &RemotePath,
        flags: OpenFlags,
        attributes: FileAttributes,
    ) -> AppResult<RemoteWriter> {
        let sftp = &self.0.sftp;
        let file = sftp
            .open_with_flags_and_attributes(p.as_bytes(), flags, attributes)
            .await;
        Ok(RemoteWriter {
            file: file.map_err(|e| self.error(e))?,
            remote: self.clone(),
        })
    }
}

fn io_error(remote: &Remote, e: std::io::Error) -> AppError {
    if remote.is_closed() || e.kind() == std::io::ErrorKind::TimedOut {
        AppError::Disconnected
    } else {
        AppError::Remote(e.to_string())
    }
}

pub struct RemoteReader {
    file: File,
    remote: Remote,
}

impl RemoteReader {
    /// 0 at the end.
    pub async fn read(&mut self, buffer: &mut [u8]) -> AppResult<usize> {
        let read = self.file.read(buffer).await;
        read.map_err(|e| io_error(&self.remote, e))
    }
}

pub struct RemoteWriter {
    file: File,
    remote: Remote,
}

impl RemoteWriter {
    pub async fn write_all(&mut self, bytes: &[u8]) -> AppResult<()> {
        let written = self.file.write_all(bytes).await;
        written.map_err(|e| io_error(&self.remote, e))
    }

    /// Returns once the server has confirmed every byte.
    pub async fn finish(mut self) -> AppResult<()> {
        let flushed = self.file.flush().await;
        flushed.map_err(|e| io_error(&self.remote, e))?;
        let synced = self.file.sync_all().await;
        synced.map_err(|e| self.remote.error(e))?;
        let closed = self.file.close().await;
        closed.map_err(|e| io_error(&self.remote, e))
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::domain::ssh::test_sftp::{SftpOptions, TestFiles};
    use std::fs;
    use std::os::unix::fs::symlink;

    #[tokio::test]
    async fn shows_no_names_that_cant_be_opened() {
        let f = TestFiles::start(SftpOptions {
            extra_names: vec![b"a/b".to_vec(), b"".to_vec(), b"ok".to_vec()],
            ..Default::default()
        })
        .await;
        let found = f.remote.list(&f.path("")).await.unwrap();
        let names: Vec<_> = found.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["ok"]);
    }

    #[tokio::test]
    async fn finds_the_folder_someone_typed() {
        let f = TestFiles::start(SftpOptions::default()).await;
        fs::create_dir(f.at("folder")).unwrap();
        fs::write(f.at("folder/file"), "").unwrap();
        let from = f.path("folder");
        let find = async |text: &str| f.remote.find_folder(&from, text).await;
        assert_eq!(find("~").await.unwrap(), f.path(""));
        assert_eq!(find("~/folder").await.unwrap(), from);
        assert_eq!(find(" .. ").await.unwrap(), f.path(""));
        assert_eq!(find("file").await.unwrap(), from);
        assert_eq!(find("no").await.unwrap_err().code(), "NOT_FOUND");
    }

    #[tokio::test]
    async fn lists_kinds_sizes_and_link_targets() {
        let f = TestFiles::start(SftpOptions {
            extra_names: vec![vec![0xc7, 0xd1]],
            ..Default::default()
        })
        .await;
        fs::write(f.at("a.txt"), "hello").unwrap();
        fs::create_dir(f.at("folder")).unwrap();
        symlink(f.at("folder"), f.at("to-folder")).unwrap();
        symlink(f.at("nowhere"), f.at("dangling")).unwrap();
        let home = f.remote.home().await.unwrap();
        assert_eq!(home, f.path(""));
        let mut found = f.remote.list(&home).await.unwrap();
        found.sort_by(|a, b| a.path.cmp(&b.path));
        let short: Vec<_> = found
            .iter()
            .map(|e| (e.name.as_str(), e.kind, e.leads_to_folder))
            .collect();
        assert_eq!(
            short,
            [
                ("a.txt", EntryKind::File, false),
                ("dangling", EntryKind::Link, false),
                ("folder", EntryKind::Folder, true),
                ("to-folder", EntryKind::Link, true),
                ("\u{fffd}\u{fffd}", EntryKind::File, false),
            ]
        );
        assert_eq!(found[0].size, 5);
        assert!(found[0].modified.unwrap() > 1_700_000_000_000);
        assert_eq!(found[4].path.name(), [0xc7, 0xd1]);
    }

    #[tokio::test]
    async fn create_file_refuses_an_existing_name() {
        let f = TestFiles::start(SftpOptions::default()).await;
        fs::write(f.at("old"), "text").unwrap();
        fs::create_dir(f.at("folder")).unwrap();
        for name in ["old", "folder"] {
            let e = f.remote.create_file(&f.path(name)).await.unwrap_err();
            assert_eq!(e.code(), "ALREADY_EXISTS");
        }
        assert_eq!(fs::read_to_string(f.at("old")).unwrap(), "text");
        f.remote.create_file(&f.path("new")).await.unwrap();
        assert_eq!(fs::read_to_string(f.at("new")).unwrap(), "");
    }

    #[tokio::test]
    async fn missing_is_none_not_an_error() {
        let f = TestFiles::start(SftpOptions::default()).await;
        assert_eq!(f.remote.lstat(&f.path("no")).await.unwrap(), None);
        assert_eq!(f.remote.stat(&f.path("no")).await.unwrap(), None);
        let e = f.remote.list(&f.path("no")).await.unwrap_err();
        assert_eq!(e.code(), "NOT_FOUND");
    }

    #[tokio::test]
    async fn rename_new_refuses_an_existing_target() {
        let f = TestFiles::start(SftpOptions::default()).await;
        fs::write(f.at("a"), "a").unwrap();
        fs::write(f.at("b"), "b").unwrap();
        let e = f.remote.rename_new(&f.path("a"), &f.path("b")).await;
        assert_eq!(e.unwrap_err().code(), "ALREADY_EXISTS");
        assert_eq!(fs::read(f.at("b")).unwrap(), b"b");
        let e = f.remote.create_folder(&f.path("a")).await;
        assert_eq!(e.unwrap_err().code(), "ALREADY_EXISTS");
        let e = f.remote.create_new(&f.path("a"), 0o600).await;
        assert!(e.is_err());
        f.remote
            .rename_new(&f.path("a"), &f.path("c"))
            .await
            .unwrap();
        assert_eq!(fs::read(f.at("c")).unwrap(), b"a");
    }

    #[tokio::test]
    async fn rename_over_reports_missing_support() {
        for posix_rename in [true, false] {
            let f = TestFiles::start(SftpOptions {
                posix_rename,
                ..Default::default()
            })
            .await;
            fs::write(f.at("a"), "a").unwrap();
            fs::write(f.at("b"), "b").unwrap();
            let done = f.remote.rename_over(&f.path("a"), &f.path("b")).await;
            assert_eq!(done.unwrap(), posix_rename);
            assert_eq!(f.at("a").exists(), !posix_rename);
        }
    }

    #[tokio::test]
    async fn remove_tree_keeps_what_a_link_points_to() {
        let f = TestFiles::start(SftpOptions::default()).await;
        fs::create_dir_all(f.at("keep")).unwrap();
        fs::write(f.at("keep/file"), "x").unwrap();
        fs::create_dir_all(f.at("gone/deep")).unwrap();
        fs::write(f.at("gone/deep/file"), "x").unwrap();
        symlink(f.at("keep"), f.at("gone/link")).unwrap();
        f.remote.remove_tree(&f.path("gone")).await.unwrap();
        assert!(!f.at("gone").exists());
        assert!(f.at("keep/file").exists());
    }

    #[tokio::test]
    async fn big_file_round_trips() {
        let f = TestFiles::start(SftpOptions::default()).await;
        let content: Vec<u8> = (0..5 * 1024 * 1024 + 3).map(|i| (i % 251) as u8).collect();
        let mut w = f.remote.create_new(&f.path("big"), 0o640).await.unwrap();
        w.write_all(&content).await.unwrap();
        w.finish().await.unwrap();
        assert!(fs::read(f.at("big")).unwrap() == content);
        let entry = f.remote.stat(&f.path("big")).await.unwrap().unwrap();
        assert_eq!(entry.mode, Some(0o640));

        let mut r = f.remote.read(&f.path("big")).await.unwrap();
        let (mut got, mut buffer) = (vec![], vec![0; 256 * 1024]);
        loop {
            match r.read(&mut buffer).await.unwrap() {
                0 => break,
                n => got.extend_from_slice(&buffer[..n]),
            }
        }
        assert!(got == content);
    }

    #[tokio::test]
    async fn a_server_without_sftp_says_so() {
        let f = TestFiles::try_start(None).await;
        assert_eq!(f.err().unwrap().code(), "SFTP_UNAVAILABLE");
    }
}
