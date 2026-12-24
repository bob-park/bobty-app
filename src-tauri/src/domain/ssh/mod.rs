//! SSH domain. The only place that uses `russh`.

pub mod commands;
mod connect;
mod exec;
mod file_links;
pub mod key;
mod model;
mod os;
mod ports;
mod proc_net;
mod remote;
mod remote_path;
mod sessions;
#[cfg(test)]
mod test_server;
#[cfg(all(test, unix))]
pub mod test_sftp;

pub use exec::ExecOutput;
pub use file_links::{FileLinks, LinkUse};
pub use model::{
    Answer, BoxFuture, ConnectStep, ConnectionInfo, Delegate, Output, Prompt, SessionEvent, Target,
};
pub use ports::{PortInfo, Ports};
pub use remote::{EntryKind, Remote, RemoteEntry, RemoteWriter};
pub use remote_path::RemotePath;
pub use sessions::Sessions;
