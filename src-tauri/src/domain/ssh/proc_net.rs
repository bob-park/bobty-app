//! Reads `/proc/net/tcp` and `tcp6` of a little-endian server, i.e. of every common one.

use std::collections::BTreeMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

const LISTEN: &str = "0A";

#[derive(Clone, Debug, PartialEq)]
pub struct Listener {
    pub address: IpAddr,
    pub port: u16,
}

impl Listener {
    /// The name the server reaches it by.
    pub fn host(&self) -> String {
        if is_local(self.address) {
            "localhost".into()
        } else {
            self.address.to_string()
        }
    }
}

fn is_local(address: IpAddr) -> bool {
    address.is_unspecified() || address == Ipv4Addr::LOCALHOST || address == Ipv6Addr::LOCALHOST
}

/// The ports that wait for connections, each once, in order.
pub fn listening(tcp: &str) -> Vec<Listener> {
    let mut found = BTreeMap::new();
    for (address, port) in tcp.lines().filter_map(parse) {
        let known = found.entry(port).or_insert(address);
        if is_local(address) {
            *known = address;
        }
    }
    let listener = |(port, address)| Listener { address, port };
    found.into_iter().map(listener).collect()
}

fn parse(line: &str) -> Option<(IpAddr, u16)> {
    let mut fields = line.split_whitespace().skip(1);
    let (address, port) = fields.next()?.split_once(':')?;
    if fields.nth(1)? != LISTEN {
        return None;
    }
    Some((ip(address)?, u16::from_str_radix(port, 16).ok()?))
}

/// The kernel prints each 32 bits as one number, so their bytes come in reverse.
fn ip(hex: &str) -> Option<IpAddr> {
    let word = |i: usize| {
        let word = u32::from_str_radix(hex.get(i * 8..i * 8 + 8)?, 16).ok()?;
        Some(word.swap_bytes())
    };
    match hex.len() {
        8 => Some(Ipv4Addr::from(word(0)?).into()),
        32 => {
            let high = (word(0)? as u128) << 96 | (word(1)? as u128) << 64;
            let low = (word(2)? as u128) << 32 | word(3)? as u128;
            Some(IpAddr::from(Ipv6Addr::from(high | low)).to_canonical())
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str =
        "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid\n";

    fn found(lines: &str) -> Vec<(String, u16)> {
        let found = listening(&format!("{HEAD}{lines}"));
        found.iter().map(|l| (l.host(), l.port)).collect()
    }

    #[test]
    fn reads_ipv4_and_ipv6_listeners() {
        let lines = "   0: 0100007F:1538 00000000:0000 0A 00000000:00000000\n\
            \x20  1: 0500000A:1F90 00000000:0000 0A 00000000:00000000\n\
            \x20  2: 0500000A:0016 0200000A:C350 01 00000000:00000000\n\
            \x20  0: B80D0120000000000000000001000000:0BB8 00000000000000000000000000000000:0000 0A\n";
        assert_eq!(
            found(lines),
            [
                ("2001:db8::1".into(), 3000),
                ("localhost".into(), 5432),
                ("10.0.0.5".into(), 8080),
            ]
        );
    }

    #[test]
    fn a_port_on_several_addresses_is_one() {
        let lines = "   0: 0500000A:0BB8 00000000:0000 0A\n\
            \x20  1: 00000000:0BB8 00000000:0000 0A\n\
            \x20  0: 00000000000000000000000000000000:0BB8 00000000000000000000000000000000:0000 0A\n\
            \x20  1: 0000000000000000FFFF00000100007F:0FA0 00000000000000000000000000000000:0000 0A\n";
        assert_eq!(
            found(lines),
            [("localhost".into(), 3000), ("localhost".into(), 4000)]
        );
    }

    #[test]
    fn skips_broken_lines() {
        let lines = "oops\n 0: 01007F:0BB8 0 0A\n 1: 0100007F:XYZ 0 0A\n 2: é100007F:0BB8 0 0A\n 3: 0100007F\n";
        assert_eq!(found(lines), []);
    }
}
