use super::{Snippet, Vault, required};
use crate::shared::error::AppResult;
use rusqlite::params;

const TABLE: &str = "vault_snippets";

impl Vault<'_> {
    pub fn snippets(&self) -> AppResult<Vec<Snippet>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, command FROM vault_snippets WHERE deleted_at IS NULL ORDER BY created_at",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Snippet {
                id: r.get(0)?,
                name: r.get(1)?,
                command: r.get(2)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// The command is kept exactly as typed; leading spaces can matter to a shell.
    pub fn save_snippet(&self, id: Option<&str>, name: &str, command: &str) -> AppResult<Snippet> {
        let name = required("snippet name", name)?;
        required("command", command)?;
        let (id, created, updated) = self.stamp(TABLE, id)?;
        self.conn.execute(
            "INSERT INTO vault_snippets (id, name, command, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (id) DO UPDATE SET name = ?2, command = ?3, updated_at = ?5",
            params![id, name, command, created, updated],
        )?;
        Ok(Snippet {
            id,
            name,
            command: command.to_owned(),
        })
    }

    pub fn delete_snippet(&self, id: &str) -> AppResult<()> {
        let (id, _, updated) = self.stamp(TABLE, Some(id))?;
        self.conn.execute(
            "UPDATE vault_snippets SET name = '', command = '', updated_at = ?2, deleted_at = ?2
             WHERE id = ?1",
            params![id, updated],
        )?;
        Ok(())
    }
}
