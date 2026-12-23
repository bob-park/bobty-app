//! File names that cross between systems.

use crate::shared::error::{AppError, AppResult};

/// A name from a server as one plain file name here. Never a path: `folder.join(name)` stays
/// inside `folder`.
pub fn local_name(raw: &[u8], windows: bool) -> AppResult<String> {
    let name = String::from_utf8_lossy(raw).into_owned();
    let is_plain = !matches!(name.as_str(), "" | "." | "..") && !name.contains(['/', '\0']);
    if is_plain && !(windows && is_refused_by_windows(&name)) {
        Ok(name)
    } else {
        Err(AppError::BadName)
    }
}

/// A name typed for a file on a server.
pub fn check_remote(name: &str) -> AppResult<()> {
    match name {
        "" | "." | ".." => Err(AppError::BadName),
        _ if name.contains(['/', '\0']) => Err(AppError::BadName),
        _ => Ok(()),
    }
}

fn is_refused_by_windows(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let stem = stem.to_ascii_uppercase();
    let is_port = |prefix| {
        let number = stem.strip_prefix(prefix);
        number
            .is_some_and(|n| matches!(n.as_bytes(), [b'1'..=b'9']) || matches!(n, "¹" | "²" | "³"))
    };
    name.contains(|c: char| c.is_control() || r#"\:*?"<>|"#.contains(c))
        || name.ends_with(['.', ' '])
        || matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || is_port("COM")
        || is_port("LPT")
}

/// macOS may hand out Korean names in pieces (NFD). Servers and Windows show those broken.
pub fn remote_name(name: &str) -> String {
    icu_normalizer::ComposingNormalizerBorrowed::new_nfc()
        .normalize(name)
        .into_owned()
}

/// The first free "name (1).ext".
pub fn numbered(name: &str, taken: impl Fn(&str) -> bool) -> String {
    let dot = match name.rfind(".tar.") {
        Some(i) if i > 0 => i,
        _ => name.rfind('.').filter(|i| *i > 0).unwrap_or(name.len()),
    };
    let (stem, extension) = name.split_at(dot);
    (1..)
        .map(|n| format!("{stem} ({n}){extension}"))
        .find(|name| !taken(name))
        .expect("numbers don't run out")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn local_name_is_one_plain_name() {
        let ok = |raw: &[u8], windows| {
            let name = local_name(raw, windows);
            if let Ok(name) = &name {
                let folder = Path::new("/chosen");
                assert_eq!(folder.join(name).parent(), Some(folder), "{name:?}");
            }
            name.map_err(|e| e.code())
        };
        let bad = Err("BAD_NAME");
        for raw in ["", ".", "..", "a/b", "/etc/passwd", "../../.zshrc", "a\0b"] {
            for windows in [false, true] {
                assert_eq!(ok(raw.as_bytes(), windows), bad, "{raw:?}");
            }
        }
        for raw in [
            "a\\b", "C:x", "CON", "con", "nul.txt", "COM1.log", "a.", "a ", "a?b", "a\nb",
        ] {
            assert_eq!(ok(raw.as_bytes(), true), bad, "{raw:?}");
            assert_eq!(ok(raw.as_bytes(), false), Ok(raw.into()));
        }
        for raw in ["한글.txt", "..a", "console", "com10", "a b"] {
            for windows in [false, true] {
                assert_eq!(ok(raw.as_bytes(), windows), Ok(raw.into()));
            }
        }
        assert_eq!(ok(&[b'a', 0xc7], false), Ok("a\u{fffd}".into()));
    }

    #[test]
    fn remote_name_is_composed() {
        assert_eq!(remote_name("\u{1112}\u{1161}\u{11ab}.txt"), "한.txt");
        assert_eq!(remote_name("a.txt"), "a.txt");
    }

    #[test]
    fn numbers_go_before_the_extension() {
        let free = |name: &str| numbered(name, |_| false);
        assert_eq!(free("a.txt"), "a (1).txt");
        assert_eq!(free("archive.tar.gz"), "archive (1).tar.gz");
        assert_eq!(free(".env"), ".env (1)");
        assert_eq!(free("folder"), "folder (1)");
        assert_eq!(numbered("a.txt", |n| n == "a (1).txt"), "a (2).txt");
    }
}
