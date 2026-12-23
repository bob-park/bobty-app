use crate::domain::vault::Vault;
use crate::shared::local_key::KeyStore;
use rusqlite::Connection;
use std::sync::Mutex;

pub struct AppState {
    pub db: Mutex<Connection>,
    pub key_store: Box<dyn KeyStore>,
}

impl AppState {
    /// Runs `f` with the vault while holding the DB lock.
    // ponytail: an OS keychain prompt opened inside `f` blocks other DB users until it is answered;
    // read the key before taking the lock if that ever shows up in practice.
    pub fn vault<T>(&self, f: impl FnOnce(&Vault) -> T) -> T {
        f(&Vault {
            conn: &self.db.lock().unwrap(),
            store: &*self.key_store,
        })
    }
}
