//! SQL for the `transfer_history` table only: transfers that ended, newest first.

use super::{Direction, Ended, HistoryEntry};
use crate::domain::ssh::RemotePath;
use crate::shared::error::AppResult;
use rusqlite::{Connection, OptionalExtension, Row, params};

const KEEP: i64 = 500;

/// A transfer that was tried again replaces its record.
pub fn add(conn: &Connection, ended: &Ended) -> AppResult<()> {
    let t = &ended.transfer;
    conn.execute(
        "INSERT OR REPLACE INTO transfer_history (id, host_id, host_name, direction, name, is_folder,
             source, folder, status, done_bytes, total_bytes, failed_files, skipped_files,
             skipped_links, code, local_path, started_at, ended_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
        params![
            // The ids of the queue start over with the app.
            format!("{}-{}", ended.started_at, t.id),
            t.host_id,
            t.host_name,
            t.direction.as_str(),
            t.name,
            t.is_folder,
            ended.source,
            t.folder,
            t.status.as_str(),
            t.done_bytes as i64,
            t.total_bytes as i64,
            t.failed_files,
            t.skipped_files,
            t.skipped_links,
            t.failures.first().map(|f| f.code),
            t.local_path,
            ended.started_at,
            ended.ended_at,
        ],
    )?;
    conn.execute(
        "DELETE FROM transfer_history WHERE id NOT IN (
             SELECT id FROM transfer_history ORDER BY ended_at DESC, started_at DESC LIMIT ?1)",
        [KEEP],
    )?;
    Ok(())
}

pub fn list(conn: &Connection) -> AppResult<Vec<HistoryEntry>> {
    let mut query =
        conn.prepare("SELECT * FROM transfer_history ORDER BY ended_at DESC, started_at DESC")?;
    let entries = query.query_map([], entry)?;
    Ok(entries.collect::<Result<_, _>>()?)
}

fn entry(r: &Row) -> rusqlite::Result<HistoryEntry> {
    let direction: String = r.get("direction")?;
    let folder: String = r.get("folder")?;
    let remote = (direction == Direction::Upload.as_str())
        .then(|| RemotePath::parse(&folder).ok())
        .flatten();
    Ok(HistoryEntry {
        id: r.get("id")?,
        host_id: r.get("host_id")?,
        host_name: r.get("host_name")?,
        direction,
        name: r.get("name")?,
        is_folder: r.get("is_folder")?,
        source: r.get("source")?,
        shown_folder: remote.map_or_else(|| folder.clone(), |path| path.display()),
        folder,
        status: r.get("status")?,
        done_bytes: r.get::<_, i64>("done_bytes")? as u64,
        total_bytes: r.get::<_, i64>("total_bytes")? as u64,
        failed_files: r.get("failed_files")?,
        skipped_files: r.get("skipped_files")?,
        skipped_links: r.get("skipped_links")?,
        code: r.get("code")?,
        local_path: r.get("local_path")?,
        ended_at: r.get("ended_at")?,
    })
}

/// Where a download arrived.
pub fn local_path(conn: &Connection, id: &str) -> AppResult<Option<String>> {
    let path = conn
        .query_row(
            "SELECT local_path FROM transfer_history WHERE id = ?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(path.flatten())
}

pub fn clear(conn: &Connection) -> AppResult<()> {
    conn.execute("DELETE FROM transfer_history", [])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{Direction, Ended, Failure, Status, Transfer};
    use super::*;
    use crate::domain::ssh::RemotePath;
    use crate::shared::db::open_in_memory;

    fn ended(started_at: i64, id: u64, status: Status) -> Ended {
        Ended {
            started_at,
            ended_at: started_at + 1,
            source: "/here/a".into(),
            transfer: Transfer {
                id,
                host_id: "h".into(),
                host_name: "web".into(),
                direction: Direction::Upload,
                name: "a".into(),
                is_folder: false,
                folder: "/srv".into(),
                status,
                done_bytes: 1,
                total_bytes: 2,
                bytes_per_second: 0,
                done_files: 0,
                total_files: 1,
                skipped_links: 0,
                skipped_files: 0,
                failed_files: 0,
                failures: vec![],
                question: None,
                local_path: Some("/here/a".into()),
            },
        }
    }

    #[test]
    fn a_retry_updates_its_record() {
        let conn = open_in_memory().unwrap();
        let mut first = ended(1, 1, Status::Failed);
        first.transfer.failures.push(Failure {
            path: "a".into(),
            code: "DISCONNECTED",
        });
        add(&conn, &first).unwrap();
        let before = &list(&conn).unwrap()[0];
        assert_eq!(before.code.as_deref(), Some("DISCONNECTED"));
        assert_eq!(
            (before.status.as_str(), before.direction.as_str()),
            ("failed", "upload")
        );

        add(&conn, &ended(1, 1, Status::Done)).unwrap();
        let after = list(&conn).unwrap();
        assert_eq!(after.len(), 1);
        assert_eq!((after[0].status.as_str(), &after[0].code), ("done", &None));
    }

    #[test]
    fn ids_of_two_launches_dont_collide() {
        let conn = open_in_memory().unwrap();
        add(&conn, &ended(1, 1, Status::Done)).unwrap();
        add(&conn, &ended(2, 1, Status::Done)).unwrap();
        assert_eq!(list(&conn).unwrap().len(), 2);
    }

    #[test]
    fn keeps_the_newest_500() {
        let conn = open_in_memory().unwrap();
        for at in 1..=501 {
            add(&conn, &ended(at, 1, Status::Done)).unwrap();
        }
        let all = list(&conn).unwrap();
        assert_eq!(all.len(), 500);
        assert_eq!((all[0].ended_at, all[499].ended_at), (502, 3));
    }

    #[test]
    fn a_folder_name_that_is_not_utf8_stays_usable() {
        let conn = open_in_memory().unwrap();
        let mut upload = ended(1, 1, Status::Done);
        let folder = RemotePath::new(b"/a\xff".to_vec()).text();
        upload.transfer.folder = folder.clone();
        add(&conn, &upload).unwrap();
        let entry = &list(&conn).unwrap()[0];
        assert_eq!(entry.folder, folder);
        assert_eq!(entry.shown_folder, "/a\u{fffd}");
    }

    #[test]
    fn clear_removes_everything() {
        let conn = open_in_memory().unwrap();
        add(&conn, &ended(1, 1, Status::Done)).unwrap();
        let id = &list(&conn).unwrap()[0].id;
        assert_eq!(local_path(&conn, id).unwrap().as_deref(), Some("/here/a"));
        clear(&conn).unwrap();
        assert!(list(&conn).unwrap().is_empty());
        assert_eq!(local_path(&conn, id).unwrap(), None);
    }
}
