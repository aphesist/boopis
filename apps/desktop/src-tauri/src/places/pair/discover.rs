//! Finding the lent computer on the local network: the service `_boopis-pair._tcp`, advertised only while the lend screen is
//! open. The code is never in it. Behind a trait so the tests, which have no multicast, run without it.

use std::net::IpAddr;
use std::time::Duration;

use async_trait::async_trait;
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};

/// The service type.
pub const SERVICE: &str = "_boopis-pair._tcp.local.";
/// The most computers one look keeps.
const MAX_FOUND: usize = 8;

/// A lent computer seen on the network.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    /// Its name, as it advertised it (one short line).
    pub name: String,
    /// Where to connect.
    pub address: IpAddr,
    /// The port.
    pub port: u16,
}

/// What the advertising holds up: dropping it withdraws the advertisement.
pub trait Advert: Send {}

/// Advertising and looking.
#[async_trait]
pub trait Discovery: Send + Sync {
    /// Advertise `name` on `port` until the answer is dropped.
    fn advertise(&self, name: &str, port: u16) -> Result<Box<dyn Advert>, String>;
    /// The computers that answer within `wait`.
    async fn browse(&self, wait: Duration) -> Vec<Found>;
}

struct Daemon(ServiceDaemon, String);
impl Advert for Daemon {}
impl Drop for Daemon {
    fn drop(&mut self) {
        let _ = self.0.unregister(&self.1);
        let _ = self.0.shutdown();
    }
}

/// The local network, through multicast DNS.
#[derive(Debug, Default, Clone, Copy)]
pub struct Mdns;

fn instance(name: &str) -> String {
    let n: String = name
        .chars()
        .filter(|c| !c.is_control() && *c != '.')
        .take(40)
        .collect();
    if n.trim().is_empty() {
        "boopis".to_owned()
    } else {
        n
    }
}

#[async_trait]
impl Discovery for Mdns {
    fn advertise(&self, name: &str, port: u16) -> Result<Box<dyn Advert>, String> {
        let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
        let me = instance(name);
        let host = format!("{}.local.", me.replace(' ', "-"));
        let info = ServiceInfo::new(SERVICE, &me, &host, "", port, &[("name", me.as_str())][..])
            .map_err(|e| e.to_string())?
            .enable_addr_auto();
        let full = info.get_fullname().to_owned();
        daemon.register(info).map_err(|e| e.to_string())?;
        Ok(Box::new(Daemon(daemon, full)))
    }

    async fn browse(&self, wait: Duration) -> Vec<Found> {
        tokio::task::spawn_blocking(move || {
            let Ok(daemon) = ServiceDaemon::new() else {
                return Vec::new();
            };
            let Ok(events) = daemon.browse(SERVICE) else {
                return Vec::new();
            };
            let (mut out, end) = (Vec::new(), std::time::Instant::now() + wait);
            while out.len() < MAX_FOUND
                && let Some(left) = end.checked_duration_since(std::time::Instant::now())
            {
                if let Ok(ServiceEvent::ServiceResolved(r)) = events.recv_timeout(left) {
                    let name = instance(r.get_property_val_str("name").unwrap_or("boopis"));
                    out.extend(r.get_addresses_v4().into_iter().map(|a| Found {
                        name: name.clone(),
                        address: IpAddr::V4(a),
                        port: r.get_port(),
                    }));
                }
            }
            let _ = daemon.shutdown();
            out
        })
        .await
        .unwrap_or_default()
    }
}
