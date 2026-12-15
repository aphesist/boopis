//! A computer of yours (ADR-0067, spec 2d): pairing with a lent computer by its code, and the place it becomes, a server that
//! takes only the bots' tools (the engine stays here). Revoking or removing it takes the key out on the other side too.

use std::net::{IpAddr, SocketAddr};
use std::path::Path;
use std::time::Duration;

pub(in crate::places) mod relay;
mod session;
pub(in crate::places) mod tailnet;
pub(in crate::places) mod unpair;
pub(in crate::places) mod wake;

pub use session::Pairing;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::bare::gone;
use super::lend::{Env, Lend, computer_name, keys};
use super::pair::{self, Fail, discover};
use super::{
    MAX_SERVERS, Places, Record, Server, id_for, known_hosts, refused, split_address, ssh,
};
use crate::error::Result;

const LOOK: Duration = Duration::from_secs(4);
const SEARCH: &str = "The server did not answer.";

/// What pairing learned of a computer that is kept for later: its system, its adapter (for a wake) and the tag of the key on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Paired {
    /// `mac`, `windows` or `linux`.
    pub os: String,
    /// Its adapter's MAC.
    pub mac: Option<String>,
    /// Its network's broadcast address.
    pub broadcast: Option<String>,
    /// Its default gateway's MAC; pairings made before it was kept have none.
    #[serde(default)]
    pub gateway: Option<String>,
    /// Every address it showed.
    pub addresses: Vec<String>,
    /// The tag of this computer's key on it, to find the line again.
    pub tag: String,
    /// Where its relay listens and the certificate it holds, when it has one: it can wake other computers on its network.
    #[serde(default)]
    pub relay: Option<Relayed>,
    /// When it was paired (RFC 3339).
    #[serde(default)]
    pub at: Option<String>,
}

/// A relay of a paired computer, as it was given at pairing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Relayed {
    /// The SHA-256 of its certificate, 64 hex digits.
    pub fp: String,
    /// Its port.
    pub port: u16,
}

/// The names on the person's tailnet that are on now (Tailscale's own command, read only; none when it is not there).
pub async fn tailnet_names() -> Vec<tailnet::Name> {
    tailnet::read().await
}

fn failed(f: &Fail) -> crate::error::Error {
    match f {
        Fail::Wrong => refused("That code did not work."),
        Fail::No => refused("The other computer said no."),
        Fail::Host(m) => refused(m),
        Fail::Refused | Fail::Channel | Fail::Bad(_) => gone(SEARCH),
    }
}

impl Places {
    /// The same, with another lend (the tests').
    #[must_use]
    pub fn with_lend(mut self, env: Env) -> Self {
        self.lend = Lend::new(env, self.ssh.clone());
        self
    }

    /// This computer's lend screen.
    #[must_use]
    pub const fn lend(&self) -> &Lend {
        &self.lend
    }

    /// The lent computers on this network now: `[{name, address, port}]`.
    pub async fn discover(&self) -> Vec<Value> {
        let found = self.lend_env_discovery().browse(LOOK).await;
        found
            .into_iter()
            .map(|f| json!({"name": f.name, "address": f.address.to_string(), "port": f.port}))
            .collect()
    }

    fn lend_env_discovery(&self) -> &dyn discover::Discovery {
        self.lend.discovery()
    }

    async fn reach(&self, address: Option<&str>) -> Result<SocketAddr> {
        let Some(typed) = address.map(str::trim).filter(|a| !a.is_empty()) else {
            let first = self
                .lend_env_discovery()
                .browse(LOOK)
                .await
                .into_iter()
                .next();
            return first
                .map(|f| SocketAddr::new(f.address, f.port))
                .ok_or_else(|| gone(SEARCH));
        };
        let (host, port) = split_address(typed)?;
        let port = port.unwrap_or(pair::PORT);
        let mut all = tokio::net::lookup_host((host.as_str(), port))
            .await
            .map_err(|_| gone(SEARCH))?;
        all.find(SocketAddr::is_ipv4).ok_or_else(|| gone(SEARCH))
    }

    /// This computer's side of the pairing that is going: the code on show, the person's answer.
    #[must_use]
    pub fn pairing(&self) -> &Pairing {
        &self.pairing
    }

    /// Pair with the lent computer at `address` (or the one found on the network): the code both show is checked by the people.
    /// On success the computer is a place (`server-<name>`), its host keys pinned, tested once; the view is returned.
    #[allow(clippy::missing_errors_doc)] // `hx.places.unreachable`, `hx.places.refused` with one short line each.
    pub async fn pair(
        &self,
        root: &Path,
        address: Option<&str>,
        name: Option<&str>,
    ) -> Result<Value> {
        let Some(token) = self.pairing.begin() else {
            return Err(refused("A computer is being paired already."));
        };
        let out = tokio::select! {
            r = self.pair_with(root, address, name) => r,
            () = token.cancelled() => Err(refused("The other computer said no.")),
        };
        self.pairing.end();
        out
    }

    async fn pair_with(
        &self,
        root: &Path,
        address: Option<&str>,
        name: Option<&str>,
    ) -> Result<Value> {
        let name = name.map(str::trim).filter(|n| !n.is_empty());
        if name.is_some_and(|n| n.chars().count() > 40 || n.chars().any(char::is_control)) {
            return Err(crate::error::Error::InvalidInput(
                "A name is a short line.".to_owned(),
            ));
        }
        if Record::load(root).servers.len() >= MAX_SERVERS {
            return Err(refused("That is as many servers as boopis keeps."));
        }
        let addr = self.reach(address).await?;
        let made = self.new_key(root).await?;
        // the key without its comment: the lent computer takes one key and nothing else
        let public = made["public"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .take(2)
            .collect::<Vec<_>>()
            .join(" ");
        let mine = relay::serve::identity(root).ok().map(|i| i.hex());
        let (offer, kept) = match pair::connect(
            addr,
            &computer_name(),
            &public,
            mine.as_deref(),
            &*self.pairing,
        )
        .await
        {
            Ok(o) => o,
            Err(f) => {
                self.drop_new_key(root);
                return Err(failed(&f));
            }
        };
        let host = addr.ip().to_string();
        let name = name.map_or_else(|| offer.name.clone(), str::to_owned);
        let id = id_for(&name, &Record::load(root).servers);
        let key = self.adopt_key(root, &id).await?;
        let tag = keys::tag_of(public.split_whitespace().nth(1).unwrap_or_default());
        let server = Server {
            id: id.clone(),
            name,
            host,
            port: offer.port,
            user: offer.user.clone(),
            key,
            folder: "~".to_owned(),
            trusted: offer.host_keys.clone(),
            seen: Vec::new(),
            tested: None,
            set_up: None,
            paired: Some(Paired {
                os: offer.os.clone(),
                mac: offer.mac.clone(),
                broadcast: offer.broadcast.map(|b| b.to_string()),
                gateway: offer.gateway.clone(),
                addresses: offer.addresses.iter().map(IpAddr::to_string).collect(),
                tag,
                relay: offer.relay.as_ref().map(|r| Relayed {
                    fp: r.fp.clone(),
                    port: r.port,
                }),
                at: Some(super::now()),
            }),
            unfinished: false,
        };
        Record::update(root, |r| {
            r.servers.push(server);
            Ok(())
        })?;
        // the record is in: only now does the lent computer keep the key it authorized
        kept.keep().await;
        self.enroll_relays(root).await;
        self.tell(&id, "untested");
        self.test(root, &id).await
    }

    /// Take this computer's key out of the lent one over the pinned ssh. An error when it could not be done: the place stays.
    /// A computer that no longer lets the key in has had it taken out by its own person already.
    pub(super) async fn unpair(&self, root: &Path, s: &Server) -> Result<()> {
        let Some(p) = &s.paired else { return Ok(()) };
        self.forget_relays(root, s).await;
        let done = match unpair::command(&p.os, &p.tag) {
            Some(command) => self.unpair_ssh(root, s, command).await,
            None => Ok(()),
        };
        if done.is_ok() {
            self.leave_relay(root, s).await;
        }
        done
    }

    async fn unpair_ssh(&self, root: &Path, s: &Server, command: String) -> Result<()> {
        let mut args = ssh::base_args(s, &known_hosts(root));
        args.push(command);
        match self
            .remote
            .run(&args, &[], Duration::from_secs(20), &|_| {})
            .await
        {
            Ok(x) if x.code == Some(0) => Ok(()),
            Ok(x) if x.code == Some(255) && x.stderr.contains(unpair::KEY_REFUSED) => Ok(()),
            _ => {
                self.tell(&s.id, "failed");
                Err(gone(SEARCH))
            }
        }
    }
}
