use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

/// What to do with a stored secret when saving. The webview never receives the current value.
#[derive(Deserialize)]
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum SecretInput {
    Keep,
    Clear,
    Set(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthKind {
    Password,
    Key,
}

impl AuthKind {
    /// An unknown stored value falls back to password, which asks when none is saved.
    pub fn parse(s: &str) -> AuthKind {
        match s {
            "key" => AuthKind::Key,
            _ => AuthKind::Password,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            AuthKind::Password => "password",
            AuthKind::Key => "key",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Host {
    pub id: String,
    pub name: String,
    pub address: String,
    pub port: u16,
    pub username: String,
    pub auth_kind: AuthKind,
    pub has_password: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    pub tags: Vec<String>,
    /// Learned at the last login. This device only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInput {
    /// `None` adds a host.
    pub id: Option<String>,
    /// `updated_at` of the version the user edited. `None` overwrites any.
    pub based_on: Option<i64>,
    pub name: String,
    pub address: String,
    pub port: u16,
    pub username: String,
    pub auth_kind: AuthKind,
    pub password: SecretInput,
    pub key_id: Option<String>,
    pub group_id: Option<String>,
    pub tags: Vec<String>,
}

/// Shown as a folder.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub id: String,
    pub name: String,
    /// `None` = at the top.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Key {
    pub id: String,
    pub name: String,
    pub algorithm: String,
    pub public_key: String,
    pub fingerprint: String,
    /// False after `reset_secrets`: the key has to be imported again.
    pub has_private_key: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snippet {
    pub id: String,
    pub name: String,
    pub command: String,
    pub updated_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownHost {
    pub id: String,
    pub address: String,
    pub port: u16,
    pub algorithm: String,
    pub public_key: String,
    pub fingerprint: String,
}

#[derive(Debug, PartialEq)]
pub enum HostKeyCheck {
    Known,
    Unknown,
    Changed { expected_fingerprint: String },
}

/// What a host logs in with. Has no `Debug`, so it can't end up in a log.
#[derive(Clone)]
pub enum Credentials {
    Password(Zeroizing<String>),
    Key {
        pem: Zeroizing<String>,
        passphrase: Option<Zeroizing<String>>,
        /// For servers that want both. Never saved: only kept from an earlier login.
        password: Option<Zeroizing<String>>,
    },
    /// Nothing saved: ask when connecting.
    Ask,
}
