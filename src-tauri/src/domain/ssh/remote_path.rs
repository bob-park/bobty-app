//! Paths on a server. They are bytes: a server needn't use UTF-8.

use crate::shared::error::{AppError, AppResult};
use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};

/// No path contains NUL, so this can't be mistaken for a real one.
const HEX: &str = "\0hex:";

/// In JSON a plain string, or `"\0hex:<hex>"` when it isn't UTF-8. The page passes it back as is.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct RemotePath(Vec<u8>);

impl RemotePath {
    pub fn new(bytes: impl Into<Vec<u8>>) -> Self {
        Self(bytes.into())
    }

    pub fn parse(text: &str) -> AppResult<Self> {
        let Some(hex) = text.strip_prefix(HEX) else {
            return if text.contains('\0') || text.is_empty() {
                Err(AppError::InvalidInput("path".into()))
            } else {
                Ok(Self::new(text))
            };
        };
        let digits: Option<Vec<u8>> = hex
            .chars()
            .map(|c| c.to_digit(16).map(|d| d as u8))
            .collect();
        match digits {
            Some(d) if !d.is_empty() && d.len() % 2 == 0 => {
                Ok(Self(d.chunks(2).map(|c| c[0] << 4 | c[1]).collect()))
            }
            _ => Err(AppError::InvalidInput("path".into())),
        }
    }

    /// What `parse` reads.
    pub fn text(&self) -> String {
        match std::str::from_utf8(&self.0) {
            Ok(text) => text.into(),
            Err(_) => {
                let hex: String = self.0.iter().map(|b| format!("{b:02x}")).collect();
                format!("{HEX}{hex}")
            }
        }
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }

    pub fn join(&self, name: &[u8]) -> Self {
        let mut path = self.0.clone();
        if !path.ends_with(b"/") {
            path.push(b'/');
        }
        path.extend_from_slice(name);
        Self(path)
    }

    /// Where a typed path leads from here. By name like `cd`, without looking at links.
    pub fn go(&self, to: &[u8]) -> Self {
        let start: &[u8] = if to.starts_with(b"/") { b"" } else { &self.0 };
        let mut parts: Vec<&[u8]> = vec![];
        for part in start.split(|b| *b == b'/').chain(to.split(|b| *b == b'/')) {
            match part {
                b"" | b"." => {}
                b".." => {
                    parts.pop();
                }
                part => parts.push(part),
            }
        }
        let root = Self::new("/");
        parts.into_iter().fold(root, |path, part| path.join(part))
    }

    /// `None` for the root.
    pub fn parent(&self) -> Option<Self> {
        let path = self.trimmed();
        match path.iter().rposition(|b| *b == b'/')? {
            0 if path.len() == 1 => None,
            0 => Some(Self::new("/")),
            i => Some(Self::new(&path[..i])),
        }
    }

    pub fn name(&self) -> &[u8] {
        let path = self.trimmed();
        &path[path.iter().rposition(|b| *b == b'/').map_or(0, |i| i + 1)..]
    }

    /// For people. Bytes that aren't UTF-8 become `�`.
    pub fn display(&self) -> String {
        String::from_utf8_lossy(&self.0).into_owned()
    }

    fn trimmed(&self) -> &[u8] {
        let mut path = &self.0[..];
        while path.len() > 1 && path.ends_with(b"/") {
            path = &path[..path.len() - 1];
        }
        path
    }
}

impl Serialize for RemotePath {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.text())
    }
}

impl<'de> Deserialize<'de> for RemotePath {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Self::parse(&String::deserialize(d)?).map_err(D::Error::custom)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_json_round_trips() {
        let path = RemotePath::new("/a/한글");
        assert_eq!(serde_json::to_string(&path).unwrap(), "\"/a/한글\"");
        for path in [path, RemotePath::new([0x2f, 0xc7, 0xd1])] {
            let json = serde_json::to_string(&path).unwrap();
            assert_eq!(serde_json::from_str::<RemotePath>(&json).unwrap(), path);
            assert!(path.display().starts_with('/'));
        }
        for bad in ["\0hex:zz", "\0hex:a", "\0hex:", "a\0b", ""] {
            assert!(matches!(
                RemotePath::parse(bad),
                Err(AppError::InvalidInput(_))
            ));
        }
    }

    #[test]
    fn goes_where_a_typed_path_leads() {
        let go = |from: &str, to: &str| RemotePath::new(from).go(to.as_bytes()).display();
        assert_eq!(go("/a", "b/c"), "/a/b/c");
        assert_eq!(go("/a", "/x//y/"), "/x/y");
        assert_eq!(go("/a/b", "../.././c"), "/c");
        assert_eq!(go("/a", "../../.."), "/");
        assert_eq!(go("/a", ""), "/a");
        let raw = RemotePath::new([0x2f, 0xc7]).go(b"b");
        assert_eq!(raw.as_bytes(), [0x2f, 0xc7, b'/', b'b']);
    }

    #[test]
    fn parent_and_name() {
        let parent = |p: &str| RemotePath::new(p).parent().map(|p| p.display());
        assert_eq!(parent("/a/b"), Some("/a".into()));
        assert_eq!(parent("/a/b/"), Some("/a".into()));
        assert_eq!(parent("/a"), Some("/".into()));
        assert_eq!(parent("/"), None);
        assert_eq!(RemotePath::new("/a/b").name(), b"b");
        assert_eq!(RemotePath::new("/").join(b"a").display(), "/a");
        assert_eq!(RemotePath::new("/a").join(b"b").display(), "/a/b");
    }
}
