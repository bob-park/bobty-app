use super::{Group, Vault, required};
use crate::shared::error::AppResult;
use rusqlite::params;

const TABLE: &str = "vault_groups";

impl Vault<'_> {
    pub fn groups(&self) -> AppResult<Vec<Group>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name FROM vault_groups WHERE deleted_at IS NULL ORDER BY created_at",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Group {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn save_group(&self, id: Option<&str>, name: &str) -> AppResult<Group> {
        let name = required("folder name", name)?;
        let (id, created, updated) = self.stamp(TABLE, id)?;
        self.conn.execute(
            "INSERT INTO vault_groups (id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (id) DO UPDATE SET name = ?2, updated_at = ?4",
            params![id, name, created, updated],
        )?;
        Ok(Group { id, name })
    }

    /// Hosts in the folder stay and move to the first screen.
    pub fn delete_group(&self, id: &str) -> AppResult<()> {
        let (id, _, updated) = self.stamp(TABLE, Some(id))?;
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            // As `later_than`.
            "UPDATE vault_hosts SET group_id = NULL, updated_at = CASE WHEN ?2 > updated_at THEN ?2
                 ELSE updated_at + 1 + abs(random() % 1000000) END WHERE group_id = ?1",
            params![id, updated],
        )?;
        tx.execute(
            "UPDATE vault_groups SET name = '', updated_at = ?2, deleted_at = ?2 WHERE id = ?1",
            params![id, updated],
        )?;
        tx.commit()?;
        Ok(())
    }
}
