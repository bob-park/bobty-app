//! SSH domain. The only place that uses `russh`.

pub mod commands;
mod connect;
mod file_links;
pub mod key;
mod model;
mod remote;
mod remote_path;
mod sessions;
#[cfg(test)]
mod test_server;
#[cfg(all(test, unix))]
pub mod test_sftp;

pub use file_links::{FileLinks, LinkUse};
pub use model::{
    Answer, BoxFuture, ConnectionInfo, Delegate, Output, Prompt, Reason, SessionEvent, Target,
};
pub use remote::{EntryKind, Remote, RemoteEntry, RemoteReader, RemoteWriter};
pub use remote_path::RemotePath;
pub use sessions::Sessions;
