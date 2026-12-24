//! Vault domain: hosts, folders, keys, snippets and known hosts. Secret fields are encrypted
//! with the local key and never leave Rust, except a host's password, a private key or its
//! passphrase the user asks to see.

pub mod commands;
pub mod document;
mod groups;
mod hosts;
mod key_file;
mod keys;
mod known_hosts;
mod model;
mod snippets;

pub use model::{
    AuthKind, Credentials, Group, Host, HostInput, HostKeyCheck, Key, KeySecret, KeyUpdate,
    KnownHost, SecretInput, Snippet,
};

use crate::shared::crypto::{self, SecretKey};
use crate::shared::error::{AppError, AppResult};
use crate::shared::local_key::{self, KeyStore};
use rusqlite::{Connection, OptionalExtension, params};
use std::time::{SystemTime, UNIX_EPOCH};
use zeroize::Zeroizing;

pub struct Vault<'a> {
    pub conn: &'a Connection,
    pub store: &'a dyn KeyStore,
}

impl Vault<'_> {
    pub fn has_secrets(&self) -> AppResult<bool> {
        Ok(self.conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM vault_hosts WHERE password IS NOT NULL)
                 OR EXISTS (SELECT 1 FROM vault_keys WHERE private_key IS NOT NULL)",
            [],
            |r| r.get(0),
        )?)
    }

    /// The way out when the local key is lost: drops every stored secret and starts a new key.
    /// `updated_at` stays, so sync won't take this for an edit and clear other devices too.
    pub fn reset_secrets(&self) -> AppResult<()> {
        local_key::replace(self.store)?;
        self.conn.execute_batch(
            "UPDATE vault_hosts SET password_lost = 1, password = NULL WHERE password IS NOT NULL;
             UPDATE vault_keys SET private_key = NULL, passphrase = NULL;",
        )?;
        Ok(())
    }

    /// Read only when a secret is needed, so opening the app shows no keychain prompt.
    fn key(&self) -> AppResult<SecretKey> {
        local_key::load(self.store, self.has_secrets()?)
    }

    fn seal(&self, aad: &str, plain: &str) -> AppResult<Vec<u8>> {
        crypto::seal(&self.key()?, aad, plain.as_bytes())
    }

    fn unseal(&self, aad: &str, sealed: Option<Vec<u8>>) -> AppResult<Option<Zeroizing<String>>> {
        let Some(sealed) = sealed else {
            return Ok(None);
        };
        let plain = crypto::open(&self.key()?, aad, &sealed)?;
        let text = std::str::from_utf8(&plain).map_err(|_| AppError::SecretUnreadable)?;
        Ok(Some(Zeroizing::new(text.to_owned())))
    }

    /// Refuses to overwrite a version the user hasn't seen.
    fn check_unchanged(
        &self,
        table: &str,
        id: Option<&str>,
        based_on: Option<i64>,
    ) -> AppResult<()> {
        if let (Some(id), Some(based_on)) = (id, based_on) {
            let sql = format!(
                "SELECT 1 FROM {table} WHERE id = ?1 AND updated_at = ?2 AND deleted_at IS NULL"
            );
            if !self.conn.prepare(&sql)?.exists(params![id, based_on])? {
                return Err(AppError::ItemChanged);
            }
        }
        Ok(())
    }

    /// `(id, created_at, updated_at)` for a write. An `id` must name an item that still exists.
    fn stamp(&self, table: &str, id: Option<&str>) -> AppResult<(String, i64, i64)> {
        let now = now_ms();
        let Some(id) = id else {
            return Ok((uuid::Uuid::new_v4().to_string(), now, now));
        };
        let (created, updated): (i64, i64) = self
            .conn
            .query_row(
                &format!(
                    "SELECT created_at, updated_at FROM {table} WHERE id = ?1 AND deleted_at IS NULL"
                ),
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| AppError::InvalidInput(format!("no such item in {table}: {id}")))?;
        Ok((id.to_owned(), created, later_than(updated)))
    }
}

/// The time for an edit of a version from `previous`. Sync compares times, so an edit must always
/// move forward, even with a wrong clock. The time also names the version: while the clock is
/// behind, two devices would both count on from `previous`, so the step is random.
fn later_than(previous: i64) -> i64 {
    match now_ms() {
        now if now > previous => now,
        _ => previous + 1 + (uuid::Uuid::new_v4().as_u128() % 1_000_000) as i64,
    }
}

pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

/// Trimmed, or `InvalidInput` when nothing is left.
fn required(field: &str, value: &str) -> AppResult<String> {
    match value.trim() {
        "" => Err(AppError::InvalidInput(format!("{field} is empty"))),
        v => Ok(v.to_owned()),
    }
}

#[cfg(test)]
mod tests;
