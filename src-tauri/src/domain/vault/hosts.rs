use super::{AuthKind, Host, HostInput, SecretInput, Vault, required};
use crate::shared::error::{AppError, AppResult};
use rusqlite::{OptionalExtension, Row, params};
use zeroize::Zeroizing;

const TABLE: &str = "vault_hosts";
const MAX_TAGS: usize = 20;
const MAX_TAG_CHARS: usize = 32;

/// A folder that no longer exists (deleted on another device) reads as none.
const SELECT: &str = "SELECT h.id, h.name, h.address, h.port, h.username, h.auth_kind,
        h.password IS NOT NULL, h.key_id, g.id, h.tags, h.created_at, h.os, h.updated_at
    FROM vault_hosts h LEFT JOIN vault_groups g ON g.id = h.group_id AND g.deleted_at IS NULL
    WHERE h.deleted_at IS NULL";

fn from_row(r: &Row) -> rusqlite::Result<Host> {
    Ok(Host {
        id: r.get(0)?,
        name: r.get(1)?,
        address: r.get(2)?,
        port: r.get(3)?,
        username: r.get(4)?,
        auth_kind: AuthKind::parse(&r.get::<_, String>(5)?),
        has_password: r.get(6)?,
        key_id: r.get(7)?,
        group_id: r.get(8)?,
        tags: serde_json::from_str(&r.get::<_, String>(9)?).unwrap_or_default(),
        created_at: r.get(10)?,
        os: r.get(11)?,
        updated_at: r.get(12)?,
    })
}

pub(super) fn password_aad(id: &str) -> String {
    format!("host:{id}:password")
}

/// Trims, drops blanks and case-insensitive repeats, keeps the order.
fn normalize_tags(raw: &[String]) -> AppResult<Vec<String>> {
    let mut tags: Vec<String> = Vec::new();
    for tag in raw.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        if tag.chars().count() > MAX_TAG_CHARS {
            return Err(AppError::InvalidInput(format!("tag too long: {tag}")));
        }
        if !tags.iter().any(|t| t.to_lowercase() == tag.to_lowercase()) {
            tags.push(tag.to_owned());
        }
    }
    if tags.len() > MAX_TAGS {
        return Err(AppError::InvalidInput("too many tags".into()));
    }
    Ok(tags)
}

impl Vault<'_> {
    pub fn hosts(&self) -> AppResult<Vec<Host>> {
        let mut stmt = self
            .conn
            .prepare(&format!("{SELECT} ORDER BY h.created_at"))?;
        let rows = stmt.query_map([], from_row)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn host(&self, id: &str) -> AppResult<Host> {
        self.conn
            .query_row(&format!("{SELECT} AND h.id = ?1"), [id], from_row)
            .optional()?
            .ok_or_else(|| AppError::InvalidInput(format!("no such host: {id}")))
    }

    pub fn host_password(&self, id: &str) -> AppResult<Option<Zeroizing<String>>> {
        let sealed = self
            .conn
            .query_row(
                "SELECT password FROM vault_hosts WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        self.unseal(&password_aad(id), sealed)
    }

    pub fn save_host(&self, input: HostInput) -> AppResult<Host> {
        let address = required("address", &input.address)?;
        if address.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err(AppError::InvalidInput("address has a space".into()));
        }
        let username = required("username", &input.username)?;
        if input.port == 0 {
            return Err(AppError::InvalidInput("port is 0".into()));
        }
        let name = match input.name.trim() {
            "" => address.clone(),
            n => n.to_owned(),
        };
        let tags = serde_json::to_string(&normalize_tags(&input.tags)?).expect("strings serialize");
        self.check_unchanged(TABLE, input.id.as_deref(), input.based_on)?;
        let (id, created, updated) = self.stamp(TABLE, input.id.as_deref())?;
        let password = match &input.password {
            SecretInput::Set(p) if !p.is_empty() => Some(self.seal(&password_aad(&id), p)?),
            _ => None,
        };
        let keep = matches!(input.password, SecretInput::Keep);
        self.conn.execute(
            "INSERT INTO vault_hosts (id, name, address, port, username, auth_kind, password, key_id,
                 group_id, tags, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT (id) DO UPDATE SET name = ?2, address = ?3, port = ?4, username = ?5,
                 auth_kind = ?6, password = CASE WHEN ?13 THEN password ELSE ?7 END, key_id = ?8,
                 group_id = ?9, tags = ?10, updated_at = ?12,
                 password_lost = password_lost AND ?13,
                 os = CASE WHEN address = ?3 AND port = ?4 THEN os END",
            params![
                id,
                name,
                address,
                input.port,
                username,
                input.auth_kind.as_str(),
                password,
                input.key_id,
                input.group_id,
                tags,
                created,
                updated,
                keep
            ],
        )?;
        self.host(&id)
    }

    /// The password is encrypted again, because a sealed value only opens for its own host.
    pub fn duplicate_host(&self, id: &str, name: &str) -> AppResult<Host> {
        let host = self.host(id)?;
        let password = match self.host_password(id)? {
            Some(p) => SecretInput::Set(p.to_string()),
            None => SecretInput::Clear,
        };
        self.save_host(HostInput {
            id: None,
            based_on: None,
            name: name.to_owned(),
            address: host.address,
            port: host.port,
            username: host.username,
            auth_kind: host.auth_kind,
            password,
            key_id: host.key_id,
            group_id: host.group_id,
            tags: host.tags,
        })
    }

    /// False when nothing changed.
    pub fn set_host_os(&self, id: &str, os: &str) -> AppResult<bool> {
        let changed = self.conn.execute(
            "UPDATE vault_hosts SET os = ?2 WHERE id = ?1 AND os IS NOT ?2 AND deleted_at IS NULL",
            [id, os],
        )?;
        Ok(changed > 0)
    }

    pub fn delete_host(&self, id: &str) -> AppResult<()> {
        let (id, _, updated) = self.stamp(TABLE, Some(id))?;
        self.conn.execute(
            "UPDATE vault_hosts SET name = '', address = '', username = '', password = NULL,
                 key_id = NULL, group_id = NULL, tags = '[]', os = NULL, updated_at = ?2, deleted_at = ?2
             WHERE id = ?1",
            params![id, updated],
        )?;
        Ok(())
    }
}
