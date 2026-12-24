//! The file a private key is exported to.

use crate::shared::error::AppResult;
use std::io::Write;
use std::path::Path;

/// `key_name` with what no system allows in a file name replaced. Never empty.
pub fn file_name(key_name: &str) -> String {
    let name: String = key_name
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let name = name.trim_matches([' ', '.']);
    // Windows keeps these names for devices, with any extension.
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let upper = stem.to_ascii_uppercase();
    let device = ["CON", "PRN", "AUX", "NUL"].contains(&upper.as_str())
        || (upper.len() == 4
            && (upper.starts_with("COM") || upper.starts_with("LPT"))
            && matches!(upper.as_bytes()[3], b'1'..=b'9'));
    match name {
        "" => "key".into(),
        name if device => format!("_{name}"),
        name => name.into(),
    }
}

/// Writes `pem` trimmed, with one final newline, readable only by the user on Unix.
pub fn write(path: &Path, pem: &str) -> AppResult<()> {
    let pem = pem.trim();
    let mut options = std::fs::OpenOptions::new();
    // Not truncated on open: an existing file is made private before its content goes.
    options.create(true).write(true).truncate(false);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(path)?;
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    file.set_len(0)?;
    file.write_all(pem.as_bytes())?;
    file.write_all(b"\n")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_name_is_safe_on_every_system() {
        assert_eq!(file_name("deploy"), "deploy");
        assert_eq!(file_name("prod/web: eu"), "prod_web_ eu");
        assert_eq!(file_name(" .. "), "key");
        assert_eq!(file_name(""), "key");
        assert_eq!(file_name("CON"), "_CON");
        assert_eq!(file_name("lpt9.pem"), "_lpt9.pem");
        assert_eq!(file_name("COM10"), "COM10");
        assert_eq!(file_name("운영 키"), "운영 키");
    }

    #[cfg(unix)]
    fn mode(path: &Path) -> u32 {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path).unwrap().permissions().mode() & 0o777
    }

    #[cfg(unix)]
    #[test]
    fn write_makes_a_private_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("deploy");
        write(&path, "PEM").unwrap();
        assert_eq!(mode(&path), 0o600);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "PEM\n");
        write(&path, "PEM\n").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "PEM\n");
        // OpenSSH rejects a key file that starts with blank lines.
        write(&path, "\n  \nBEGIN\nEND  \n\n\n").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "BEGIN\nEND\n");
    }

    #[cfg(unix)]
    #[test]
    fn write_over_an_open_file_makes_it_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("deploy");
        std::fs::write(&path, "a much longer old content\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        write(&path, "PEM\n").unwrap();
        assert_eq!(mode(&path), 0o600);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "PEM\n");
    }
}
