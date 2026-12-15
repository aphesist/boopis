//! The adapter a wake would reach: its MAC and the network's broadcast address, kept at pairing for the wake (a later part).
//! The readers are text parsers over what the system prints; none of this runs in the tests.

use std::net::Ipv4Addr;
use std::time::Duration;

use serde_json::Value;

use crate::places::install::Os;
use crate::places::pair::wire::mac_of;

/// An adapter that is up.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Adapter {
    /// `aa:bb:cc:dd:ee:ff`.
    pub mac: String,
    /// The network's broadcast address.
    pub broadcast: Option<Ipv4Addr>,
    /// The default gateway's MAC (read apart, by [`super::gateway`]; the parsers here leave it out).
    pub gateway: Option<String>,
}

/// Linux, from `ip -j addr`: the first Ethernet adapter that is up and has an IPv4 address.
#[must_use]
pub fn from_ip_json(text: &str) -> Option<Adapter> {
    let all: Value = serde_json::from_str(text).ok()?;
    all.as_array()?.iter().find_map(|a| {
        let up = a["operstate"] == "UP" && a["link_type"] == "ether";
        let mac = mac_of(a["address"].as_str()?)?;
        let v4 = a["addr_info"]
            .as_array()?
            .iter()
            .find(|i| i["family"] == "inet")?;
        up.then(|| Adapter {
            mac,
            broadcast: v4["broadcast"].as_str().and_then(|b| b.parse().ok()),
            gateway: None,
        })
    })
}

/// macOS, from `ifconfig`: the first adapter that is active and has an Ethernet address and an IPv4 broadcast.
#[must_use]
pub fn from_ifconfig(text: &str) -> Option<Adapter> {
    let mut blocks: Vec<Vec<&str>> = Vec::new();
    for l in text.lines() {
        if !l.starts_with(char::is_whitespace) {
            blocks.push(Vec::new());
        }
        if let Some(b) = blocks.last_mut() {
            b.push(l.trim());
        }
    }
    blocks.iter().find_map(|b| {
        let word = |key: &str| {
            b.iter()
                .find_map(|l| l.strip_prefix(key))
                .and_then(|r| r.split_whitespace().next())
        };
        let active = b.contains(&"status: active");
        let mac = mac_of(word("ether ")?)?;
        let broadcast = b
            .iter()
            .find(|l| l.starts_with("inet "))
            .and_then(|l| l.split_once(" broadcast "))
            .and_then(|(_, r)| r.split_whitespace().next()?.parse().ok());
        (active && broadcast.is_some()).then_some(Adapter {
            mac,
            broadcast,
            gateway: None,
        })
    })
}

/// Windows, from the shell's JSON: `{mac, ip, prefix}`; the broadcast is worked out from the address and the prefix.
#[must_use]
pub fn from_windows_json(text: &str) -> Option<Adapter> {
    let v: Value = serde_json::from_str(text).ok()?;
    let mac = mac_of(&v["mac"].as_str()?.replace('-', ":"))?;
    let ip: Ipv4Addr = v["ip"].as_str()?.parse().ok()?;
    let prefix = u32::try_from(v["prefix"].as_u64()?)
        .ok()
        .filter(|p| (1..=30).contains(p))?;
    let mask = u32::MAX << (32 - prefix);
    Some(Adapter {
        mac,
        broadcast: Some(Ipv4Addr::from(u32::from(ip) | !mask)),
        gateway: None,
    })
}

const WINDOWS_READ: &str = "$a = Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | Select-Object -First 1; $i = Get-NetIPAddress -InterfaceIndex $a.ifIndex -AddressFamily IPv4 | Select-Object -First 1; @{mac = $a.MacAddress; ip = $i.IPAddress; prefix = $i.PrefixLength} | ConvertTo-Json";

pub(super) async fn text(program: &str, args: &[&str]) -> Option<String> {
    let run = crate::hermes::children::person_async(&mut tokio::process::Command::new(program))
        .args(args)
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    let out = tokio::time::timeout(Duration::from_secs(8), run)
        .await
        .ok()?
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// This computer's adapter, as far as the system says; `None` when it cannot be read.
pub async fn read(os: Os) -> Option<Adapter> {
    match os {
        Os::Linux => from_ip_json(&text("ip", &["-j", "addr"]).await?),
        Os::Mac => from_ifconfig(&text("ifconfig", &[]).await?),
        Os::Windows => {
            from_windows_json(&text("powershell", &["-NoProfile", "-Command", WINDOWS_READ]).await?)
        }
    }
}
