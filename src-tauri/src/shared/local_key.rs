//! The random key that encrypts secrets on this device. It lives in the OS keychain.

use crate::shared::crypto::SecretKey;
use crate::shared::error::{AppError, AppResult};

/// Debug builds use their own entry, so development never touches the real key.
const SERVICE: &str = if cfg!(debug_assertions) {
    "com.bobpark.bobty.dev"
} else {
    "com.bobpark.bobty"
};
const ACCOUNT: &str = "local-key";

pub trait KeyStore: Send + Sync {
    fn get(&self) -> AppResult<Option<Vec<u8>>>;
    fn set(&self, key: &[u8]) -> AppResult<()>;
}

/// macOS Keychain / Windows Credential Manager.
pub struct OsKeyStore;

impl OsKeyStore {
    fn entry() -> AppResult<keyring::Entry> {
        keyring::Entry::new(SERVICE, ACCOUNT).map_err(keychain)
    }
}

impl KeyStore for OsKeyStore {
    fn get(&self) -> AppResult<Option<Vec<u8>>> {
        match Self::entry()?.get_secret() {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(keychain(e)),
        }
    }

    fn set(&self, key: &[u8]) -> AppResult<()> {
        Self::entry()?.set_secret(key).map_err(keychain)
    }
}

fn keychain(e: keyring::Error) -> AppError {
    AppError::Keychain(e.to_string())
}

/// Reads the key, creating it on first use. With secrets already stored, a missing key is an
/// error: a new one would make them unreadable for good.
pub fn load(store: &dyn KeyStore, has_secrets: bool) -> AppResult<SecretKey> {
    match store.get()? {
        Some(key) => SecretKey::from_slice(&key),
        None if has_secrets => Err(AppError::SecretUnreadable),
        None => replace(store),
    }
}

/// Stores a new key. Everything sealed with the old one becomes unreadable.
pub fn replace(store: &dyn KeyStore) -> AppResult<SecretKey> {
    let key = SecretKey::generate()?;
    store.set(key.as_bytes())?;
    Ok(key)
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::shared::crypto::{open, seal};
    use std::sync::Mutex;

    #[derive(Default)]
    pub struct MemoryKeyStore {
        pub key: Mutex<Option<Vec<u8>>>,
        pub fail: bool,
    }

    impl KeyStore for MemoryKeyStore {
        fn get(&self) -> AppResult<Option<Vec<u8>>> {
            if self.fail {
                return Err(AppError::Keychain("locked".into()));
            }
            Ok(self.key.lock().unwrap().clone())
        }
        fn set(&self, key: &[u8]) -> AppResult<()> {
            *self.key.lock().unwrap() = Some(key.to_vec());
            Ok(())
        }
    }

    #[test]
    fn load_creates_a_key_on_first_use() {
        let store = MemoryKeyStore::default();
        let sealed = seal(&load(&store, false).unwrap(), "a", b"x").unwrap();
        assert_eq!(
            &*open(&load(&store, true).unwrap(), "a", &sealed).unwrap(),
            b"x"
        );
    }

    #[test]
    fn load_refuses_to_replace_a_missing_key() {
        let store = MemoryKeyStore::default();
        assert!(matches!(
            load(&store, true),
            Err(AppError::SecretUnreadable)
        ));
        assert!(store.key.lock().unwrap().is_none());
    }

    #[test]
    fn load_reports_a_store_failure() {
        let store = MemoryKeyStore {
            fail: true,
            ..Default::default()
        };
        assert!(matches!(load(&store, false), Err(AppError::Keychain(_))));
        assert!(store.key.lock().unwrap().is_none());
    }

    #[test]
    fn replace_makes_a_different_key() {
        let store = MemoryKeyStore::default();
        load(&store, false).unwrap();
        let old = store.key.lock().unwrap().clone();
        replace(&store).unwrap();
        assert_ne!(old, *store.key.lock().unwrap());
    }
}
