//! Scripts for `Sessions::exec`, and their answers in parts.

use crate::shared::error::{AppError, AppResult};

/// The first part of every script that needs Linux.
pub const UPTIME: (&str, &str) = ("uptime", "cat /proc/uptime");

/// Each `(name, command)` answers after a line `@@name`. `@@end` proves that nothing is missing.
/// One line, because csh accepts no line break inside quotes.
pub fn script(parts: &[(&str, &str)]) -> String {
    let mut script = String::from("export LC_ALL=C; ");
    for (name, command) in parts {
        script.push_str(&format!("echo; echo @@{name}; {command}; "));
    }
    script + "echo; echo @@end"
}

pub struct Parts(String);

impl Parts {
    /// What came before the first part, e.g. the greeting of a shell profile, is ignored.
    pub fn new(stdout: &[u8]) -> AppResult<Self> {
        let text = String::from_utf8_lossy(stdout).into_owned();
        match text.trim_end().ends_with("\n@@end") {
            true => Ok(Self(text)),
            false => Err(AppError::Remote("incomplete answer".into())),
        }
    }

    /// The script began with `UPTIME`.
    pub fn linux(stdout: &[u8]) -> AppResult<Self> {
        let text = String::from_utf8_lossy(stdout);
        let uptime = text.split_once("\n@@uptime\n").map(|(_, rest)| rest);
        if !uptime.is_some_and(|u| u.starts_with(|c: char| c.is_ascii_digit())) {
            return Err(AppError::NotLinux);
        }
        Self::new(stdout)
    }

    pub fn uptime_ms(&self) -> u64 {
        let seconds = self.get("uptime").split(' ').next();
        let seconds: Option<f64> = seconds.and_then(|s| s.parse().ok());
        (seconds.unwrap_or_default() * 1000.0).round() as u64
    }

    pub fn get(&self, name: &str) -> &str {
        let start = format!("\n@@{name}\n");
        let Some((_, rest)) = self.0.split_once(&start) else {
            return "";
        };
        rest.split_once("\n@@").map_or(rest, |(part, _)| part)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_an_answer_and_ignores_a_greeting() {
        let parts = Parts::new(b"Welcome!\n@@x\n\n@@a\n1\n2\n\n@@b\n\n@@end\n").unwrap();
        assert_eq!(parts.get("a"), "1\n2\n");
        assert_eq!((parts.get("b"), parts.get("c")), ("", ""));
    }

    #[test]
    fn a_cut_off_answer_is_an_error() {
        assert!(Parts::new(b"\n@@a\n1\n2").is_err());
        assert!(Parts::new(b"").is_err());
    }

    #[test]
    fn a_script_is_safe_in_single_quotes() {
        let script = script(&[("a", "true"), ("b", "uname -r")]);
        assert_eq!(
            script,
            "export LC_ALL=C; echo; echo @@a; true; echo; echo @@b; uname -r; echo; echo @@end"
        );
    }
}
