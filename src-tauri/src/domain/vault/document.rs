//! The whole vault as one value, for sync. It holds passwords and private keys in plain, so
//! nothing here has `Debug` and nothing here may be logged.

use super::hosts::password_aad;
use super::keys::{passphrase_aad, private_aad};
use super::{AuthKind, Vault};
use crate::shared::crypto::{self, SecretKey};
use crate::shared::error::{AppError, AppResult};
use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// How many earlier versions an item remembers. A device that missed more edits than this gets a
/// needless conflict copy, never a lost edit.
const MAX_SEEN: usize = 100;

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Item<T> {
    pub id: String,
    pub created_at: i64,
    pub updated_at: i64,
    /// Times of earlier versions. A version that has seen another one's time comes after it.
    pub seen: BTreeSet<i64>,
    /// `None` = deleted.
    pub content: Option<T>,
}

impl<T> Item<T> {
    /// Adds times of earlier versions.
    pub fn remember(&mut self, times: impl IntoIterator<Item = i64>) {
        self.seen.extend(times);
        self.seen.remove(&self.updated_at);
        while self.seen.len() > MAX_SEEN {
            self.seen.pop_first();
        }
    }
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct GroupContent {
    pub name: String,
    #[serde(default)]
    pub parent_id: Option<String>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct HostContent {
    pub name: String,
    pub address: String,
    pub port: u16,
    pub username: String,
    pub auth_kind: AuthKind,
    pub password: Option<String>,
    /// There was a password, but this device can't read it any more.
    pub password_lost: bool,
    pub key_id: Option<String>,
    pub group_id: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct KeyContent {
    pub name: String,
    pub algorithm: String,
    pub public_key: String,
    /// `None` = lost on this device.
    pub private_key: Option<String>,
    pub passphrase: Option<String>,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct SnippetContent {
    pub name: String,
    pub command: String,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct KnownHostContent {
    pub algorithm: String,
    pub public_key: String,
}

#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Document {
    pub groups: Vec<Item<GroupContent>>,
    pub hosts: Vec<Item<HostContent>>,
    pub keys: Vec<Item<KeyContent>>,
    pub snippets: Vec<Item<SnippetContent>>,
    /// The id is `address:port`.
    pub known_hosts: Vec<Item<KnownHostContent>>,
}

type Versions = BTreeMap<String, BTreeSet<i64>>;

/// Opens and seals with one key, so the keychain is asked once and not per item.
struct Sealer(Option<SecretKey>);

impl Sealer {
    fn open(&self, aad: &str, sealed: Option<Vec<u8>>) -> AppResult<Option<String>> {
        let Some(sealed) = sealed else {
            return Ok(None);
        };
        let key = self.0.as_ref().ok_or(AppError::SecretUnreadable)?;
        let plain = crypto::open(key, aad, &sealed)?;
        let text = std::str::from_utf8(&plain).map_err(|_| AppError::SecretUnreadable)?;
        Ok(Some(text.to_owned()))
    }

    fn seal(&self, aad: &str, plain: Option<&String>) -> AppResult<Option<Vec<u8>>> {
        let Some(plain) = plain else {
            return Ok(None);
        };
        let key = self.0.as_ref().ok_or(AppError::SecretUnreadable)?;
        Ok(Some(crypto::seal(key, aad, plain.as_bytes())?))
    }
}

/// `id, created_at, updated_at, deleted_at` must be the first columns.
fn items<T>(
    conn: &Connection,
    versions: &mut Versions,
    sql: &str,
    content: impl Fn(&Row, &str) -> AppResult<T>,
) -> AppResult<Vec<Item<T>>> {
    let mut stmt = conn.prepare(sql)?;
    let mut rows = stmt.query([])?;
    let mut items = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let deleted: Option<i64> = row.get(3)?;
        let mut item = Item {
            created_at: row.get(1)?,
            updated_at: row.get(2)?,
            seen: BTreeSet::new(),
            content: match deleted {
                None => Some(content(row, &id)?),
                Some(_) => None,
            },
            id,
        };
        item.remember(versions.remove(&item.id).unwrap_or_default());
        items.push(item);
    }
    items.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(items)
}

/// An address that was trusted, removed and trusted again has several rows. The trusted one
/// counts, else the last removed one; the others are its earlier versions.
fn fold_addresses(items: Vec<Item<KnownHostContent>>) -> Vec<Item<KnownHostContent>> {
    let mut folded: Vec<Item<KnownHostContent>> = Vec::new();
    for item in items {
        match folded.last_mut().filter(|f| f.id == item.id) {
            Some(last) => {
                let rank = |i: &Item<KnownHostContent>| (i.content.is_some(), i.updated_at);
                let older = if rank(&item) > rank(last) {
                    std::mem::replace(last, item)
                } else {
                    item
                };
                last.remember(older.seen.into_iter().chain([older.updated_at]));
            }
            None => folded.push(item),
        }
    }
    folded
}

/// The items of `merged` that `current` doesn't have in this form.
fn changed<'a, T: PartialEq>(current: &[Item<T>], merged: &'a [Item<T>]) -> Vec<&'a Item<T>> {
    let current: BTreeMap<&str, &Item<T>> = current.iter().map(|i| (i.id.as_str(), i)).collect();
    merged
        .iter()
        .filter(|i| current.get(i.id.as_str()) != Some(i))
        .collect()
}

fn store_seen<T>(conn: &Connection, item: &Item<T>) -> AppResult<()> {
    let mut stmt = conn.prepare_cached("INSERT OR IGNORE INTO vault_versions VALUES (?1, ?2)")?;
    for time in &item.seen {
        stmt.execute(params![item.id, time])?;
    }
    Ok(())
}

impl Vault<'_> {
    /// Everything, deletions too, sorted by id. Fails when a stored secret can't be opened: an
    /// empty one would look like the user cleared it.
    pub fn export(&self) -> AppResult<Document> {
        let sealer = Sealer(match self.has_secrets()? {
            true => Some(self.key()?),
            false => None,
        });
        let mut versions = Versions::new();
        let mut stmt = self
            .conn
            .prepare("SELECT item, updated_at FROM vault_versions")?;
        let mut rows = stmt.query([])?;
        while let Some(r) = rows.next()? {
            versions.entry(r.get(0)?).or_default().insert(r.get(1)?);
        }
        let versions = &mut versions;
        Ok(Document {
            groups: items(
                self.conn,
                versions,
                "SELECT id, created_at, updated_at, deleted_at, name, parent_id FROM vault_groups",
                |r, _| {
                    Ok(GroupContent {
                        name: r.get(4)?,
                        parent_id: r.get(5)?,
                    })
                },
            )?,
            hosts: items(
                self.conn,
                versions,
                "SELECT id, created_at, updated_at, deleted_at, name, address, port, username,
                     auth_kind, password, password_lost, key_id, group_id, tags FROM vault_hosts",
                |r, id| {
                    Ok(HostContent {
                        name: r.get(4)?,
                        address: r.get(5)?,
                        port: r.get(6)?,
                        username: r.get(7)?,
                        auth_kind: AuthKind::parse(&r.get::<_, String>(8)?),
                        password: sealer.open(&password_aad(id), r.get(9)?)?,
                        password_lost: r.get(10)?,
                        key_id: r.get(11)?,
                        group_id: r.get(12)?,
                        tags: serde_json::from_str(&r.get::<_, String>(13)?).unwrap_or_default(),
                    })
                },
            )?,
            keys: items(
                self.conn,
                versions,
                "SELECT id, created_at, updated_at, deleted_at, name, algorithm, public_key,
                     private_key, passphrase FROM vault_keys",
                |r, id| {
                    Ok(KeyContent {
                        name: r.get(4)?,
                        algorithm: r.get(5)?,
                        public_key: r.get(6)?,
                        private_key: sealer.open(&private_aad(id), r.get(7)?)?,
                        passphrase: sealer.open(&passphrase_aad(id), r.get(8)?)?,
                    })
                },
            )?,
            snippets: items(
                self.conn,
                versions,
                "SELECT id, created_at, updated_at, deleted_at, name, command FROM vault_snippets",
                |r, _| {
                    Ok(SnippetContent {
                        name: r.get(4)?,
                        command: r.get(5)?,
                    })
                },
            )?,
            known_hosts: fold_addresses(items(
                self.conn,
                versions,
                "SELECT address || ':' || port, created_at, updated_at, deleted_at, algorithm,
                     public_key FROM vault_known_hosts",
                |r, _| {
                    Ok(KnownHostContent {
                        algorithm: r.get(4)?,
                        public_key: r.get(5)?,
                    })
                },
            )?),
        })
    }

    /// Makes this vault equal to `merged`, which must come from this vault's own `export`: an item
    /// it lacks stays. False when nothing differed.
    pub fn apply(&self, merged: &Document) -> AppResult<bool> {
        let current = self.export()?;
        let groups = changed(&current.groups, &merged.groups);
        let hosts = changed(&current.hosts, &merged.hosts);
        let keys = changed(&current.keys, &merged.keys);
        let snippets = changed(&current.snippets, &merged.snippets);
        let known_hosts = changed(&current.known_hosts, &merged.known_hosts);
        let count = groups.len() + hosts.len() + keys.len() + snippets.len() + known_hosts.len();
        if count == 0 {
            return Ok(false);
        }
        let brings_secrets = hosts
            .iter()
            .any(|h| h.content.as_ref().is_some_and(|c| c.password.is_some()))
            || keys
                .iter()
                .any(|k| k.content.as_ref().is_some_and(|c| c.private_key.is_some()));
        let sealer = Sealer(match brings_secrets {
            true => Some(self.key()?),
            false => None,
        });

        let tx = self.conn.unchecked_transaction()?;
        for item in groups {
            let c = item.content.as_ref();
            tx.execute(
                "INSERT INTO vault_groups (id, created_at, updated_at, deleted_at, name, parent_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (id) DO UPDATE SET created_at = ?2, updated_at = ?3, deleted_at = ?4,
                     name = ?5, parent_id = ?6",
                params![
                    item.id,
                    item.created_at,
                    item.updated_at,
                    c.is_none().then_some(item.updated_at),
                    c.map_or("", |c| &c.name),
                    c.and_then(|c| c.parent_id.as_ref()),
                ],
            )?;
            store_seen(&tx, item)?;
        }
        for item in hosts {
            let c = item.content.as_ref();
            let password = c.and_then(|c| c.password.as_ref());
            tx.execute(
                "INSERT INTO vault_hosts (id, created_at, updated_at, deleted_at, name, address, port,
                     username, auth_kind, password, password_lost, key_id, group_id, tags)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                 ON CONFLICT (id) DO UPDATE SET created_at = ?2, updated_at = ?3, deleted_at = ?4,
                     name = ?5, address = ?6, port = ?7, username = ?8, auth_kind = ?9,
                     password = ?10, password_lost = ?11, key_id = ?12, group_id = ?13, tags = ?14,
                     os = CASE WHEN address = ?6 AND port = ?7 THEN os END",
                params![
                    item.id,
                    item.created_at,
                    item.updated_at,
                    c.is_none().then_some(item.updated_at),
                    c.map_or("", |c| &c.name),
                    c.map_or("", |c| &c.address),
                    c.map_or(0, |c| c.port),
                    c.map_or("", |c| &c.username),
                    c.map_or(AuthKind::Password, |c| c.auth_kind).as_str(),
                    sealer.seal(&password_aad(&item.id), password)?,
                    c.is_some_and(|c| c.password_lost),
                    c.and_then(|c| c.key_id.as_ref()),
                    c.and_then(|c| c.group_id.as_ref()),
                    c.map_or("[]".into(), |c| serde_json::to_string(&c.tags)
                        .expect("strings serialize")),
                ],
            )?;
            store_seen(&tx, item)?;
        }
        for item in keys {
            let c = item.content.as_ref();
            let private = c.and_then(|c| c.private_key.as_ref());
            let passphrase = c.and_then(|c| c.passphrase.as_ref());
            tx.execute(
                "INSERT INTO vault_keys (id, created_at, updated_at, deleted_at, name, algorithm,
                     public_key, private_key, passphrase)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT (id) DO UPDATE SET created_at = ?2, updated_at = ?3, deleted_at = ?4,
                     name = ?5, algorithm = ?6, public_key = ?7, private_key = ?8, passphrase = ?9",
                params![
                    item.id,
                    item.created_at,
                    item.updated_at,
                    c.is_none().then_some(item.updated_at),
                    c.map_or("", |c| &c.name),
                    c.map_or("", |c| &c.algorithm),
                    c.map_or("", |c| &c.public_key),
                    sealer.seal(&private_aad(&item.id), private)?,
                    sealer.seal(&passphrase_aad(&item.id), passphrase)?,
                ],
            )?;
            store_seen(&tx, item)?;
        }
        for item in snippets {
            let c = item.content.as_ref();
            tx.execute(
                "INSERT INTO vault_snippets (id, created_at, updated_at, deleted_at, name, command)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (id) DO UPDATE SET created_at = ?2, updated_at = ?3, deleted_at = ?4,
                     name = ?5, command = ?6",
                params![
                    item.id,
                    item.created_at,
                    item.updated_at,
                    c.is_none().then_some(item.updated_at),
                    c.map_or("", |c| &c.name),
                    c.map_or("", |c| &c.command),
                ],
            )?;
            store_seen(&tx, item)?;
        }
        for item in known_hosts {
            let Some((address, port)) = item.id.rsplit_once(':') else {
                continue;
            };
            let c = item.content.as_ref();
            // `seen` already holds the times of the rows this replaces.
            tx.execute(
                "DELETE FROM vault_known_hosts WHERE address = ?1 AND port = CAST(?2 AS INTEGER)",
                [address, port],
            )?;
            tx.execute(
                "INSERT INTO vault_known_hosts (id, address, port, algorithm, public_key, created_at,
                     updated_at, deleted_at)
                 VALUES (?1, ?2, CAST(?3 AS INTEGER), ?4, ?5, ?6, ?7, ?8)",
                params![
                    uuid::Uuid::new_v4().to_string(),
                    address,
                    port,
                    c.map_or("", |c| &c.algorithm),
                    c.map_or("", |c| &c.public_key),
                    item.created_at,
                    item.updated_at,
                    c.is_none().then_some(item.updated_at),
                ],
            )?;
            store_seen(&tx, item)?;
        }
        tx.commit()?;
        Ok(true)
    }
}
