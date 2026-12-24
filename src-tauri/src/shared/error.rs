//! The single error type returned by commands. Serialized as `{ code, message }`.

use serde::{Serialize, Serializer, ser::SerializeStruct};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    /// The DB was written by a newer app version (e.g. an older build reinstalled over it).
    #[error("database schema v{found} is newer than this app supports (v{supported})")]
    SchemaTooNew { found: i64, supported: i64 },
    /// The OS keychain refused or failed.
    #[error("keychain error: {0}")]
    Keychain(String),
    /// A stored secret can't be decrypted, e.g. the local key is gone.
    #[error("a stored secret can't be read")]
    SecretUnreadable,
    #[error("not a private key this app can read")]
    KeyInvalid,
    #[error("the key needs a passphrase")]
    KeyPassphraseRequired,
    #[error("wrong passphrase for the key")]
    KeyPassphraseWrong,
    /// The server's key differs from the trusted one: possibly someone in the middle.
    #[error("the host key of {0} changed")]
    HostKeyChanged(String),
    #[error("could not connect: {0}")]
    ConnectFailed(String),
    #[error("the server did not answer in time")]
    ConnectTimeout,
    #[error("the server rejected the login")]
    AuthFailed,
    /// Only offers algorithms that are no longer safe.
    #[error("unsupported server: {0}")]
    UnsupportedServer(String),
    #[error("the server has no SFTP")]
    SftpUnavailable,
    #[error("not found")]
    NotFound,
    #[error("permission denied")]
    PermissionDenied,
    #[error("already exists")]
    AlreadyExists,
    #[error("no space left")]
    NoSpace,
    /// The other computer can't have a file of this name.
    #[error("unusable file name")]
    BadName,
    #[error("the file changed while it was copied")]
    SourceChanged,
    /// The old file may still have its temporary name. The next try gives it back its own.
    #[error("replacing stopped halfway")]
    ReplaceInterrupted,
    /// The server refused a file operation without a precise reason.
    #[error("the server refused: {0}")]
    Remote(String),
    /// The server's limit for channels is reached on every connection.
    #[error("the server opens no more channels")]
    ChannelRefused,
    /// The tools read `/proc`.
    #[error("not a Linux server")]
    NotLinux,
    #[error("no docker command")]
    DockerMissing,
    #[error("no permission to use Docker")]
    DockerDenied,
    #[error("the Docker daemon doesn't run")]
    DockerStopped,
    /// In Docker's own words.
    #[error("{0}")]
    DockerFailed(String),
    /// Another program has the number on this computer.
    #[error("the port is in use")]
    PortInUse,
    #[error("the connection was lost")]
    Disconnected,
    #[error("cancelled")]
    Cancelled,
    /// A newer app wrote the sync file. Never overwrite it.
    #[error("the sync file has a newer format")]
    SyncTooNew,
    #[error("the sync file is damaged")]
    SyncDamaged,
    /// The item is not the version the user edited: sync brought another one, or deleted it.
    #[error("the item was changed on another device")]
    ItemChanged,
    /// The keychain entry with the token and the key is gone, e.g. after moving to a new computer.
    #[error("the sync token and key are not in the keychain")]
    SyncKeyLost,
    /// Another device changed the passphrase, which makes a new Gist.
    #[error("the passphrase was changed on another device")]
    SyncPassphraseChanged,
    /// Or the encrypted part was changed: the two can't be told apart.
    #[error("the passphrase doesn't open the sync file")]
    SyncPassphraseWrong,
    #[error("GitHub doesn't accept the token")]
    SyncTokenRejected,
    #[error("the token may not use Gists")]
    SyncTokenScope,
    #[error("the Gist is gone")]
    SyncGone,
    /// No connection, or GitHub can't answer now. Trying again later helps.
    #[error("GitHub can't be reached: {0}")]
    SyncOffline(String),
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            AppError::InvalidInput(_) => "INVALID_INPUT",
            AppError::Db(_) => "DB",
            AppError::Io(_) => "IO",
            AppError::SchemaTooNew { .. } => "SCHEMA_TOO_NEW",
            AppError::Keychain(_) => "KEYCHAIN",
            AppError::SecretUnreadable => "SECRET_UNREADABLE",
            AppError::KeyInvalid => "KEY_INVALID",
            AppError::KeyPassphraseRequired => "KEY_PASSPHRASE_REQUIRED",
            AppError::KeyPassphraseWrong => "KEY_PASSPHRASE_WRONG",
            AppError::HostKeyChanged(_) => "HOST_KEY_CHANGED",
            AppError::ConnectFailed(_) => "CONNECT_FAILED",
            AppError::ConnectTimeout => "CONNECT_TIMEOUT",
            AppError::AuthFailed => "AUTH_FAILED",
            AppError::UnsupportedServer(_) => "UNSUPPORTED_SERVER",
            AppError::SftpUnavailable => "SFTP_UNAVAILABLE",
            AppError::NotFound => "NOT_FOUND",
            AppError::PermissionDenied => "PERMISSION_DENIED",
            AppError::AlreadyExists => "ALREADY_EXISTS",
            AppError::NoSpace => "NO_SPACE",
            AppError::BadName => "BAD_NAME",
            AppError::SourceChanged => "SOURCE_CHANGED",
            AppError::ReplaceInterrupted => "REPLACE_INTERRUPTED",
            AppError::Remote(_) => "REMOTE_FAILED",
            AppError::ChannelRefused => "CHANNEL_REFUSED",
            AppError::NotLinux => "NOT_LINUX",
            AppError::DockerMissing => "DOCKER_MISSING",
            AppError::DockerDenied => "DOCKER_DENIED",
            AppError::DockerStopped => "DOCKER_STOPPED",
            AppError::DockerFailed(_) => "DOCKER_FAILED",
            AppError::PortInUse => "PORT_IN_USE",
            AppError::Disconnected => "DISCONNECTED",
            AppError::Cancelled => "CANCELLED",
            AppError::SyncTooNew => "SYNC_TOO_NEW",
            AppError::SyncDamaged => "SYNC_DAMAGED",
            AppError::SyncPassphraseWrong => "SYNC_PASSPHRASE_WRONG",
            AppError::ItemChanged => "ITEM_CHANGED",
            AppError::SyncKeyLost => "SYNC_KEY_LOST",
            AppError::SyncPassphraseChanged => "SYNC_PASSPHRASE_CHANGED",
            AppError::SyncTokenRejected => "SYNC_TOKEN_REJECTED",
            AppError::SyncTokenScope => "SYNC_TOKEN_SCOPE",
            AppError::SyncGone => "SYNC_GONE",
            AppError::SyncOffline(_) => "SYNC_OFFLINE",
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut st = s.serialize_struct("AppError", 2)?;
        st.serialize_field("code", self.code())?;
        st.serialize_field("message", &self.to_string())?;
        st.end()
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_code_and_message() {
        let json = serde_json::to_value(AppError::InvalidInput("x".into())).unwrap();
        assert_eq!(json["code"], "INVALID_INPUT");
        assert_eq!(json["message"], "invalid input: x");
    }
}
