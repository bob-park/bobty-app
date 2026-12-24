use crate::domain::vault::{Host, HostKeyCheck, KnownHost};
use crate::shared::error::AppResult;
use serde::Serialize;
use std::pin::Pin;
use zeroize::Zeroizing;

/// Where to connect. Panes with an equal target share one connection.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Target {
    pub host_id: String,
    pub address: String,
    pub port: u16,
    pub username: String,
}

impl Target {
    /// As the page writes `Pane.server`.
    pub fn server(&self) -> String {
        format!("{}@{}:{}", self.username, self.address, self.port)
    }
}

impl From<&Host> for Target {
    fn from(host: &Host) -> Self {
        Self {
            host_id: host.id.clone(),
            address: host.address.clone(),
            port: host.port,
            username: host.username.clone(),
        }
    }
}

/// Something only the user can decide while connecting.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Prompt {
    HostKey {
        address: String,
        port: u16,
        algorithm: String,
        fingerprint: String,
    },
    Password {
        username: String,
        address: String,
        /// The last password was wrong.
        retry: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        reason: Option<Reason>,
    },
    /// Asked by the server (keyboard-interactive), e.g. a one-time code.
    Questions {
        username: String,
        address: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        reason: Option<Reason>,
        name: String,
        instructions: String,
        questions: Vec<Question>,
    },
}

/// Why a server that is already connected needs one more login.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    /// The open connection can't take another pane.
    ExtraPane,
    Files,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Question {
    pub text: String,
    /// False for secret input.
    pub echo: bool,
}

pub enum Answer {
    Accept,
    Text(Vec<Zeroizing<String>>),
    Cancel,
}

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Where a connection is. Each one is sent when it starts.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConnectStep {
    Tcp,
    Handshake,
    Auth,
    Shell,
}

/// What connecting needs from the app: the user and the trusted host keys.
pub trait Delegate: Send + Sync + 'static {
    fn step(&self, _step: ConnectStep) {}
    fn ask(&self, prompt: Prompt) -> BoxFuture<'_, Answer>;
    fn known_host(&self, address: &str, port: u16) -> AppResult<Option<KnownHost>>;
    fn check_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<HostKeyCheck>;
    fn trust_host_key(&self, address: &str, port: u16, key: &str) -> AppResult<()>;
    /// Some time after a login. `os` is an id like "ubuntu", "linux" or "windows".
    fn found_os(&self, _host_id: &str, _os: &str) {}
}

/// Sent to a pane, in order with its output.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SessionEvent {
    Connecting,
    Prompt {
        prompt_id: u64,
        prompt: Prompt,
    },
    Step {
        step: ConnectStep,
    },
    /// The server accepted the shell or the command.
    Connected,
    /// `code` is an `AppError` code, or `None` when the shell exited by itself.
    Closed {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<&'static str>,
    },
}

/// The pane's end of a session. Both return false once the page is gone.
pub trait Output: Send + Sync + 'static {
    fn data(&self, bytes: Vec<u8>) -> bool;
    fn event(&self, event: SessionEvent) -> bool;
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    pub host_id: String,
    /// `Target::server`: the host may be edited while this one is still connected.
    pub server: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u32>,
}
