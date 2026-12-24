use super::{AuthKind, Credentials, Host, Key, KeySecret, KeyUpdate, Vault, required};
use crate::domain::ssh::key::{self, KeyInfo};
use crate::shared::error::{AppError, AppResult};
use rusqlite::{OptionalExtension, params};
use zeroize::Zeroizing;

const TABLE: &str = "vault_keys";

/// The private key, the passphrase to store and what the key is.
type CheckedKey = (Zeroizing<String>, Option<Zeroizing<String>>, KeyInfo);

pub(super) fn private_aad(id: &str) -> String {
    format!("key:{id}:private")
}

pub(super) fn passphrase_aad(id: &str) -> String {
    format!("key:{id}:passphrase")
}

impl Vault<'_> {
    pub fn keys(&self) -> AppResult<Vec<Key>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, algorithm, public_key, private_key IS NOT NULL,
                 passphrase IS NOT NULL, updated_at
             FROM vault_keys WHERE deleted_at IS NULL ORDER BY created_at",
        )?;
        let rows = stmt.query_map([], |r| {
            let public_key: String = r.get(3)?;
            Ok(Key {
                id: r.get(0)?,
                name: r.get(1)?,
                algorithm: r.get(2)?,
                fingerprint: key::fingerprint(&public_key).unwrap_or_default(),
                public_key,
                has_private_key: r.get(4)?,
                has_passphrase: r.get(5)?,
                updated_at: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn import_key(&self, name: &str, pem: &str, passphrase: Option<&str>) -> AppResult<Key> {
        let info = key::inspect(pem, passphrase)?;
        // Keep the passphrase only when the key needs it.
        let protected = key::inspect(pem, None).is_err();
        self.insert_key(name, pem, passphrase.filter(|_| protected), info)
    }

    pub fn generate_key(&self, name: &str) -> AppResult<Key> {
        let (pem, info) = key::generate_ed25519(name.trim())?;
        self.insert_key(name, &pem, None, info)
    }

    fn insert_key(
        &self,
        name: &str,
        pem: &str,
        passphrase: Option<&str>,
        info: KeyInfo,
    ) -> AppResult<Key> {
        let name = required("key name", name)?;
        // Fill a key that lost its secret, so the servers that use it work again.
        let lost: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM vault_keys WHERE public_key = ?1 AND private_key IS NULL
                     AND deleted_at IS NULL",
                [&info.public_key],
                |r| r.get(0),
            )
            .optional()?;
        let (id, created, updated) = self.stamp(TABLE, lost.as_deref())?;
        let private = self.seal(&private_aad(&id), pem)?;
        let has_passphrase = passphrase.is_some();
        let passphrase = passphrase
            .map(|p| self.seal(&passphrase_aad(&id), p))
            .transpose()?;
        self.conn.execute(
            "INSERT INTO vault_keys (id, name, algorithm, public_key, private_key, passphrase,
                 created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at,
                 private_key = excluded.private_key, passphrase = excluded.passphrase",
            params![
                id,
                name,
                info.algorithm,
                info.public_key,
                private,
                passphrase,
                created,
                updated
            ],
        )?;
        Ok(Key {
            id,
            name,
            algorithm: info.algorithm,
            public_key: info.public_key,
            fingerprint: info.fingerprint,
            has_private_key: true,
            has_passphrase,
            updated_at: updated,
        })
    }

    /// Keeps the id, so the hosts that use the key keep it.
    pub fn update_key(&self, update: &KeyUpdate) -> AppResult<Key> {
        let name = required("key name", update.name)?;
        let checked = self.checked_update(update)?;
        let (id, _, updated) = self.stamp(TABLE, Some(update.id))?;
        match checked {
            None => self.conn.execute(
                "UPDATE vault_keys SET name = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, name, updated],
            )?,
            Some((pem, passphrase, info)) => {
                let private = self.seal(&private_aad(&id), &pem)?;
                let passphrase = passphrase
                    .map(|p| self.seal(&passphrase_aad(&id), &p))
                    .transpose()?;
                self.conn.execute(
                    "UPDATE vault_keys SET name = ?2, algorithm = ?3, public_key = ?4,
                         private_key = ?5, passphrase = ?6, updated_at = ?7 WHERE id = ?1",
                    params![
                        id,
                        name,
                        info.algorithm,
                        info.public_key,
                        private,
                        passphrase,
                        updated
                    ],
                )?
            }
        };
        self.keys()?
            .into_iter()
            .find(|k| k.id == id)
            .ok_or(AppError::ItemChanged)
    }

    /// Whether `update_key` would store another public key. Saves nothing.
    pub fn changes_public_key(&self, update: &KeyUpdate) -> AppResult<bool> {
        let Some((_, _, info)) = self.checked_update(update)? else {
            return Ok(false);
        };
        let current: String = self.conn.query_row(
            "SELECT public_key FROM vault_keys WHERE id = ?1",
            [update.id],
            |r| r.get(0),
        )?;
        Ok(info.public_key != current)
    }

    /// `None` when only the name changes. A passphrase without any private key is ignored.
    fn checked_update(&self, update: &KeyUpdate) -> AppResult<Option<CheckedKey>> {
        self.check_unchanged(TABLE, Some(update.id), update.based_on)?;
        if update.pem.is_none() && update.passphrase.is_none() {
            return Ok(None);
        }
        let pem = match update.pem {
            Some(pem) => Zeroizing::new(pem.to_owned()),
            None => match self.key_secret(update.id, KeySecret::PrivateKey)? {
                Some(pem) => pem,
                None => return Ok(None),
            },
        };
        let passphrase = match update.passphrase {
            Some(p) => Some(Zeroizing::new(p.to_owned())),
            None => self.key_secret(update.id, KeySecret::Passphrase)?,
        };
        let info = key::inspect(&pem, passphrase.as_ref().map(|p| p.as_str()))?;
        // Keep the passphrase only when the key needs it.
        let protected = key::inspect(&pem, None).is_err();
        Ok(Some((pem, passphrase.filter(|_| protected), info)))
    }

    /// `None` when the key has no such secret or is gone.
    pub fn key_secret(&self, id: &str, secret: KeySecret) -> AppResult<Option<Zeroizing<String>>> {
        let (column, aad) = match secret {
            KeySecret::PrivateKey => ("private_key", private_aad(id)),
            KeySecret::Passphrase => ("passphrase", passphrase_aad(id)),
        };
        let sealed = self
            .conn
            .query_row(
                &format!("SELECT {column} FROM vault_keys WHERE id = ?1 AND deleted_at IS NULL"),
                [id],
                |r| r.get(0),
            )
            .optional()?
            .flatten();
        self.unseal(&aad, sealed)
    }

    /// Hosts that use the key keep pointing at it, and ask how to log in.
    pub fn delete_key(&self, id: &str) -> AppResult<()> {
        let (id, _, updated) = self.stamp(TABLE, Some(id))?;
        self.conn.execute(
            "UPDATE vault_keys SET name = '', algorithm = '', public_key = '', private_key = NULL,
                 passphrase = NULL, updated_at = ?2, deleted_at = ?2 WHERE id = ?1",
            params![id, updated],
        )?;
        Ok(())
    }

    pub fn credentials(&self, host_id: &str) -> AppResult<(Host, Credentials)> {
        let host = self.host(host_id)?;
        let credentials = match (host.auth_kind, host.key_id.as_deref()) {
            (AuthKind::Password, _) => self
                .host_password(host_id)?
                .map_or(Credentials::Ask, Credentials::Password),
            (AuthKind::Key, Some(key_id)) => self.key_credentials(key_id)?,
            (AuthKind::Key, None) => Credentials::Ask,
        };
        Ok((host, credentials))
    }

    fn key_credentials(&self, id: &str) -> AppResult<Credentials> {
        let row: Option<(Option<Vec<u8>>, Option<Vec<u8>>)> = self
            .conn
            .query_row(
                "SELECT private_key, passphrase FROM vault_keys WHERE id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((Some(private), passphrase)) = row else {
            return Ok(Credentials::Ask);
        };
        Ok(Credentials::Key {
            pem: self
                .unseal(&private_aad(id), Some(private))?
                .ok_or(AppError::SecretUnreadable)?,
            passphrase: self.unseal(&passphrase_aad(id), passphrase)?,
            password: None,
        })
    }
}
