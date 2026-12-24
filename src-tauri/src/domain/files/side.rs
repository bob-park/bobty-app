//! A place on this computer or on the server, so a transfer needs only one set of rules.

use super::copy::{CancelFlag, Outcome, Replace, download, io_error, upload};
use super::names;
use crate::domain::ssh::{EntryKind, Remote, RemoteEntry, RemotePath};
use crate::shared::error::{AppError, AppResult};
use std::path::PathBuf;
use std::time::UNIX_EPOCH;
use tokio::fs;
use uuid::Uuid;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Side {
    Here(PathBuf),
    There(RemotePath),
}

#[derive(Clone, Copy, Debug)]
pub struct Found {
    pub kind: EntryKind,
    pub size: u64,
    pub modified: Option<i64>,
}

/// An entry of a folder that is being sent.
pub struct Child {
    pub from: Side,
    /// As on its own side, for people.
    pub shown: String,
    /// On the other side. An error when it has no such name there.
    pub name: AppResult<String>,
    /// An error when only its name can be read.
    pub found: AppResult<Found>,
}

impl From<&RemoteEntry> for Found {
    fn from(e: &RemoteEntry) -> Self {
        Self {
            kind: e.kind,
            size: e.size,
            modified: e.modified,
        }
    }
}

impl From<&std::fs::Metadata> for Found {
    fn from(m: &std::fs::Metadata) -> Self {
        let kind = match m.file_type() {
            t if t.is_symlink() => EntryKind::Link,
            t if t.is_dir() => EntryKind::Folder,
            t if t.is_file() => EntryKind::File,
            _ => EntryKind::Other,
        };
        let modified = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok());
        Self {
            kind,
            size: m.len(),
            modified: modified.map(|d| d.as_millis() as i64),
        }
    }
}

impl Side {
    pub fn display(&self) -> String {
        match self {
            Side::Here(path) => path.to_string_lossy().into_owned(),
            Side::There(path) => path.display(),
        }
    }

    pub fn join(&self, name: &str) -> Self {
        match self {
            Side::Here(path) => Side::Here(path.join(name)),
            Side::There(path) => Side::There(path.join(name.as_bytes())),
        }
    }

    /// The last part, for people.
    pub fn shown(&self) -> String {
        match self {
            Side::Here(path) => {
                let name = path.file_name().unwrap_or_default();
                name.to_string_lossy().into_owned()
            }
            Side::There(path) => String::from_utf8_lossy(path.name()).into_owned(),
        }
    }

    /// The last part, as it will be called on the other side.
    pub fn name(&self) -> AppResult<String> {
        match self {
            Side::Here(_) => match names::remote_name(&self.shown()) {
                name if name.is_empty() => Err(AppError::BadName),
                name => Ok(name),
            },
            Side::There(path) => there_to_here(path.name()),
        }
    }

    /// `None` when nothing is there. `follow`: look behind a link.
    pub async fn look(&self, r: &Remote, follow: bool) -> AppResult<Option<Found>> {
        match self {
            Side::Here(path) => {
                let found = if follow {
                    fs::metadata(path).await
                } else {
                    fs::symlink_metadata(path).await
                };
                match found.map_err(io_error) {
                    Ok(m) => Ok(Some(Found::from(&m))),
                    Err(AppError::NotFound) => Ok(None),
                    Err(e) => Err(e),
                }
            }
            Side::There(path) => {
                let found = if follow {
                    r.stat(path).await
                } else {
                    r.lstat(path).await
                };
                Ok(found?.as_ref().map(Found::from))
            }
        }
    }

    pub async fn children(&self, r: &Remote) -> AppResult<Vec<Child>> {
        let mut children = vec![];
        match self {
            Side::Here(path) => {
                let mut entries = fs::read_dir(path).await.map_err(io_error)?;
                while let Some(entry) = entries.next_entry().await.map_err(io_error)? {
                    let from = Side::Here(entry.path());
                    // Of the link itself.
                    let found = entry.metadata().await.map_err(io_error);
                    children.push(Child {
                        shown: from.shown(),
                        name: from.name(),
                        from,
                        found: found.map(|m| Found::from(&m)),
                    });
                }
            }
            Side::There(path) => {
                let folder = path.join(b"").as_bytes().len();
                for entry in r.list_plain(path).await? {
                    // Not `path.name()`: the server may have sent "../x".
                    let name = there_to_here(&entry.path.as_bytes()[folder..]);
                    children.push(Child {
                        name,
                        found: Ok(Found::from(&entry)),
                        shown: entry.name,
                        from: Side::There(entry.path),
                    });
                }
            }
        }
        children.sort_by(|a, b| a.shown.cmp(&b.shown));
        Ok(children)
    }

    pub async fn names(&self, r: &Remote) -> AppResult<Vec<String>> {
        match self {
            Side::Here(path) => {
                let mut names = vec![];
                let mut entries = fs::read_dir(path).await.map_err(io_error)?;
                while let Some(entry) = entries.next_entry().await.map_err(io_error)? {
                    names.push(entry.file_name().to_string_lossy().into_owned());
                }
                Ok(names)
            }
            Side::There(path) => {
                let entries = r.list_plain(path).await?;
                Ok(entries.into_iter().map(|e| e.name).collect())
            }
        }
    }

    pub async fn create_folder(&self, r: &Remote) -> AppResult<()> {
        match self {
            Side::Here(path) => fs::create_dir(path).await.map_err(io_error),
            Side::There(path) => r.create_folder(path).await,
        }
    }

    /// To the other side.
    pub async fn copy(
        &self,
        r: &Remote,
        to: &Side,
        how: Replace,
        job: Uuid,
        on_bytes: &(dyn Fn(u64) + Sync),
        cancel: &CancelFlag,
    ) -> AppResult<Outcome> {
        match (self, to) {
            (Side::Here(from), Side::There(to)) => {
                upload(r, from, to, how, job, on_bytes, cancel).await
            }
            (Side::There(from), Side::Here(to)) => {
                download(r, from, to, how, job, on_bytes, cancel).await
            }
            _ => Err(AppError::InvalidInput("same side".into())),
        }
    }
}

fn there_to_here(raw: &[u8]) -> AppResult<String> {
    names::local_name(raw, cfg!(windows))
}
