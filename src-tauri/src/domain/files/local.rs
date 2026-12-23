//! Folders on this computer. Nothing here deletes: Finder does that, with a Trash.

use super::copy::io_error;
use super::model::{FileEntry, Folder};
use super::names::local_name;
use super::side::Found;
use crate::domain::ssh::EntryKind;
use crate::shared::error::{AppError, AppResult};
use std::fs::{self, Metadata};
use std::path::{Component, Path, PathBuf};

pub fn list(path: &Path) -> AppResult<Folder> {
    #[cfg(windows)]
    if path.as_os_str().is_empty() {
        return Ok(drives());
    }
    let mut entries = vec![];
    for entry in fs::read_dir(path).map_err(io_error)? {
        let entry = entry.map_err(io_error)?;
        // Gone since, or not allowed to look: leave it out rather than fail the whole folder.
        let Ok(m) = entry.metadata() else {
            continue;
        };
        let mut found = Found::from(&m);
        let name = entry.file_name().to_string_lossy().into_owned();
        let mut leads_to_folder = m.is_dir();
        if found.kind == EntryKind::Link
            && let Ok(target) = fs::metadata(entry.path())
        {
            leads_to_folder = target.is_dir();
            found.size = target.len();
        }
        entries.push(FileEntry {
            path: text(&entry.path()),
            is_hidden: is_hidden(&name, &m),
            name,
            kind: found.kind,
            leads_to_folder,
            size: found.size,
            modified: found.modified,
        });
    }
    let parent = path.parent().map(text);
    // Above "C:\\" is the list of drives.
    #[cfg(windows)]
    let parent = parent.or_else(|| Some(String::new()));
    Ok(Folder {
        path: text(path),
        shown: text(path),
        parent,
        entries,
    })
}

/// The folder a typed path leads to, seen from `folder`. `~` is `home`; a file leads to its folder.
pub fn find_folder(home: &Path, folder: &Path, text: &str) -> AppResult<String> {
    let text = text.trim();
    let typed = match text.strip_prefix('~') {
        Some("") => home.to_path_buf(),
        Some(rest) if rest.starts_with(std::path::is_separator) => {
            home.join(rest.trim_start_matches(std::path::is_separator))
        }
        _ => folder.join(text),
    };
    // By name like `cd`, so ".." after a link leads back to where the link is.
    let mut path = PathBuf::new();
    for part in typed.components() {
        match part {
            Component::ParentDir => {
                path.pop();
            }
            Component::Prefix(_) => {
                path.push(part);
                // "C:" alone would mean a hidden "current folder" of that drive.
                path.push(std::path::MAIN_SEPARATOR_STR);
            }
            part => path.push(part),
        }
    }
    if !path.is_absolute() {
        return Err(AppError::NotFound);
    }
    if !fs::metadata(&path).map_err(io_error)?.is_dir() {
        path.pop();
    }
    Ok(super::local::text(&path))
}

#[cfg(windows)]
fn drives() -> Folder {
    let drives = (b'A'..=b'Z').map(|letter| format!("{}:\\", letter as char));
    let entries = drives
        .filter(|drive| Path::new(drive).exists())
        .map(|drive| FileEntry {
            path: drive.clone(),
            name: drive,
            kind: EntryKind::Folder,
            leads_to_folder: true,
            is_hidden: false,
            size: 0,
            modified: None,
        });
    Folder {
        path: String::new(),
        shown: String::new(),
        parent: None,
        entries: entries.collect(),
    }
}

fn text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn is_hidden(name: &str, _found: &Metadata) -> bool {
    #[cfg(windows)]
    if std::os::windows::fs::MetadataExt::file_attributes(_found) & 0x2 != 0 {
        return true;
    }
    name.starts_with('.')
}

pub fn create_folder(folder: &Path, name: &str) -> AppResult<()> {
    let name = local_name(name.as_bytes(), cfg!(windows))?;
    fs::create_dir(folder.join(name)).map_err(io_error)
}

/// In the same folder. Never replaces.
pub fn rename(path: &Path, name: &str) -> AppResult<()> {
    let name = local_name(name.as_bytes(), cfg!(windows))?;
    let to = path.with_file_name(name);
    if fs::symlink_metadata(&to).is_ok_and(|there| !is_same(path, &to, &there)) {
        return Err(AppError::AlreadyExists);
    }
    fs::rename(path, to).map_err(io_error)
}

/// Where case doesn't matter, "a" is also found as "A".
#[cfg(unix)]
fn is_same(path: &Path, _: &Path, there: &Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    fs::symlink_metadata(path).is_ok_and(|m| (m.dev(), m.ino()) == (there.dev(), there.ino()))
}

#[cfg(windows)]
fn is_same(path: &Path, to: &Path, _: &Metadata) -> bool {
    text(path).to_lowercase() == text(to).to_lowercase()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::domain::ssh::EntryKind;
    use std::fs;
    use std::os::unix::fs::{PermissionsExt, symlink};

    #[test]
    fn lists_a_folder_with_hidden_files_and_links() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.txt"), "hello").unwrap();
        fs::write(dir.path().join(".env"), "").unwrap();
        fs::create_dir(dir.path().join("folder")).unwrap();
        symlink(dir.path().join("folder"), dir.path().join("link")).unwrap();
        symlink("nowhere", dir.path().join("lost")).unwrap();
        let mut folder = list(dir.path()).unwrap();
        assert_eq!(folder.path, dir.path().to_str().unwrap());
        assert_eq!(
            folder.parent.as_deref(),
            dir.path().parent().unwrap().to_str()
        );
        folder.entries.sort_by(|a, b| a.name.cmp(&b.name));
        let short: Vec<_> = folder
            .entries
            .iter()
            .map(|e| {
                (
                    e.name.as_str(),
                    e.kind,
                    e.leads_to_folder,
                    e.is_hidden,
                    e.size,
                )
            })
            .collect();
        assert_eq!(short[0], (".env", EntryKind::File, false, true, 0));
        assert_eq!(short[1], ("a.txt", EntryKind::File, false, false, 5));
        assert_eq!(short[2].1, EntryKind::Folder);
        assert_eq!((short[3].1, short[3].2), (EntryKind::Link, true));
        assert_eq!((short[4].1, short[4].2), (EntryKind::Link, false));
        assert!(folder.entries[1].modified.unwrap() > 1_700_000_000_000);
        assert_eq!(list(Path::new("/")).unwrap().parent, None);
    }

    #[test]
    fn finds_the_folder_someone_typed() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let here = home.join("a");
        fs::create_dir_all(here.join("b c")).unwrap();
        fs::write(here.join("file"), "").unwrap();
        let found = |text: &str| find_folder(&home, &here, text).map_err(|e| e.code());
        let is = |text: &str, expected: &Path| {
            assert_eq!(
                found(text).as_deref(),
                Ok(expected.to_str().unwrap()),
                "{text}"
            );
        };
        is(" ~ ", &home);
        is("~/a/", &here);
        is("b c", &here.join("b c"));
        is("./b c/../..", &home);
        is(here.to_str().unwrap(), &here);
        is(
            "../../../../../../../../../../../../../../..",
            Path::new("/"),
        );
        // A file: the folder it is in.
        is("file", &here);
        assert_eq!(found("no"), Err("NOT_FOUND"));
        assert_eq!(found("~a"), Err("NOT_FOUND"));
        // The list of drives has no folder to start from.
        let nowhere = find_folder(&home, Path::new(""), "a");
        assert_eq!(nowhere.unwrap_err().code(), "NOT_FOUND");
    }

    #[test]
    fn says_why_a_folder_cant_be_read() {
        let dir = tempfile::tempdir().unwrap();
        let closed = dir.path().join("closed");
        fs::create_dir(&closed).unwrap();
        fs::set_permissions(&closed, fs::Permissions::from_mode(0o000)).unwrap();
        let code = |r: AppResult<Folder>| r.err().unwrap().code();
        assert_eq!(code(list(&closed)), "PERMISSION_DENIED");
        fs::set_permissions(&closed, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(code(list(&dir.path().join("no"))), "NOT_FOUND");
    }

    #[test]
    fn rename_never_moves_or_replaces() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a");
        fs::write(&a, "a").unwrap();
        fs::write(dir.path().join("b"), "b").unwrap();
        let code = |name| rename(&a, name).err().map(|e| e.code());
        for name in ["", "..", "../x", "sub/x", "/tmp/x"] {
            assert_eq!(code(name), Some("BAD_NAME"), "{name}");
        }
        assert_eq!(code("b"), Some("ALREADY_EXISTS"));
        // Only the case changes: the same file on macOS and Windows.
        assert_eq!(code("A"), None);
        let names = || {
            let names = fs::read_dir(dir.path()).unwrap();
            let mut names: Vec<_> = names.map(|e| e.unwrap().file_name()).collect();
            names.sort();
            names
        };
        assert_eq!(names(), ["A", "b"]);
        assert_eq!(
            create_folder(dir.path(), "b").unwrap_err().code(),
            "ALREADY_EXISTS"
        );
        assert_eq!(
            create_folder(dir.path(), "../c").unwrap_err().code(),
            "BAD_NAME"
        );
        create_folder(dir.path(), "c").unwrap();
        assert_eq!(names(), ["A", "b", "c"]);
    }
}
