use crate::domain::vault::Vault;
use crate::shared::local_key::KeyStore;
use rusqlite::Connection;
use std::sync::Mutex;
use tokio::sync::Notify;

pub struct AppState {
    pub db: Mutex<Connection>,
    pub key_store: Box<dyn KeyStore>,
    /// The GitHub token and the key of the sync file.
    pub sync_store: Box<dyn KeyStore>,
    /// Rings when the vault changed, so sync can send it.
    pub changed: Notify,
}

impl AppState {
    /// Runs `f` with the vault while holding the DB lock.
    // ponytail: an OS keychain prompt opened inside `f` blocks other DB users until it is answered;
    // read the key before taking the lock if that ever shows up in practice.
    pub fn vault<T>(&self, f: impl FnOnce(&Vault) -> T) -> T {
        let conn = self.db.lock().unwrap();
        let before = conn.total_changes();
        let result = f(&Vault {
            conn: &conn,
            store: &*self.key_store,
        });
        if conn.total_changes() != before {
            self.changed.notify_one();
        }
        result
    }
}
