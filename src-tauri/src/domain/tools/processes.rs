//! The running processes of a Linux server.

use super::text::{Parts, UPTIME, script};
use crate::shared::error::AppResult;
use serde::Serialize;
use std::collections::HashMap;

/// CPU times are raw: the page makes percentages from two samples.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Processes {
    pub uptime_ms: u64,
    pub list: Vec<Process>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Process {
    pub pid: u32,
    pub name: String,
    pub user: String,
    /// CPU time so far. Linux reports 100 a second to programs.
    pub ticks: u64,
    /// In bytes.
    pub memory: u64,
}

pub fn question() -> String {
    script(&[
        UPTIME,
        ("page", "getconf PAGESIZE || echo 4096"),
        // Processes come and go meanwhile: errors are normal.
        ("users", "stat -c \"%n %U\" /proc/[0-9]* 2>/dev/null"),
        ("stat", "cat /proc/[0-9]*/stat 2>/dev/null"),
    ])
}

pub fn parse(stdout: &[u8]) -> AppResult<Processes> {
    let parts = Parts::linux(stdout)?;
    let page = parts.get("page").trim().parse().unwrap_or(4096);
    let users = parts.get("users").lines();
    let users: HashMap<&str, &str> = users
        .filter_map(|l| l.strip_prefix("/proc/")?.split_once(' '))
        .collect();
    let list = parts.get("stat").lines();
    Ok(Processes {
        uptime_ms: parts.uptime_ms(),
        list: list.filter_map(|l| process(l, page, &users)).collect(),
    })
}

fn process(line: &str, page: u64, users: &HashMap<&str, &str>) -> Option<Process> {
    // The name may hold anything, also spaces and parentheses.
    let (pid, rest) = line.split_once(" (")?;
    let (name, rest) = rest.rsplit_once(')')?;
    // From field 3 of proc_pid_stat(5) on.
    let fields: Vec<&str> = rest.split_whitespace().collect();
    let number = |field: usize| fields.get(field - 3)?.parse::<u64>().ok();
    Some(Process {
        pid: pid.parse().ok()?,
        name: name.into(),
        user: users.get(pid).copied().unwrap_or_default().into(),
        ticks: number(14)? + number(15)?,
        memory: number(24)? * page,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shared::error::AppError;

    const REST: &str = "S 0 1 1 0 -1 4194560 663 18443 1 0 6 1 23 21 20 0 1 0 8043363 6578176 10 18446744073709551615 1 1";

    fn answer(users: &str, stats: &[u8]) -> Vec<u8> {
        let head = format!("\n@@uptime\n12.50 3\n\n@@page\n4096\n\n@@users\n{users}\n@@stat\n");
        [head.as_bytes(), stats, b"\n@@end\n"].concat()
    }

    #[test]
    fn reads_odd_process_names() {
        let stats =
            format!("1 (init) {REST}\n20 ((a b) c)) {REST}\n300 (tmux: server) {REST}\n4 (");
        let mut stats = stats.into_bytes();
        stats.extend([0xff, 0xfe]);
        stats.extend(format!("x) {REST}\n").bytes());
        let users = "/proc/1 root\n/proc/20 bob\n/proc/300 bob\n";
        let found = parse(&answer(users, &stats)).unwrap();
        assert_eq!(found.uptime_ms, 12_500);
        let names: Vec<_> = found
            .list
            .iter()
            .map(|p| (p.pid, p.name.as_str(), p.user.as_str()))
            .collect();
        assert_eq!(
            names,
            [
                (1, "init", "root"),
                (20, "(a b) c)", "bob"),
                (300, "tmux: server", "bob"),
                (4, "\u{fffd}\u{fffd}x", ""),
            ]
        );
        assert_eq!((found.list[0].ticks, found.list[0].memory), (7, 10 * 4096));
    }

    #[test]
    fn a_vanished_process_is_left_out() {
        let stats = format!("1 (init) {REST}\n2 (cut\n");
        let found = parse(&answer("/proc/1 root\n/proc/9 bob\n", stats.as_bytes())).unwrap();
        assert_eq!(found.list.iter().map(|p| p.pid).collect::<Vec<_>>(), [1]);
    }

    #[test]
    fn other_systems_are_named() {
        assert!(matches!(
            parse(b"\n@@uptime\n\n@@end\n"),
            Err(AppError::NotLinux)
        ));
    }

    #[test]
    fn the_question_is_safe_to_quote() {
        assert!(!question().contains(['\'', '!', '\n']));
    }
}
