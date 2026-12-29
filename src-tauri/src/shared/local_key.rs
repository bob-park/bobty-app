//! The random key that encrypts secrets on this device, and the keychain it lives in.

use crate::shared::crypto::SecretKey;
use crate::shared::error::{AppError, AppResult};
use std::sync::Mutex;
use zeroize::Zeroizing;

/// Debug builds use their own entry, so development never touches the real key.
const SERVICE: &str = if cfg!(debug_assertions) {
    "com.bobpark.bobty.dev"
} else {
    "com.bobpark.bobty"
};
pub const LOCAL_KEY: &str = "local-key";
/// The GitHub token and the key of the sync file.
pub const SYNC: &str = "sync";

pub trait KeyStore: Send + Sync {
    fn get(&self) -> AppResult<Option<Vec<u8>>>;
    fn set(&self, key: &[u8]) -> AppResult<()>;
    fn delete(&self) -> AppResult<()>;
}

/// One entry in the macOS Keychain / Windows Credential Manager, by account name.
pub struct OsKeyStore(pub &'static str);

impl OsKeyStore {
    fn entry(&self) -> AppResult<keyring::Entry> {
        #[cfg(debug_assertions)]
        if let Ok(suffix) = std::env::var("BOBTY_KEYCHAIN_SUFFIX") {
            // Two development apps side by side, each with its own keys.
            return keyring::Entry::new(&format!("{SERVICE}.{suffix}"), self.0).map_err(keychain);
        }
        keyring::Entry::new(SERVICE, self.0).map_err(keychain)
    }
}

impl KeyStore for OsKeyStore {
    fn get(&self) -> AppResult<Option<Vec<u8>>> {
        match self.entry()?.get_secret() {
            Ok(key) => Ok(Some(key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(keychain(e)),
        }
    }

    fn set(&self, key: &[u8]) -> AppResult<()> {
        self.entry()?.set_secret(key).map_err(keychain)
    }

    fn delete(&self) -> AppResult<()> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(keychain(e)),
        }
    }
}

/// Asks the keychain once and not per secret, for work on many of them.
pub struct ReadOnce<'a> {
    store: &'a dyn KeyStore,
    key: Mutex<Option<Zeroizing<Vec<u8>>>>,
}

impl<'a> ReadOnce<'a> {
    pub fn new(store: &'a dyn KeyStore) -> Self {
        Self {
            store,
            key: Mutex::new(None),
        }
    }
}

impl KeyStore for ReadOnce<'_> {
    fn get(&self) -> AppResult<Option<Vec<u8>>> {
        let mut key = self.key.lock().unwrap();
        if key.is_none() {
            *key = self.store.get()?.map(Zeroizing::new);
        }
        Ok(key.as_ref().map(|k| k.to_vec()))
    }

    fn set(&self, key: &[u8]) -> AppResult<()> {
        *self.key.lock().unwrap() = None;
        self.store.set(key)
    }

    fn delete(&self) -> AppResult<()> {
        *self.key.lock().unwrap() = None;
        self.store.delete()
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
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[derive(Default)]
    pub struct MemoryKeyStore {
        pub key: Mutex<Option<Vec<u8>>>,
        pub fail: bool,
        pub gets: AtomicUsize,
    }

    impl KeyStore for MemoryKeyStore {
        fn get(&self) -> AppResult<Option<Vec<u8>>> {
            self.gets.fetch_add(1, Ordering::Relaxed);
            if self.fail {
                return Err(AppError::Keychain("locked".into()));
            }
            Ok(self.key.lock().unwrap().clone())
        }
        fn set(&self, key: &[u8]) -> AppResult<()> {
            *self.key.lock().unwrap() = Some(key.to_vec());
            Ok(())
        }
        fn delete(&self) -> AppResult<()> {
            *self.key.lock().unwrap() = None;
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
