//! What `hermes gateway tickets --serve` prints, read line by line: a hello that names the gateway's address, then the reply to
//! the one request. A ticket goes straight into a [`Ticket`], which never prints; nothing here keeps a line.

use serde_json::Value;
use url::Url;

use crate::hermes::attach::Ticket;

/// The one request: a ticket for the socket, which serves every profile the gateway serves.
pub const REQUEST: &[u8] = b"{\"id\":1,\"purpose\":\"interactive\"}\n";

/// Where the gateway listens on the server: a loopback address and its port, the only places the forward may lead.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Gateway {
    /// `::1` rather than `127.0.0.1`.
    pub v6: bool,
    /// Its port.
    pub port: u16,
}

impl Gateway {
    /// The engine's `api_origin` (`http://127.0.0.1:<port>`): an `http` address on a loopback IP and a port, or none.
    #[must_use]
    pub fn from_origin(origin: &str) -> Option<Self> {
        let url = Url::parse(origin).ok()?;
        if url.scheme() != "http" {
            return None;
        }
        let v6 = match url.host()? {
            url::Host::Ipv4(ip) if ip.is_loopback() => false,
            url::Host::Ipv6(ip) if ip.is_loopback() => true,
            _ => return None,
        };
        Some(Self {
            v6,
            port: url.port().filter(|p| *p != 0)?,
        })
    }

    /// `host:port` for the far end of the forward.
    #[must_use]
    pub fn target(&self) -> String {
        let host = if self.v6 { "[::1]" } else { "127.0.0.1" };
        format!("{host}:{}", self.port)
    }
}

/// The lines read so far.
#[derive(Default)]
pub struct Reading {
    gateway: Option<Gateway>,
    ticket: Option<Ticket>,
    /// The gateway said it could not be used (not running, draining), or sent an address that is not loopback.
    pub unusable: bool,
}

impl Reading {
    /// Take one line of the output.
    pub fn line(&mut self, text: &str) {
        let Ok(v) = serde_json::from_str::<Value>(text) else {
            return;
        };
        match v.get("type").and_then(Value::as_str) {
            Some("hello") => {
                let origin = v.pointer("/endpoint/api_origin").and_then(Value::as_str);
                self.gateway = origin.and_then(Gateway::from_origin);
                self.unusable |= self.gateway.is_none();
            }
            Some(_) => self.unusable = true,
            None if v.get("id") == Some(&Value::from(1)) && v["ok"] == true => {
                self.ticket = v
                    .get("ticket")
                    .and_then(Value::as_str)
                    .and_then(|t| Ticket::new(t).ok());
            }
            None => {}
        }
    }

    /// The gateway the hello named, when it is a usable one.
    #[must_use]
    pub fn gateway(&self) -> Option<Gateway> {
        self.gateway.filter(|_| !self.unusable)
    }

    /// The gateway and its one ticket, when both came.
    #[must_use]
    pub fn done(self) -> Option<(Gateway, Ticket)> {
        Some((self.gateway?, self.ticket?))
    }
}
