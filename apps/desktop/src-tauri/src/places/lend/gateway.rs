//! The MAC of this computer's default gateway, read only from the system's neighbour table; kept at pairing so that "the same
//! network" needs the broadcast address and the gateway to agree. The readers are text parsers; none of this runs in the tests.

use std::net::Ipv4Addr;

use serde_json::Value;

use super::adapter::text;
use crate::places::install::Os;

/// The most of a reader's output that is looked at.
const MAX_TEXT: usize = 64 * 1024;

/// A unicast, non-zero MAC as six lower case hex pairs; `aa-bb-..` and unpadded `a:b:..` are read too.
#[must_use]
pub fn valid_mac(s: &str) -> Option<String> {
    let t = s.trim();
    if t.len() > 17 {
        return None;
    }
    let parts: Vec<String> = t
        .split([':', '-'])
        .map(|p| format!("{:0>2}", p.to_ascii_lowercase()))
        .collect();
    let mac = crate::places::pair::wire::mac_of(&parts.join(":"))?;
    let first = u8::from_str_radix(&mac[..2], 16).ok()?;
    (first & 1 == 0 && mac != "00:00:00:00:00:00").then_some(mac)
}

fn bounded(text: &str) -> &str {
    text.get(..MAX_TEXT).unwrap_or(text)
}

/// Linux, from `ip -j route show default`: the gateway of the default route with the least metric.
#[must_use]
pub fn gateway_from_routes(text: &str) -> Option<Ipv4Addr> {
    let all: Value = serde_json::from_str(bounded(text)).ok()?;
    all.as_array()?
        .iter()
        .filter(|r| r["dst"] == "default")
        .filter_map(|r| {
            Some((
                r["metric"].as_u64().unwrap_or(0),
                r["gateway"].as_str()?.parse().ok()?,
            ))
        })
        .min_by_key(|(m, _)| *m)
        .map(|(_, ip)| ip)
}

/// Linux, from `ip -j neigh show to <gateway>`: the link-layer address of the entry for `gateway`.
#[must_use]
pub fn mac_from_neigh(text: &str, gateway: Ipv4Addr) -> Option<String> {
    let all: Value = serde_json::from_str(bounded(text)).ok()?;
    all.as_array()?
        .iter()
        .filter(|n| n["dst"].as_str().and_then(|d| d.parse().ok()) == Some(gateway))
        .find_map(|n| valid_mac(n["lladdr"].as_str()?))
}

/// macOS, from `route -n get default`: the line `gateway: <address>`.
#[must_use]
pub fn gateway_from_route_get(text: &str) -> Option<Ipv4Addr> {
    bounded(text)
        .lines()
        .find_map(|l| l.trim().strip_prefix("gateway:"))
        .and_then(|v| v.trim().parse().ok())
}

/// macOS, from `arp -n <gateway>`: `? (192.168.1.1) at a:b:c:d:e:f on en0 ...`.
#[must_use]
pub fn mac_from_arp(text: &str, gateway: Ipv4Addr) -> Option<String> {
    bounded(text)
        .lines()
        .filter(|l| l.contains(&format!("({gateway})")))
        .find_map(|l| valid_mac(l.split_once(" at ")?.1.split_whitespace().next()?))
}

/// Windows, from the shell's JSON: `{mac}` of the default route's next hop.
#[must_use]
pub fn from_windows_json(text: &str) -> Option<String> {
    let v: Value = serde_json::from_str(bounded(text)).ok()?;
    valid_mac(v["mac"].as_str()?)
}

const WINDOWS_READ: &str = "$r = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1; $n = Get-NetNeighbor -IPAddress $r.NextHop -AddressFamily IPv4 | Where-Object LinkLayerAddress | Select-Object -First 1; @{mac = $n.LinkLayerAddress} | ConvertTo-Json";

/// The default gateway's MAC as the system's neighbour table has it; `None` when it cannot be read.
pub async fn read(os: Os) -> Option<String> {
    match os {
        Os::Linux => {
            let ip = gateway_from_routes(&text("ip", &["-j", "route", "show", "default"]).await?)?;
            let neigh = text("ip", &["-j", "neigh", "show", "to", &ip.to_string()]).await?;
            mac_from_neigh(&neigh, ip)
        }
        Os::Mac => {
            let ip = gateway_from_route_get(&text("route", &["-n", "get", "default"]).await?)?;
            mac_from_arp(&text("arp", &["-n", &ip.to_string()]).await?, ip)
        }
        Os::Windows => {
            from_windows_json(&text("powershell", &["-NoProfile", "-Command", WINDOWS_READ]).await?)
        }
    }
}
