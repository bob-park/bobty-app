//! An SFTP server over a temporary folder, for tests. Paths are the real ones on this computer.

use super::connect::connect;
use super::file_links::{FileLinks, LinkUse};
use super::remote::Remote;
use super::remote_path::RemotePath;
use super::sessions::Sessions;
use super::test_server::{Options, TestDelegate, TestServer};
use crate::domain::vault::Credentials;
use crate::shared::error::AppResult;
use russh_sftp::protocol::{
    Attrs, Data, File, FileAttributes, Handle, Name, OpenFlags, Packet, SftpHandle, SftpString,
    Status, StatusCode, Version,
};
use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{FileExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use zeroize::Zeroizing;

#[derive(Clone)]
pub struct SftpOptions {
    /// "." on the server.
    pub root: PathBuf,
    pub posix_rename: bool,
    /// Every file but `.part` files seems to belong to someone else.
    pub foreign_owner: bool,
    /// The connection breaks after this many bytes were written.
    pub fail_after_bytes: Option<usize>,
    /// So many plain renames to a name without `.bobty-` fail.
    pub fail_swap: Arc<Mutex<usize>>,
    /// Raw names added to every listing, as files with the content "bad".
    pub extra_names: Vec<Vec<u8>>,
    /// Files open for writing or reading right now, and the most there were.
    pub open: Arc<Mutex<(usize, usize)>>,
    /// Per read or write.
    pub delay: std::time::Duration,
}

impl Default for SftpOptions {
    fn default() -> Self {
        Self {
            root: PathBuf::new(),
            posix_rename: true,
            foreign_owner: false,
            fail_after_bytes: None,
            fail_swap: Arc::default(),
            extra_names: vec![],
            open: Arc::default(),
            delay: std::time::Duration::ZERO,
        }
    }
}

/// A connected client and the folder it sees.
pub struct TestFiles {
    pub remote: Remote,
    pub server: TestServer,
    root: PathBuf,
    _folder: tempfile::TempDir,
}

impl TestFiles {
    pub async fn start(options: SftpOptions) -> Self {
        Self::try_start(Some(options)).await.unwrap()
    }

    pub async fn try_start(options: Option<SftpOptions>) -> AppResult<Self> {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        let sftp = options.map(|o| SftpOptions {
            root: root.clone(),
            ..o
        });
        let server = TestServer::start(Options {
            sftp,
            ..Default::default()
        })
        .await;
        let password = Credentials::Password(Zeroizing::new("right".into()));
        let d = TestDelegate::answering(&[]);
        let (handle, _) = connect(&server.target(), &password, None, d).await?;
        Ok(Self {
            remote: Remote::open(Arc::new(handle)).await?,
            server,
            root,
            _folder: folder,
        })
    }

    pub fn links(&self, idle: std::time::Duration) -> FileLinks {
        FileLinks::new(idle, Sessions::new(|_| {}))
    }

    pub async fn open(&self, links: &FileLinks) -> LinkUse {
        let password = Credentials::Password(Zeroizing::new("right".into()));
        let d = TestDelegate::answering(&[]);
        links
            .open(&self.server.target(), password, d)
            .await
            .unwrap()
    }

    pub fn at(&self, name: &str) -> PathBuf {
        self.root.join(name)
    }

    pub fn path(&self, name: &str) -> RemotePath {
        let root = RemotePath::new(self.root.as_os_str().as_bytes());
        if name.is_empty() {
            root
        } else {
            root.join(name.as_bytes())
        }
    }
}

pub struct Sftp {
    pub options: SftpOptions,
    pub socket: std::net::TcpStream,
    files: HashMap<Vec<u8>, (fs::File, PathBuf)>,
    folders: HashMap<Vec<u8>, Option<Vec<File>>>,
    next: u32,
    written: usize,
}

impl Sftp {
    pub fn new(options: SftpOptions, socket: std::net::TcpStream) -> Self {
        Self {
            options,
            socket,
            files: HashMap::new(),
            folders: HashMap::new(),
            next: 0,
            written: 0,
        }
    }

    fn handle(&mut self) -> Vec<u8> {
        self.next += 1;
        self.next.to_string().into_bytes()
    }

    fn attributes(&self, path: &Path, m: &fs::Metadata) -> FileAttributes {
        let mut a = FileAttributes::from(m);
        if self.options.foreign_owner && path.extension() != Some(OsStr::new("part")) {
            a.uid = Some(0);
        }
        a
    }

    fn is_bad(&self, path: &SftpString) -> bool {
        let extra = &self.options.extra_names;
        extra.iter().any(|name| path.as_bytes().ends_with(name))
    }

    fn bad() -> FileAttributes {
        FileAttributes {
            size: Some(3),
            permissions: Some(0o100644),
            ..FileAttributes::empty()
        }
    }
}

fn at(path: &SftpString) -> PathBuf {
    PathBuf::from(OsStr::from_bytes(path.as_bytes()))
}

fn code(e: io::Error) -> StatusCode {
    match e.kind() {
        io::ErrorKind::NotFound => StatusCode::NoSuchFile,
        io::ErrorKind::PermissionDenied => StatusCode::PermissionDenied,
        _ => StatusCode::Failure,
    }
}

fn ok(id: u32) -> Status {
    Status {
        id,
        status_code: StatusCode::Ok,
        error_message: "Ok".into(),
        language_tag: "en".into(),
    }
}

impl russh_sftp::server::Handler for Sftp {
    type Error = StatusCode;

    fn unimplemented(&self) -> StatusCode {
        StatusCode::OpUnsupported
    }

    async fn init(&mut self, _: u32, _: HashMap<String, String>) -> Result<Version, StatusCode> {
        let mut version = Version::new();
        if self.options.posix_rename {
            let name = "posix-rename@openssh.com".to_string();
            version.extensions.insert(name, "1".into());
        }
        Ok(version)
    }

    async fn open(
        &mut self,
        id: u32,
        path: SftpString,
        flags: OpenFlags,
        attrs: FileAttributes,
    ) -> Result<Handle, StatusCode> {
        let mut at = at(&path);
        if self.is_bad(&path) {
            at = std::env::temp_dir().join(format!("bobty-bad-{}", uuid::Uuid::new_v4()));
            fs::write(&at, "bad").map_err(code)?;
        }
        let mut options = fs::OpenOptions::from(flags);
        options.mode(attrs.permissions.unwrap_or(0o644));
        let file = options.open(&at).map_err(code)?;
        if self.is_bad(&path) {
            let _ = fs::remove_file(&at);
        }
        let handle = self.handle();
        self.files.insert(handle.clone(), (file, at));
        let mut open = self.options.open.lock().unwrap();
        open.0 += 1;
        open.1 = open.1.max(open.0);
        Ok(Handle {
            id,
            handle: handle.into(),
        })
    }

    async fn close(&mut self, id: u32, handle: SftpHandle) -> Result<Status, StatusCode> {
        if self.files.remove(handle.as_bytes()).is_some() {
            self.options.open.lock().unwrap().0 -= 1;
        }
        self.folders.remove(handle.as_bytes());
        Ok(ok(id))
    }

    async fn read(
        &mut self,
        id: u32,
        handle: SftpHandle,
        offset: u64,
        len: u32,
    ) -> Result<Data, StatusCode> {
        tokio::time::sleep(self.options.delay).await;
        let (file, _) = &self.files[handle.as_bytes()];
        let mut data = vec![0; len.min(256 * 1024) as usize];
        let n = file.read_at(&mut data, offset).map_err(code)?;
        if n == 0 {
            return Err(StatusCode::Eof);
        }
        data.truncate(n);
        Ok(Data { id, data })
    }

    async fn write(
        &mut self,
        id: u32,
        handle: SftpHandle,
        offset: u64,
        data: Vec<u8>,
    ) -> Result<Status, StatusCode> {
        tokio::time::sleep(self.options.delay).await;
        self.written += data.len();
        if self
            .options
            .fail_after_bytes
            .is_some_and(|n| self.written > n)
        {
            let _ = self.socket.shutdown(std::net::Shutdown::Both);
            return Err(StatusCode::ConnectionLost);
        }
        let (file, _) = &self.files[handle.as_bytes()];
        file.write_all_at(&data, offset).map_err(code)?;
        Ok(ok(id))
    }

    async fn lstat(&mut self, id: u32, path: SftpString) -> Result<Attrs, StatusCode> {
        if self.is_bad(&path) {
            let attrs = Self::bad();
            return Ok(Attrs { id, attrs });
        }
        let m = fs::symlink_metadata(at(&path)).map_err(code)?;
        let attrs = self.attributes(&at(&path), &m);
        Ok(Attrs { id, attrs })
    }

    async fn stat(&mut self, id: u32, path: SftpString) -> Result<Attrs, StatusCode> {
        if self.is_bad(&path) {
            let attrs = Self::bad();
            return Ok(Attrs { id, attrs });
        }
        let m = fs::metadata(at(&path)).map_err(code)?;
        let attrs = self.attributes(&at(&path), &m);
        Ok(Attrs { id, attrs })
    }

    async fn setstat(
        &mut self,
        id: u32,
        path: SftpString,
        attrs: FileAttributes,
    ) -> Result<Status, StatusCode> {
        if let Some(mode) = attrs.permissions {
            let mode = fs::Permissions::from_mode(mode & 0o7777);
            fs::set_permissions(at(&path), mode).map_err(code)?;
        }
        Ok(ok(id))
    }

    async fn opendir(&mut self, id: u32, path: SftpString) -> Result<Handle, StatusCode> {
        let mut files = vec![];
        for entry in fs::read_dir(at(&path)).map_err(code)? {
            let entry = entry.map_err(code)?;
            let m = entry.metadata().map_err(code)?;
            let attrs = self.attributes(&entry.path(), &m);
            files.push(File::new(entry.file_name().as_bytes().to_vec(), attrs));
        }
        for name in &self.options.extra_names {
            files.push(File::new(name.clone(), Self::bad()));
        }
        let handle = self.handle();
        self.folders.insert(handle.clone(), Some(files));
        Ok(Handle {
            id,
            handle: handle.into(),
        })
    }

    async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Result<Name, StatusCode> {
        let files = self.folders.get_mut(handle.as_bytes());
        let files = files.and_then(Option::take).ok_or(StatusCode::Eof)?;
        Ok(Name { id, files })
    }

    async fn remove(&mut self, id: u32, path: SftpString) -> Result<Status, StatusCode> {
        fs::remove_file(at(&path)).map_err(code)?;
        Ok(ok(id))
    }

    async fn mkdir(
        &mut self,
        id: u32,
        path: SftpString,
        _: FileAttributes,
    ) -> Result<Status, StatusCode> {
        fs::create_dir(at(&path)).map_err(code)?;
        Ok(ok(id))
    }

    async fn rmdir(&mut self, id: u32, path: SftpString) -> Result<Status, StatusCode> {
        fs::remove_dir(at(&path)).map_err(code)?;
        Ok(ok(id))
    }

    async fn realpath(&mut self, id: u32, path: SftpString) -> Result<Name, StatusCode> {
        let path = self.options.root.join(at(&path));
        let path = path.canonicalize().map_err(code)?;
        let file = File::dummy(path.as_os_str().as_bytes().to_vec());
        Ok(Name {
            id,
            files: vec![file],
        })
    }

    async fn rename(
        &mut self,
        id: u32,
        from: SftpString,
        to: SftpString,
    ) -> Result<Status, StatusCode> {
        let swap = !to.to_string_lossy().contains(".bobty-");
        let mut failing = self.options.fail_swap.lock().unwrap();
        if swap && *failing > 0 {
            *failing -= 1;
            return Err(StatusCode::Failure);
        }
        drop(failing);
        if fs::symlink_metadata(at(&to)).is_ok() {
            return Err(StatusCode::Failure);
        }
        fs::rename(at(&from), at(&to)).map_err(code)?;
        Ok(ok(id))
    }

    async fn extended(
        &mut self,
        id: u32,
        request: String,
        data: Vec<u8>,
    ) -> Result<Packet, StatusCode> {
        if request != "posix-rename@openssh.com" || !self.options.posix_rename {
            return Err(StatusCode::OpUnsupported);
        }
        let mut rest = &data[..];
        let mut next = || {
            let (len, tail) = rest.split_at(4);
            let (text, tail) = tail.split_at(u32::from_be_bytes(len.try_into().unwrap()) as usize);
            rest = tail;
            PathBuf::from(OsStr::from_bytes(text))
        };
        let (from, to) = (next(), next());
        fs::rename(from, to).map_err(code)?;
        Ok(Packet::Status(ok(id)))
    }
}
