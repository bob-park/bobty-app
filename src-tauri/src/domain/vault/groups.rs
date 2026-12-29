use super::{Group, HostInput, SecretInput, Vault, required};
use crate::shared::error::{AppError, AppResult};
use crate::shared::local_key::ReadOnce;
use rusqlite::params;
use std::collections::{HashMap, HashSet};

const TABLE: &str = "vault_groups";

/// What two devices did may not fit together: a parent that is gone counts as none, and a cycle
/// opens at its smallest id, so every device shows the same tree.
fn tidy(mut groups: Vec<Group>) -> Vec<Group> {
    let mut parents: HashMap<String, Option<String>> = groups
        .iter()
        .map(|g| (g.id.clone(), g.parent_id.clone()))
        .collect();
    let ids: HashSet<String> = parents.keys().cloned().collect();
    for parent in parents.values_mut() {
        if parent.as_ref().is_some_and(|p| !ids.contains(p)) {
            *parent = None;
        }
    }
    let mut sorted: Vec<String> = ids.into_iter().collect();
    sorted.sort();
    for id in sorted {
        // The first of a cycle to be looked at is its smallest id; opening it ends the cycle.
        let mut at = parents[&id].clone();
        for _ in 0..parents.len() {
            match at {
                Some(p) if p == id => {
                    parents.insert(id.clone(), None);
                    break;
                }
                Some(p) => at = parents[&p].clone(),
                None => break,
            }
        }
    }
    for group in &mut groups {
        group.parent_id = parents[&group.id].clone();
    }
    groups
}

impl Vault<'_> {
    /// Always a proper tree: every `parent_id` names a folder in the list, and there is no cycle.
    pub fn groups(&self) -> AppResult<Vec<Group>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, parent_id FROM vault_groups WHERE deleted_at IS NULL
             ORDER BY created_at",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Group {
                id: r.get(0)?,
                name: r.get(1)?,
                parent_id: r.get(2)?,
            })
        })?;
        Ok(tidy(rows.collect::<Result<_, _>>()?))
    }

    /// Without a `parent_id` the folder is at the top.
    pub fn save_group(
        &self,
        id: Option<&str>,
        name: &str,
        parent_id: Option<&str>,
    ) -> AppResult<Group> {
        let name = required("folder name", name)?;
        self.check_parent(id, parent_id)?;
        let (id, created, updated) = self.stamp(TABLE, id)?;
        self.conn.execute(
            "INSERT INTO vault_groups (id, name, parent_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (id) DO UPDATE SET name = ?2, parent_id = ?3, updated_at = ?5",
            params![id, name, parent_id, created, updated],
        )?;
        Ok(Group {
            id,
            name,
            parent_id: parent_id.map(str::to_owned),
        })
    }

    /// The parent must exist and be neither the folder itself nor inside it.
    fn check_parent(&self, id: Option<&str>, parent_id: Option<&str>) -> AppResult<()> {
        let groups = self.groups()?;
        let mut at = parent_id;
        while let Some(current) = at {
            if Some(current) == id {
                return Err(AppError::InvalidInput("folder is inside itself".into()));
            }
            let group = groups.iter().find(|g| g.id == current);
            at = group
                .ok_or_else(|| AppError::InvalidInput(format!("no such folder: {current}")))?
                .parent_id
                .as_deref();
        }
        Ok(())
    }

    /// Copies the folder next to itself, with everything in it: all or nothing.
    pub fn duplicate_group(&self, id: &str, name: &str) -> AppResult<Group> {
        let tx = self.conn.unchecked_transaction()?;
        // Read before writing, so the copies aren't copied.
        let (groups, hosts) = (self.groups()?, self.hosts()?);
        let source = groups
            .iter()
            .find(|g| g.id == id)
            .ok_or_else(|| AppError::InvalidInput(format!("no such folder: {id}")))?;
        let copy = self.save_group(None, name, source.parent_id.as_deref())?;
        let store = ReadOnce::new(self.store);
        let vault = Vault {
            conn: self.conn,
            store: &store,
        };
        let mut open = vec![(source.id.as_str(), copy.id.clone())];
        while let Some((from, to)) = open.pop() {
            for child in groups
                .iter()
                .filter(|g| g.parent_id.as_deref() == Some(from))
            {
                let inner = self.save_group(None, &child.name, Some(&to))?;
                open.push((&child.id, inner.id));
            }
            for host in hosts.iter().filter(|h| h.group_id.as_deref() == Some(from)) {
                vault.save_host(HostInput {
                    id: None,
                    based_on: None,
                    name: host.name.clone(),
                    address: host.address.clone(),
                    port: host.port,
                    username: host.username.clone(),
                    auth_kind: host.auth_kind,
                    password: match host.has_password {
                        true => SecretInput::Copy(host.id.clone()),
                        false => SecretInput::Keep,
                    },
                    key_id: host.key_id.clone(),
                    group_id: Some(to.clone()),
                    tags: host.tags.clone(),
                })?;
            }
        }
        tx.commit()?;
        Ok(copy)
    }

    /// The folders and hosts in it move one level up.
    pub fn delete_group(&self, id: &str) -> AppResult<()> {
        let tx = self.conn.unchecked_transaction()?;
        let (id, _, updated) = self.stamp(TABLE, Some(id))?;
        let groups = self.groups()?;
        let parent = groups
            .iter()
            .find(|g| g.id == id)
            .and_then(|g| g.parent_id.as_deref());
        for child in groups.iter().filter(|g| g.parent_id.as_ref() == Some(&id)) {
            let (child, _, updated) = self.stamp(TABLE, Some(&child.id))?;
            tx.execute(
                "UPDATE vault_groups SET parent_id = ?2, updated_at = ?3 WHERE id = ?1",
                params![child, parent, updated],
            )?;
        }
        tx.execute(
            // As `later_than`.
            "UPDATE vault_hosts SET group_id = ?3, updated_at = CASE WHEN ?2 > updated_at THEN ?2
                 ELSE updated_at + 1 + abs(random() % 1000000) END WHERE group_id = ?1",
            params![id, updated, parent],
        )?;
        tx.execute(
            "UPDATE vault_groups SET name = '', parent_id = NULL, updated_at = ?2, deleted_at = ?2
             WHERE id = ?1",
            params![id, updated],
        )?;
        tx.commit()?;
        Ok(())
    }
}
