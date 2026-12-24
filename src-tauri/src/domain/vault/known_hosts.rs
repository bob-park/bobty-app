//! One trusted host key per `address:port`. Host names ignore case, so they are stored lowercase.

use super::{HostKeyCheck, KnownHost, Vault};
use crate::domain::ssh::key;
use crate::shared::error::{AppError, AppResult};
use rusqlite::{OptionalExtension, Row, params};

const TABLE: &str = "vault_known_hosts";
const SELECT: &str = "SELECT id, address, port, algorithm, public_key FROM vault_known_hosts WHERE deleted_at IS NULL";

fn from_row(r: &Row) -> rusqlite::Result<KnownHost> {
    let public_key: String = r.get(4)?;
    Ok(KnownHost {
        id: r.get(0)?,
        address: r.get(1)?,
        port: r.get(2)?,
        algorithm: r.get(3)?,
        fingerprint: key::fingerprint(&public_key).unwrap_or_default(),
        public_key,
    })
}

/// `<algorithm> <base64>`; a comment doesn't make a different key.
fn without_comment(public_key: &str) -> String {
    let parts: Vec<&str> = public_key.split_whitespace().take(2).collect();
    parts.join(" ")
}

impl Vault<'_> {
    pub fn known_hosts(&self) -> AppResult<Vec<KnownHost>> {
        let mut stmt = self
            .conn
            .prepare(&format!("{SELECT} ORDER BY address, port"))?;
        let rows = stmt.query_map([], from_row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn known_host(&self, address: &str, port: u16) -> AppResult<Option<KnownHost>> {
        Ok(self
            .conn
            .query_row(
                &format!("{SELECT} AND address = ?1 AND port = ?2"),
                params![address.to_lowercase(), port],
                from_row,
            )
            .optional()?)
    }

    pub fn check_host_key(
        &self,
        address: &str,
        port: u16,
        public_key: &str,
    ) -> AppResult<HostKeyCheck> {
        Ok(match self.known_host(address, port)? {
            None => HostKeyCheck::Unknown,
            Some(k) if k.public_key == without_comment(public_key) => HostKeyCheck::Known,
            Some(k) => HostKeyCheck::Changed {
                expected_fingerprint: k.fingerprint,
            },
        })
    }

    /// Never replaces a different key: the user has to delete the old one first.
    pub fn trust_host_key(&self, address: &str, port: u16, public_key: &str) -> AppResult<()> {
        match self.check_host_key(address, port, public_key)? {
            HostKeyCheck::Known => return Ok(()),
            HostKeyCheck::Changed { .. } => {
                return Err(AppError::HostKeyChanged(format!("{address}:{port}")));
            }
            HostKeyCheck::Unknown => {}
        }
        let public_key = without_comment(public_key);
        let algorithm = public_key.split(' ').next().unwrap_or_default();
        let (id, created, now) = self.stamp(TABLE, None)?;
        // Later than what this address had before, even with a wrong clock.
        let before: Option<i64> = self.conn.query_row(
            "SELECT max(updated_at) FROM vault_known_hosts WHERE address = ?1 AND port = ?2",
            params![address.to_lowercase(), port],
            |r| r.get(0),
        )?;
        let updated = before.map_or(now, |b| now.max(b + 1));
        self.conn.execute(
            "INSERT INTO vault_known_hosts (id, address, port, algorithm, public_key, created_at,
                 updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id,
                address.to_lowercase(),
                port,
                algorithm,
                public_key,
                created,
                updated
            ],
        )?;
        Ok(())
    }

    /// Keeps the address, so the deletion can be matched by `address:port` when syncing.
    pub fn delete_known_host(&self, id: &str) -> AppResult<()> {
        let (id, _, updated) = self.stamp(TABLE, Some(id))?;
        self.conn.execute(
            "UPDATE vault_known_hosts SET algorithm = '', public_key = '', updated_at = ?2,
                 deleted_at = ?2 WHERE id = ?1",
            params![id, updated],
        )?;
        Ok(())
    }
}
