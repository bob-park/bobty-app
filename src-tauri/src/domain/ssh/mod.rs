//! SSH domain. The only place that uses `russh`.

pub mod commands;
mod connect;
pub mod key;
mod model;
mod remote;
mod remote_path;
mod sessions;
#[cfg(test)]
mod test_server;
#[cfg(all(test, unix))]
pub mod test_sftp;

pub use model::{
    Answer, BoxFuture, ConnectionInfo, Delegate, Output, Prompt, SessionEvent, Target,
};
pub use remote::{EntryKind, Remote, RemoteEntry, RemoteReader, RemoteWriter};
pub use remote_path::RemotePath;
pub use sessions::Sessions;
