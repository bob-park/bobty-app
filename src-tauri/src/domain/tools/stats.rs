//! Load, memory, network and disks of a Linux server.

use super::text::{Parts, script};
use crate::shared::error::{AppError, AppResult};
use serde::Serialize;

/// Counters are raw: the page makes rates from two samples.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub uptime_ms: u64,
    pub cpu_busy: u64,
    pub cpu_total: u64,
    /// In bytes, like everything below.
    pub mem_used: u64,
    pub mem_total: u64,
    pub net_in: u64,
    pub net_out: u64,
    pub disks: Vec<Disk>,
    pub os: String,
    pub kernel: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Disk {
    pub mount: String,
    pub used: u64,
    pub total: u64,
}

pub fn question() -> String {
    script(&[
        ("stat", "head -n 1 /proc/stat"),
        ("mem", "cat /proc/meminfo"),
        ("net", "cat /proc/net/dev"),
        ("uptime", "cat /proc/uptime"),
        // A network disk that doesn't answer would block the rest. BusyBox knows no `-l`.
        ("disks", "df -kPl 2>/dev/null || df -kP"),
        ("kernel", "uname -r"),
        ("os", "cat /etc/os-release"),
    ])
}

pub fn parse(stdout: &[u8]) -> AppResult<Stats> {
    if !String::from_utf8_lossy(stdout).contains("\n@@stat\ncpu ") {
        return Err(AppError::NotLinux);
    }
    let parts = Parts::new(stdout)?;
    let (cpu_busy, cpu_total) = cpu(parts.get("stat"));
    let (mem_used, mem_total) = memory(parts.get("mem"));
    let (net_in, net_out) = network(parts.get("net"));
    let uptime = parts.get("uptime").split(' ').next().unwrap_or_default();
    let os = parts.get("os").lines();
    let os = os.filter_map(|l| l.strip_prefix("PRETTY_NAME=")).next();
    Ok(Stats {
        uptime_ms: (uptime.parse::<f64>().unwrap_or_default() * 1000.0).round() as u64,
        cpu_busy,
        cpu_total,
        mem_used,
        mem_total,
        net_in,
        net_out,
        disks: disks(parts.get("disks")),
        os: os.unwrap_or("Linux").trim_matches(['"', '\'']).into(),
        kernel: parts.get("kernel").trim().into(),
    })
}

fn cpu(line: &str) -> (u64, u64) {
    // user nice system idle iowait irq softirq steal; the guest times after them are part of user.
    let times = line.split_whitespace().skip(1).take(8);
    let times: Vec<u64> = times.map(|n| n.parse().unwrap_or(0)).collect();
    let total = times.iter().sum();
    let idle: u64 = times.iter().skip(3).take(2).sum();
    (total - idle, total)
}

fn memory(text: &str) -> (u64, u64) {
    let read = |name: &str| {
        let line = text.lines().find_map(|l| l.strip_prefix(name))?;
        let kb: u64 = line
            .strip_prefix(':')?
            .split_whitespace()
            .next()?
            .parse()
            .ok()?;
        Some(kb * 1024)
    };
    let sum = |names: [&str; 3]| names.into_iter().filter_map(read).sum();
    let total = read("MemTotal").unwrap_or(0);
    let available = read("MemAvailable").unwrap_or_else(|| sum(["MemFree", "Buffers", "Cached"]));
    (total.saturating_sub(available), total)
}

/// Without interfaces whose traffic also passes another one.
fn network(text: &str) -> (u64, u64) {
    let virtual_ = |name: &str| {
        name == "lo"
            || ["veth", "br-", "docker"]
                .iter()
                .any(|p| name.starts_with(p))
    };
    let mut sum = (0, 0);
    for line in text.lines() {
        // Old kernels write no space after the colon.
        let Some((name, counters)) = line.split_once(':') else {
            continue;
        };
        let counters: Vec<&str> = counters.split_whitespace().collect();
        if virtual_(name.trim()) || counters.len() < 9 {
            continue;
        }
        sum.0 += counters[0].parse().unwrap_or(0);
        sum.1 += counters[8].parse().unwrap_or(0);
    }
    sum
}

fn disks(text: &str) -> Vec<Disk> {
    const NOT_DISKS: [&str; 9] = [
        "tmpfs", "devtmpfs", "overlay", "squashfs", "efivarfs", "shm", "run", "udev", "none",
    ];
    let mut seen = Vec::new();
    let mut disks = Vec::new();
    for line in text.lines().skip(1) {
        let mut rest = line;
        let mut next = || {
            let (word, tail) = rest.trim_start().split_once(' ')?;
            rest = tail;
            Some(word)
        };
        let fields = [next(), next(), next(), next(), next()];
        let mount = rest.trim_start();
        let [Some(device), Some(total), Some(used), ..] = fields else {
            continue;
        };
        let (Ok(total), Ok(used)) = (total.parse::<u64>(), used.parse::<u64>()) else {
            continue;
        };
        let is_disk = !NOT_DISKS.contains(&device) && !device.starts_with("/dev/loop");
        if total == 0 || seen.contains(&device) || !(is_disk || mount == "/") {
            continue;
        }
        seen.push(device);
        disks.push(Disk {
            mount: mount.into(),
            used: used * 1024,
            total: total * 1024,
        });
    }
    disks
}

#[cfg(test)]
mod tests {
    use super::*;

    const UBUNTU: &str = include_str!("fixtures/stats_ubuntu.txt");
    const ALPINE: &str = include_str!("fixtures/stats_alpine.txt");

    fn disk(mount: &str, used: u64, total: u64) -> Disk {
        Disk {
            mount: mount.into(),
            used: used * 1024,
            total: total * 1024,
        }
    }

    #[test]
    fn reads_ubuntu() {
        let stats = parse(UBUNTU.as_bytes()).unwrap();
        assert_eq!(
            stats,
            Stats {
                uptime_ms: 81_202_330,
                cpu_busy: 135_900 + 83_600 + 38_300 + 147_700 + 40,
                cpu_total: 135_900 + 83_600 + 15_870_000 + 100 + 38_300 + 147_700 + 40,
                mem_used: (8_208_288 - 2_106_824) * 1024,
                mem_total: 8_208_288 * 1024,
                net_in: 7_858 + 1_000,
                net_out: 7_760 + 2_000,
                disks: vec![
                    disk("/", 10_187_044, 65_478_188),
                    disk("/mnt/my backup", 500, 2_000),
                ],
                os: "Ubuntu 24.04.3 LTS".into(),
                kernel: "6.8.0-79-generic".into(),
            }
        );
    }

    #[test]
    fn reads_alpine_in_a_container() {
        let stats = parse(ALPINE.as_bytes()).unwrap();
        // The root is always shown, whatever it is made of.
        assert_eq!(stats.disks, [disk("/", 10_187_044, 65_478_188)]);
        assert_eq!(stats.os, "Alpine Linux v3.22");
        assert_eq!((stats.net_in, stats.net_out), (7_858, 7_760));
    }

    #[test]
    fn a_greeting_changes_nothing() {
        let greeted = format!("Hello!\ncpu 1 2 3\n{UBUNTU}");
        assert_eq!(
            parse(greeted.as_bytes()).unwrap(),
            parse(UBUNTU.as_bytes()).unwrap()
        );
    }

    #[test]
    fn old_kernels_have_no_available_memory() {
        let old = UBUNTU.replace("MemAvailable:    2106824 kB\n", "");
        let free = 554_356 + 524_236 + 1_175_276;
        assert_eq!(
            parse(old.as_bytes()).unwrap().mem_used,
            (8_208_288 - free) * 1024
        );
    }

    #[test]
    fn other_systems_are_named() {
        let mac = "\n@@stat\n\n@@mem\n\n@@net\n\n@@uptime\n\n@@disks\n\n@@kernel\n24.1.0\n\n@@os\n\n@@end\n";
        for answer in [mac, "", "'sh' is not recognized as a command\r\n"] {
            assert!(
                matches!(parse(answer.as_bytes()), Err(AppError::NotLinux)),
                "{answer}"
            );
        }
    }

    #[test]
    fn a_cut_off_answer_is_an_error() {
        for end in [UBUNTU.len() / 4, UBUNTU.len() / 2, UBUNTU.len() - 8] {
            let e = parse(&UBUNTU.as_bytes()[..end]).unwrap_err();
            assert!(matches!(e, AppError::Remote(_)), "{e:?}");
        }
    }

    #[test]
    fn the_question_is_safe_to_quote() {
        assert!(!question().contains(['\'', '!', '\n']));
    }
}
