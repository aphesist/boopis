//! Waking a computer of yours (spec 2d): the packet from here, or through an awake paired computer on its network, then 90 s of waiting.

use std::net::{Ipv4Addr, SocketAddr};
use std::path::Path;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::net::{TcpStream, UdpSocket};
use tokio::task::JoinSet;

use super::relay::ask::{Answer, ask};
use super::relay::id::{Id, unhex};
use super::relay::serve::{Request, identity};
use crate::error::Result;
use crate::places::pair::wire::mac_of;
use crate::places::{Places, Record, Server, not_found, refused};

/// The port a magic packet goes to.
pub const PORT: u16 = 9;
/// How long a woken computer is waited for.
pub const WAIT: Duration = Duration::from_secs(90);
/// How often its SSH port is looked at.
pub const EVERY: Duration = Duration::from_secs(2);
const LOOK: Duration = Duration::from_millis(1500);
const CANT: &str = "This computer cannot wake it from here.";
const FAILED: &str = "Couldn't wake it.";

/// The magic packet: six `0xFF` and then the MAC sixteen times.
#[must_use]
pub fn magic(mac: [u8; 6]) -> [u8; 102] {
    let mut p = [0xFFu8; 102];
    for chunk in p[6..].chunks_exact_mut(6) {
        chunk.copy_from_slice(&mac);
    }
    p
}

/// The six bytes of a MAC written `aa:bb:cc:dd:ee:ff`.
#[must_use]
pub fn mac_bytes(mac: &str) -> Option<[u8; 6]> {
    let mac = mac_of(mac)?;
    let mut out = [0u8; 6];
    for (o, part) in out.iter_mut().zip(mac.split(':')) {
        *o = u8::from_str_radix(part, 16).ok()?;
    }
    Some(out)
}

/// Six bytes as `aa:bb:cc:dd:ee:ff`.
#[must_use]
pub fn colon(mac: [u8; 6]) -> String {
    mac.iter()
        .map(|b| format!("{b:02x}"))
        .collect::<Vec<_>>()
        .join(":")
}

/// Send the packet for `mac` as a UDP broadcast to `target`.
#[allow(clippy::missing_errors_doc)] // One short line.
pub async fn send_to(mac: &[u8; 6], target: SocketAddr) -> std::result::Result<(), String> {
    let socket = UdpSocket::bind(("0.0.0.0", 0))
        .await
        .map_err(|_| "No network to send it on.".to_owned())?;
    socket
        .set_broadcast(true)
        .map_err(|_| "No network to send it on.".to_owned())?;
    socket
        .send_to(&magic(*mac), target)
        .await
        .map_err(|_| "The packet did not go.".to_owned())?;
    Ok(())
}

/// Whether something answers on `host`:`port` now.
pub async fn answers(host: &str, port: u16) -> bool {
    matches!(
        tokio::time::timeout(LOOK, TcpStream::connect((host, port))).await,
        Ok(Ok(_))
    )
}

fn broadcast_of(s: &Server) -> Option<Ipv4Addr> {
    s.paired.as_ref()?.broadcast.as_deref()?.parse().ok()
}

fn mac_of_server(s: &Server) -> Option<String> {
    s.paired
        .as_ref()?
        .mac
        .clone()
        .filter(|m| mac_bytes(m).is_some())
}

/// The other computers paired with this one that can send the packet for `x`: their relay is known and they sit on `x`'s network.
fn relays_for(record: &Record, x: &Server) -> Vec<Server> {
    let Some(bc) = broadcast_of(x) else {
        return Vec::new();
    };
    record
        .servers
        .iter()
        .filter(|r| {
            r.id != x.id
                && r.paired.as_ref().is_some_and(|p| p.relay.is_some())
                && broadcast_of(r) == Some(bc)
        })
        .cloned()
        .collect()
}

async fn relay_addr(r: &Server) -> Option<(SocketAddr, [u8; 32])> {
    let pin = r.paired.as_ref()?.relay.as_ref()?;
    let fp = unhex(&pin.fp)?;
    let mut all = tokio::net::lookup_host((r.host.as_str(), pin.port))
        .await
        .ok()?;
    Some((all.find(SocketAddr::is_ipv4)?, fp))
}

/// Ask `r` to wake `mac`; a relay that does not know the MAC yet is told it, once.
async fn relayed(root: &Path, r: &Server, mac: &str) -> bool {
    let (Some((addr, fp)), Ok(me)) = (relay_addr(r).await, identity(root)) else {
        return false;
    };
    let wake = Request::Wake {
        mac: mac.to_owned(),
    };
    match ask(addr, &me, fp, &wake).await {
        Err(Answer::No(why)) if why == "unknown" => {
            let enroll = Request::Enroll {
                mac: mac.to_owned(),
            };
            ask(addr, &me, fp, &enroll).await.is_ok() && ask(addr, &me, fp, &wake).await.is_ok()
        }
        done => done.is_ok(),
    }
}

async fn tell_all(root: &Path, to: Vec<(Server, Vec<Request>)>) {
    let mut set = JoinSet::new();
    for (r, reqs) in to {
        let root = root.to_path_buf();
        set.spawn(async move {
            let (Some((addr, fp)), Ok(me)) = (relay_addr(&r).await, identity(&root)) else {
                return;
            };
            send_all(addr, &me, fp, &reqs).await;
        });
    }
    while set.join_next().await.is_some() {}
}

async fn send_all(addr: SocketAddr, me: &Id, fp: [u8; 32], reqs: &[Request]) {
    for q in reqs {
        if ask(addr, me, fp, q).await == Err(Answer::Down) {
            return;
        }
    }
}

impl Places {
    async fn own_broadcast(&self) -> Option<Ipv4Addr> {
        self.lend.adapter().await.and_then(|a| a.broadcast)
    }

    /// For each computer of yours in `out`: `awake` (its SSH port answers), `can_wake` (this computer is on its network, or an awake
    /// computer paired with this one is) and `power`: `awake`, `asleep` (cannot answer, can be woken from here) or `off`.
    pub(in crate::places) async fn wake_states(&self, root: &Path, out: &mut [Value]) {
        let record = Record::load(root);
        let yours: Vec<&Server> = record
            .servers
            .iter()
            .filter(|s| s.paired.is_some())
            .collect();
        if yours.is_empty() {
            return;
        }
        let mut set = JoinSet::new();
        for s in &yours {
            let (id, host, port) = (s.id.clone(), s.host.clone(), s.port);
            set.spawn(async move { (id, answers(&host, port).await) });
        }
        let mut up = std::collections::HashMap::new();
        while let Some(Ok((id, ok))) = set.join_next().await {
            up.insert(id, ok);
        }
        let own = self.own_broadcast().await;
        for s in yours {
            let awake = up.get(&s.id).copied().unwrap_or(false);
            let near = broadcast_of(s).is_some() && own == broadcast_of(s);
            let via = relays_for(&record, s)
                .iter()
                .any(|r| up.get(&r.id).copied().unwrap_or(false));
            let can = mac_of_server(s).is_some() && (near || via);
            if let Some(v) = out.iter_mut().find(|v| v["id"] == s.id.as_str()) {
                v["awake"] = json!(awake);
                v["can_wake"] = json!(can);
                v["power"] = json!(if awake {
                    "awake"
                } else if can {
                    "asleep"
                } else {
                    "off"
                });
            }
        }
    }

    /// Wake the computer of yours `id` and wait for its SSH port; its view once awake.
    #[allow(clippy::missing_errors_doc)] // `hx.places.not_found`; `hx.places.refused`: it cannot be woken from here, or did not wake.
    pub async fn wake(&self, root: &Path, id: &str) -> Result<Value> {
        let record = Record::load(root);
        let x = record.server(id).cloned().ok_or_else(not_found)?;
        let (Some(mac), Some(bc)) = (mac_of_server(&x), broadcast_of(&x)) else {
            return Err(refused(CANT));
        };
        if answers(&x.host, x.port).await {
            return Self::view_of(root, id);
        }
        self.tell(id, "waking");
        let mut sent = false;
        if self.own_broadcast().await == Some(bc)
            && let Some(bytes) = mac_bytes(&mac)
        {
            sent = send_to(&bytes, SocketAddr::new(bc.into(), PORT))
                .await
                .is_ok();
        }
        let mut jobs = JoinSet::new();
        for r in relays_for(&record, &x) {
            let (root, mac) = (root.to_path_buf(), mac.clone());
            jobs.spawn(async move { relayed(&root, &r, &mac).await });
        }
        while let Some(done) = jobs.join_next().await {
            sent |= done.unwrap_or(false);
        }
        if !sent {
            self.tell(id, "asleep");
            return Err(refused(CANT));
        }
        let (total, every) = self.lend.relay().env().poll;
        let end = tokio::time::Instant::now() + total;
        loop {
            if answers(&x.host, x.port).await {
                return self.test(root, id).await;
            }
            if tokio::time::Instant::now() + every > end {
                break;
            }
            tokio::time::sleep(every).await;
        }
        self.tell(id, "asleep");
        Err(refused(FAILED))
    }

    /// Tell every relay among the computers paired with this one which MACs are paired with this computer (best effort: a relay that
    /// is off is told when a wake first needs it).
    pub(in crate::places) async fn enroll_relays(&self, root: &Path) {
        let record = Record::load(root);
        let macs: Vec<(String, String)> = record
            .servers
            .iter()
            .filter_map(|s| Some((s.id.clone(), mac_of_server(s)?)))
            .collect();
        let to = record
            .servers
            .iter()
            .filter(|r| r.paired.as_ref().is_some_and(|p| p.relay.is_some()))
            .map(|r| {
                let reqs = macs
                    .iter()
                    .filter(|(id, _)| *id != r.id)
                    .map(|(_, mac)| Request::Enroll { mac: mac.clone() })
                    .collect();
                (r.clone(), reqs)
            })
            .collect();
        tell_all(root, to).await;
    }

    /// `x` is no longer paired: its relays forget its MAC (best effort).
    pub(in crate::places) async fn forget_relays(&self, root: &Path, x: &Server) {
        let Some(mac) = mac_of_server(x) else { return };
        let record = Record::load(root);
        let to = relays_for(&record, x)
            .into_iter()
            .map(|r| (r, vec![Request::Forget { mac: mac.clone() }]))
            .collect();
        tell_all(root, to).await;
    }
}

impl Places {
    /// What this computer can offer when it is lent, added to the lend screen's `state` as `offers`: whether it can turn waking on
    /// and whether a container program can be put on it (none answers and the system lets boopis run the install).
    pub async fn lend_offers(&self, mut state: Value) -> Value {
        let os = self.lend.os();
        let name = if os == crate::places::install::Os::Linux {
            crate::places::lend::wol::ifname_here().await
        } else {
            None
        };
        let wake = crate::places::lend::wol::steps(os, name.as_deref()).is_some();
        let docker = !self.container().await.answers()
            && crate::places::lend::docker::steps(&self.lend.plan()).is_some();
        state["offers"] = json!({ "wake": wake, "docker": docker });
        state
    }
}
