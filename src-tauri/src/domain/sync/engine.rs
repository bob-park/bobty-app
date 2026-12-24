//! Runs a sync: read the Gist, open it, merge, save here, write back. One run at a time.

use super::envelope::{self, FileKey};
use super::gist::Gists;
use super::merge::{merge, restore_deleted};
use crate::domain::vault::document::{Document, Item};
use crate::domain::vault::{Vault, now_ms};
use crate::shared::crypto::SecretKey;
use crate::shared::error::{AppError, AppResult};
use crate::shared::local_key::KeyStore;
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use zeroize::Zeroizing;

/// Where this device keeps its data.
#[derive(Clone, Copy)]
pub struct Device<'a> {
    pub db: &'a Mutex<Connection>,
    /// The key of the local secrets.
    pub local: &'a dyn KeyStore,
    /// The token and the key of the sync file.
    pub sync: &'a dyn KeyStore,
    /// Added to the name of a conflict copy.
    pub copy_suffix: &'a str,
}

/// `at` is when the last sync worked, in Unix ms.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SyncStatus {
    /// Not connected.
    Off,
    /// Connected, but switched off.
    Paused {
        at: Option<i64>,
    },
    Syncing,
    Synced {
        at: i64,
    },
    /// Tried again by itself.
    Offline {
        at: Option<i64>,
    },
    /// Needs the user.
    Stopped {
        code: &'static str,
        at: Option<i64>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Counts {
    pub hosts: usize,
    pub groups: usize,
    pub keys: usize,
    pub snippets: usize,
}

pub enum Notice {
    Status(SyncStatus),
    /// A sync changed the vault here.
    Applied,
}

/// What it takes to sync. Without `Debug`, so it can't end up in a log.
#[derive(Clone)]
struct Access {
    token: Zeroizing<String>,
    key: FileKey,
    gist: String,
    /// The Gist from before a passphrase change, until it is deleted.
    old_gist: Option<String>,
}

/// `Access` as the keychain keeps it: one entry, so a new key and its Gist change together.
#[derive(Serialize, Deserialize)]
struct Stored {
    token: String,
    key: String,
    salt: String,
    gist: String,
    old_gist: Option<String>,
}

impl Access {
    fn load(store: &dyn KeyStore) -> AppResult<Self> {
        let json = Zeroizing::new(store.get()?.ok_or(AppError::SyncKeyLost)?);
        let stored: Stored = serde_json::from_slice(&json).map_err(|_| AppError::SyncKeyLost)?;
        let bytes = |text: &str| BASE64.decode(text).map(Zeroizing::new).ok();
        let key = bytes(&stored.key).ok_or(AppError::SyncKeyLost)?;
        let salt = bytes(&stored.salt).and_then(|s| s.as_slice().try_into().ok());
        Ok(Self {
            token: Zeroizing::new(stored.token),
            key: FileKey {
                key: SecretKey::from_slice(&key)?,
                salt: salt.ok_or(AppError::SyncKeyLost)?,
            },
            gist: stored.gist,
            old_gist: stored.old_gist,
        })
    }

    fn save(&self, store: &dyn KeyStore) -> AppResult<()> {
        let stored = Stored {
            token: self.token.to_string(),
            key: BASE64.encode(self.key.key.as_bytes()),
            salt: BASE64.encode(self.key.salt),
            gist: self.gist.clone(),
            old_gist: self.old_gist.clone(),
        };
        store.set(&Zeroizing::new(
            serde_json::to_vec(&stored).expect("strings serialize"),
        ))
    }
}

// Keys of the `sync_state` table.
/// There while connected, so the status needs no keychain.
const CONNECTED: &str = "connected";
const AT: &str = "at";
const ENABLED: &str = "enabled";

impl Device<'_> {
    fn get(&self, key: &str) -> AppResult<Option<String>> {
        let conn = self.db.lock().unwrap();
        let mut stmt = conn.prepare_cached("SELECT value FROM sync_state WHERE key = ?1")?;
        Ok(stmt.query_row([key], |r| r.get(0)).optional()?)
    }

    fn set(&self, key: &str, value: &str) -> AppResult<()> {
        self.db.lock().unwrap().execute(
            "INSERT OR REPLACE INTO sync_state VALUES (?1, ?2)",
            params![key, value],
        )?;
        Ok(())
    }

    fn at(&self) -> AppResult<Option<i64>> {
        Ok(self.get(AT)?.and_then(|at| at.parse().ok()))
    }

    fn vault<T>(&self, f: impl FnOnce(&Vault) -> T) -> T {
        f(&Vault {
            conn: &self.db.lock().unwrap(),
            store: self.local,
        })
    }

    /// The token the user typed, or the stored one.
    fn token(&self, typed: Option<&str>) -> AppResult<Zeroizing<String>> {
        match typed {
            Some(token) => Ok(Zeroizing::new(token.trim().to_owned())),
            None => Ok(Access::load(self.sync)?.token),
        }
    }
}

pub struct Engine {
    gists: Gists,
    /// Held for a whole run, so two never overlap.
    /// Has the Gist the user opened but didn't import yet.
    run: tokio::sync::Mutex<Option<Access>>,
    /// `None` until the first run after the start.
    last: Mutex<Option<SyncStatus>>,
    notify: Box<dyn Fn(Notice) + Send + Sync>,
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| AppError::Io(std::io::Error::other(e)))?
}

fn count<T>(items: &[Item<T>]) -> usize {
    items.iter().filter(|i| i.content.is_some()).count()
}

impl Engine {
    pub fn new(gists: Gists, notify: impl Fn(Notice) + Send + Sync + 'static) -> Self {
        Self {
            gists,
            run: Default::default(),
            last: Default::default(),
            notify: Box::new(notify),
        }
    }

    pub fn status(&self, d: Device<'_>) -> AppResult<SyncStatus> {
        if d.get(CONNECTED)?.is_none() {
            return Ok(SyncStatus::Off);
        }
        let at = d.at()?;
        if d.get(ENABLED)?.is_some_and(|v| v == "false") {
            return Ok(SyncStatus::Paused { at });
        }
        let last = self.last.lock().unwrap().clone();
        Ok(last.unwrap_or(match at {
            Some(at) => SyncStatus::Synced { at },
            None => SyncStatus::Offline { at },
        }))
    }

    /// Only the user can go on from here. Resetting unreadable secrets changes the vault, so
    /// after a change that one is worth another try.
    pub fn is_stopped(&self, changed: bool) -> bool {
        match *self.last.lock().unwrap() {
            Some(SyncStatus::Stopped { code, .. }) => !(changed && code == "SECRET_UNREADABLE"),
            _ => false,
        }
    }

    /// Notes how a run ended and tells the windows. Asks `status` again, because the user may
    /// have switched sync off meanwhile.
    fn finish(&self, d: Device<'_>, result: AppResult<()>) -> AppResult<SyncStatus> {
        let status = match result {
            Ok(()) => {
                let at = now_ms();
                d.set(AT, &at.to_string())?;
                SyncStatus::Synced { at }
            }
            Err(AppError::SyncOffline(reason)) => {
                log::warn!("sync: {reason}");
                SyncStatus::Offline { at: d.at()? }
            }
            Err(e) => {
                log::warn!("sync stopped: {}", e.code());
                SyncStatus::Stopped {
                    code: e.code(),
                    at: d.at()?,
                }
            }
        };
        *self.last.lock().unwrap() = Some(status);
        self.tell(d)
    }

    fn tell(&self, d: Device<'_>) -> AppResult<SyncStatus> {
        let status = self.status(d)?;
        (self.notify)(Notice::Status(status.clone()));
        Ok(status)
    }

    /// When the account's sync file was last changed; `None` when there is none.
    pub async fn look(&self, token: &str) -> AppResult<Option<String>> {
        let found = self.gists.find(token.trim()).await?;
        Ok(found.map(|f| f.updated_at))
    }

    /// Opens the account's file and says what is in it. `import` goes on from here.
    pub async fn unlock(
        &self,
        d: Device<'_>,
        token: Option<&str>,
        passphrase: &str,
    ) -> AppResult<Counts> {
        let mut opened = self.run.lock().await;
        *opened = None;
        let token = d.token(token)?;
        let gist = self.gists.find(&token).await?.ok_or(AppError::SyncGone)?.id;
        let file = self.gists.read(&token, &gist).await?;
        let salt = envelope::salt_of(&file)?;
        let passphrase = Zeroizing::new(passphrase.to_owned());
        let key = blocking(move || envelope::derive(&passphrase, salt)).await?;
        let doc = envelope::open(&file, &key)?;
        *opened = Some(Access {
            token,
            key,
            gist,
            old_gist: None,
        });
        Ok(Counts {
            hosts: count(&doc.hosts),
            groups: count(&doc.groups),
            keys: count(&doc.keys),
            snippets: count(&doc.snippets),
        })
    }

    /// Merges what `unlock` opened and stays connected to it.
    pub async fn import(&self, d: Device<'_>) -> AppResult<SyncStatus> {
        let mut opened = self.run.lock().await;
        let access = opened
            .as_mut()
            .ok_or_else(|| AppError::InvalidInput("nothing is unlocked".into()))?;
        // Entering a new passphrase comes through here too, but is no import.
        let is_import = d.get(CONNECTED)?.is_none();
        self.exchange(d, access, is_import).await?;
        self.connect(d, access)?;
        *opened = None;
        self.finish(d, Ok(()))
    }

    /// Makes a new Gist from this device's vault and stays connected to it.
    pub async fn start(
        &self,
        d: Device<'_>,
        token: Option<&str>,
        passphrase: &str,
    ) -> AppResult<SyncStatus> {
        let _run = self.run.lock().await;
        let token = d.token(token)?;
        if self.gists.find(&token).await?.is_some() {
            return Err(AppError::AlreadyExists);
        }
        let mut access = self.create(d, token, passphrase).await?;
        if let Err(e) = self.connect(d, &mut access) {
            let _ = self.gists.delete(&access.token, &access.gist).await;
            return Err(e);
        }
        self.finish(d, Ok(()))
    }

    async fn create(
        &self,
        d: Device<'_>,
        token: Zeroizing<String>,
        passphrase: &str,
    ) -> AppResult<Access> {
        let passphrase = Zeroizing::new(passphrase.to_owned());
        let key = blocking(move || envelope::new_key(&passphrase)).await?;
        let doc = d.vault(|v| v.export())?;
        let gist = self
            .gists
            .create(&token, &envelope::seal(&doc, &key)?)
            .await?;
        Ok(Access {
            token,
            key,
            gist,
            old_gist: None,
        })
    }

    fn connect(&self, d: Device<'_>, access: &mut Access) -> AppResult<()> {
        if let Ok(before) = Access::load(d.sync) {
            access.old_gist = before.old_gist.filter(|old| *old != access.gist);
        }
        access.save(d.sync)?;
        d.set(ENABLED, "true")?;
        d.set(CONNECTED, "true")
    }

    /// One turn. Does nothing while not connected or switched off.
    pub async fn sync(&self, d: Device<'_>) -> AppResult<SyncStatus> {
        let _run = self.run.lock().await;
        let status = self.status(d)?;
        if matches!(status, SyncStatus::Off | SyncStatus::Paused { .. }) {
            return Ok(status);
        }
        self.turn(d).await
    }

    async fn turn(&self, d: Device<'_>) -> AppResult<SyncStatus> {
        *self.last.lock().unwrap() = Some(SyncStatus::Syncing);
        self.tell(d)?;
        let result = self.exchange_stored(d).await;
        self.finish(d, result)
    }

    async fn exchange_stored(&self, d: Device<'_>) -> AppResult<()> {
        let mut access = Access::load(d.sync)?;
        match self.exchange(d, &access, false).await {
            Ok(()) => {}
            // Another device changed the passphrase, or the user deleted the Gist.
            Err(AppError::SyncGone) => {
                return Err(match self.gists.find(&access.token).await? {
                    Some(_) => AppError::SyncPassphraseChanged,
                    None => AppError::SyncGone,
                });
            }
            Err(e) => return Err(e),
        }
        self.delete_old(d, &mut access).await
    }

    /// Read, open, merge, save here, write back. The vault is locked only in between, and read
    /// after the download, so an edit the user makes meanwhile counts.
    async fn exchange(&self, d: Device<'_>, access: &Access, is_import: bool) -> AppResult<()> {
        let file = self.gists.read(&access.token, &access.gist).await?;
        if envelope::salt_of(&file)? != access.key.salt {
            return Err(AppError::SyncPassphraseChanged);
        }
        let remote = envelope::open(&file, &access.key)?;
        let (merged, applied) = d.vault(|v| -> AppResult<(Document, bool)> {
            let mut local = v.export()?;
            if is_import {
                restore_deleted(&mut local, &remote);
            }
            let merged = merge(&local, &remote, d.copy_suffix);
            let applied = v.apply(&merged)?;
            Ok((merged, applied))
        })?;
        if applied {
            (self.notify)(Notice::Applied);
        }
        if merged != remote {
            let file = envelope::seal(&merged, &access.key)?;
            self.gists.write(&access.token, &access.gist, &file).await?;
        }
        Ok(())
    }

    /// The Gist from before a passphrase change. Its old versions open with the old passphrase.
    /// A failure is tried again at the next turn.
    async fn delete_old(&self, d: Device<'_>, access: &mut Access) -> AppResult<()> {
        let Some(old) = &access.old_gist else {
            return Ok(());
        };
        match self.gists.delete(&access.token, old).await {
            Ok(()) => {
                access.old_gist = None;
                access.save(d.sync)
            }
            Err(e) => {
                log::warn!("sync: the old Gist is still there: {e}");
                Ok(())
            }
        }
    }

    /// The Gist in use must be in the account's list. That it can be read says nothing: everyone
    /// who knows the address can.
    pub async fn change_token(&self, d: Device<'_>, token: &str) -> AppResult<SyncStatus> {
        let _run = self.run.lock().await;
        let mut access = Access::load(d.sync)?;
        access.token = Zeroizing::new(token.trim().to_owned());
        let list = self.gists.list(&access.token).await?;
        if !list.iter().any(|g| g.id == access.gist) {
            return Err(AppError::SyncGone);
        }
        access.save(d.sync)?;
        *self.last.lock().unwrap() = None;
        match self.status(d)? {
            SyncStatus::Paused { .. } => self.tell(d),
            _ => self.turn(d).await,
        }
    }

    /// Moves to a new Gist, because the old one keeps versions the old passphrase opens. Nothing
    /// changes until the new one is there and opens.
    pub async fn change_passphrase(
        &self,
        d: Device<'_>,
        passphrase: &str,
    ) -> AppResult<SyncStatus> {
        let _run = self.run.lock().await;
        self.exchange_stored(d).await?;
        let before = Access::load(d.sync)?;
        if before.old_gist.is_some() {
            // Only one can be remembered.
            return Err(AppError::SyncOffline("the old Gist is still there".into()));
        }
        let mut access = self.create(d, before.token, passphrase).await?;
        access.old_gist = Some(before.gist);
        let checked = match self.gists.read(&access.token, &access.gist).await {
            Ok(file) => envelope::open(&file, &access.key).map(|_| ()),
            Err(e) => Err(e),
        };
        if let Err(e) = checked.and_then(|()| access.save(d.sync)) {
            let _ = self.gists.delete(&access.token, &access.gist).await;
            return Err(e);
        }
        self.delete_old(d, &mut access).await?;
        self.finish(d, Ok(()))
    }

    pub fn set_enabled(&self, d: Device<'_>, on: bool) -> AppResult<SyncStatus> {
        d.set(ENABLED, if on { "true" } else { "false" })?;
        self.tell(d)
    }

    /// Forgets the token and the key. The Gist and the vault stay.
    pub async fn disconnect(&self, d: Device<'_>) -> AppResult<SyncStatus> {
        let mut opened = self.run.lock().await;
        *opened = None;
        if let Ok(mut access) = Access::load(d.sync) {
            // The last chance: nobody remembers it afterwards.
            let _ = self.delete_old(d, &mut access).await;
        }
        d.sync.delete()?;
        d.db.lock().unwrap().execute("DELETE FROM sync_state", [])?;
        *self.last.lock().unwrap() = None;
        self.tell(d)
    }
}

#[cfg(test)]
#[path = "engine_tests.rs"]
mod tests;
