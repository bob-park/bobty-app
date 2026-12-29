use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

/// What to do with a stored secret when saving. The current value reaches the webview only when
/// the user asks to see it.
#[derive(Deserialize)]
#[serde(tag = "action", content = "value", rename_all = "lowercase")]
pub enum SecretInput {
    Keep,
    Clear,
    Set(String),
    /// The one of the host with this id, for a copy of it.
    Copy(String),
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
    /// Dropped by `reset_secrets` and not brought back by a sync yet.
    pub password_lost: bool,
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
    pub has_passphrase: bool,
    pub updated_at: i64,
}

/// A change to a key. Has no `Debug`, so its secrets can't end up in a log.
pub struct KeyUpdate<'a> {
    pub id: &'a str,
    /// `updated_at` of the version the user edited. `None` overwrites any.
    pub based_on: Option<i64>,
    pub name: &'a str,
    /// `None` keeps the stored one.
    pub pem: Option<&'a str>,
    /// Opens the private key. `None` keeps the stored one, "" means there is none.
    pub passphrase: Option<&'a str>,
}

/// A stored secret of a key the user asks to see.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum KeySecret {
    PrivateKey,
    Passphrase,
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
