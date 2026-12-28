//! Opens the SQLite database and applies migrations tracked by `PRAGMA user_version`.

use crate::shared::error::{AppError, AppResult};
use rusqlite::Connection;
use std::path::Path;

/// One entry per schema version, applied in order. Never edit a shipped entry; append a new file.
const MIGRATIONS: &[&str] = &[
    include_str!("migrations/0001_init.sql"),
    include_str!("migrations/0002_vault.sql"),
    include_str!("migrations/0003_host_os.sql"),
    include_str!("migrations/0004_sync.sql"),
    include_str!("migrations/0005_folder_tree.sql"),
    include_str!("migrations/0006_transfer_history.sql"),
];

pub fn open(path: &Path) -> AppResult<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut conn = Connection::open(path)?;
    migrate(&mut conn)?;
    Ok(conn)
}

#[cfg(test)]
pub fn open_in_memory() -> AppResult<Connection> {
    let mut conn = Connection::open_in_memory()?;
    migrate(&mut conn)?;
    Ok(conn)
}

fn migrate(conn: &mut Connection) -> AppResult<()> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let supported = MIGRATIONS.len() as i64;
    if current > supported {
        // Running against a schema we don't know could corrupt user data: stop instead.
        return Err(AppError::SchemaTooNew {
            found: current,
            supported,
        });
    }
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (i + 1) as i64)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::settings::repository;

    #[test]
    fn refuses_a_database_from_a_newer_app() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        open(&path)
            .unwrap()
            .pragma_update(None, "user_version", 99)
            .unwrap();
        let err = open(&path).unwrap_err();
        assert!(
            matches!(err, AppError::SchemaTooNew { found: 99, .. }),
            "{err:?}"
        );
        assert_eq!(err.code(), "SCHEMA_TOO_NEW");
    }

    #[test]
    fn open_creates_missing_parent_dirs() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a/b/app.db");
        open(&path).unwrap();
        assert!(path.exists());
    }

    #[test]
    fn reopen_keeps_user_values() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        repository::set(&open(&path).unwrap(), "greeting", "Hi").unwrap();

        let conn = open(&path).unwrap();
        assert_eq!(
            repository::get(&conn, "greeting").unwrap().as_deref(),
            Some("Hi")
        );
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, MIGRATIONS.len() as i64);
    }

    #[test]
    fn migration_0002_keeps_existing_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(MIGRATIONS[0]).unwrap();
            conn.pragma_update(None, "user_version", 1).unwrap();
            repository::set(&conn, "theme", "dark").unwrap();
        }
        let conn = open(&path).unwrap();
        assert_eq!(
            repository::get(&conn, "theme").unwrap().as_deref(),
            Some("dark")
        );
        let hosts: i64 = conn
            .query_row("SELECT count(*) FROM vault_hosts", [], |r| r.get(0))
            .unwrap();
        assert_eq!(hosts, 0);
    }

    #[test]
    fn migration_0005_keeps_folders_at_the_top() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        {
            let conn = Connection::open(&path).unwrap();
            for sql in &MIGRATIONS[..4] {
                conn.execute_batch(sql).unwrap();
            }
            conn.pragma_update(None, "user_version", 4).unwrap();
            conn.execute_batch(
                "INSERT INTO vault_groups (id, name, created_at, updated_at) VALUES ('g', 'prod', 1, 1);
                 INSERT INTO vault_hosts (id, name, address, port, username, auth_kind, group_id,
                     created_at, updated_at) VALUES ('h', 'web', 'a', 22, 'u', 'password', 'g', 1, 1);
                 INSERT INTO vault_keys (id, name, algorithm, public_key, created_at, updated_at)
                     VALUES ('k', 'deploy', 'ssh-ed25519', 'p', 1, 1);",
            )
            .unwrap();
        }
        let conn = open(&path).unwrap();
        let group: (String, String, Option<String>, i64) = conn
            .query_row(
                "SELECT id, name, parent_id, updated_at FROM vault_groups",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(group, ("g".into(), "prod".into(), None, 1));
        let host: (String, String) = conn
            .query_row("SELECT id, group_id FROM vault_hosts", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(host, ("h".into(), "g".into()));
        let key: String = conn
            .query_row("SELECT id FROM vault_keys", [], |r| r.get(0))
            .unwrap();
        assert_eq!(key, "k");
    }

    #[test]
    fn migration_0006_adds_an_empty_history() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("app.db");
        {
            let conn = Connection::open(&path).unwrap();
            for sql in &MIGRATIONS[..5] {
                conn.execute_batch(sql).unwrap();
            }
            conn.pragma_update(None, "user_version", 5).unwrap();
            repository::set(&conn, "theme", "dark").unwrap();
        }
        let conn = open(&path).unwrap();
        assert_eq!(
            repository::get(&conn, "theme").unwrap().as_deref(),
            Some("dark")
        );
        let records: i64 = conn
            .query_row("SELECT count(*) FROM transfer_history", [], |r| r.get(0))
            .unwrap();
        assert_eq!(records, 0);
    }
}
