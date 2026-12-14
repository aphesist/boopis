//! A link to a set-up server's gateway: a ticket minted over SSH as the service user for this one dial, the forward found or
//! opened, then the socket on 127.0.0.1. The ticket lives in a [`Ticket`] and nowhere else: not logged, stored or returned.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use async_trait::async_trait;

use super::args::{forward_args, tickets_args};
use super::ticket::{REQUEST, Reading};
use super::{Gateway, gone};
use crate::endpoint::{Endpoint, EndpointKind};
use crate::error::Result;
use crate::gateway::link::GatewayConn;
use crate::gateway::ws;
use crate::hermes::attach::{Dial, EndpointInfo, Ticket};
use crate::places::ssh::reason;
use crate::places::{Places, Record, Server, known_hosts, not_found};

/// How long the ticket's `ssh` may take.
const TICKET_WAIT: Duration = Duration::from_secs(30);

/// The gateway of a set-up server as an endpoint for a hub: every connect is a new ticket.
pub struct Tunneled {
    places: Arc<Places>,
    root: PathBuf,
    id: String,
}

impl Tunneled {
    /// The server `id` of the record under `root`.
    #[must_use]
    pub fn new(places: Arc<Places>, root: &Path, id: &str) -> Self {
        Self {
            places,
            root: root.to_owned(),
            id: id.to_owned(),
        }
    }
}

#[async_trait]
impl Endpoint for Tunneled {
    fn kind(&self) -> EndpointKind {
        EndpointKind::Remote
    }

    async fn connect(&self) -> Result<GatewayConn> {
        self.places.tunnel_dial(&self.root, &self.id).await
    }
}

impl Places {
    /// The server `id` when boopis set it up, and its host key is trusted: the one a tunnel may open.
    pub(in crate::places) fn tunnel_server(root: &Path, id: &str) -> Result<Server> {
        Record::load(root)
            .server(id)
            .filter(|s| s.set_up.is_some() && !s.trusted.is_empty())
            .cloned()
            .ok_or_else(not_found)
    }

    /// One ticket and where the gateway listens, from `tickets --serve` run over SSH as the service user.
    async fn mint(&self, server: &Server, hosts: &Path) -> Result<(Gateway, Ticket)> {
        let reading = Mutex::new(Reading::default());
        let on_line = |text: &str| {
            reading
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .line(text);
        };
        let args = tickets_args(server, hosts);
        let exit = self
            .remote
            .run(&args, REQUEST, TICKET_WAIT, &on_line)
            .await
            .map_err(|e| gone(&e))?;
        let got = reading.into_inner().unwrap_or_else(PoisonError::into_inner);
        let unusable = got.unusable;
        got.done().ok_or_else(|| {
            if unusable {
                gone("the gateway is not ready")
            } else {
                gone(reason(&exit.stderr, exit.code))
            }
        })
    }

    /// Dial the gateway of the set-up server `id` through its forward, with a ticket of its own. A host key that changed or
    /// a key refused is `hx.places.refused` (the link parks), anything else `hx.places.unreachable`.
    #[allow(clippy::missing_errors_doc)] // `hx.places.not_found` for a server that is not set up
    pub async fn tunnel_dial(&self, root: &Path, id: &str) -> Result<GatewayConn> {
        let server = Self::tunnel_server(root, id)?;
        self.restore_keys(root).await;
        let hosts = known_hosts(root);
        let started = std::time::Instant::now();
        let (gateway, ticket) = self.mint(&server, &hosts).await?;
        let local = self
            .tunnels
            .ensure(id, gateway, |port| {
                forward_args(&server, &hosts, port, &gateway)
            })
            .await?;
        let url = url::Url::parse(&format!("ws://127.0.0.1:{local}/api/ws"))
            .map_err(|e| gone(&e.to_string()))?;
        let dial = Dial {
            url,
            subprotocols: ticket.subprotocols(),
            endpoint: EndpointInfo::default(),
            remote: None,
        };
        let limits = &self.tunnels.limits;
        let mut conn = ws::dial(&dial, limits.max_inbound_frame, limits.cli_timeout).await?;
        conn.attach = started.elapsed();
        Ok(conn)
    }

    /// The same, with other forwards (tests).
    #[must_use]
    pub fn with_tunnels(mut self, tunnels: Arc<super::Tunnels>) -> Self {
        self.tunnels = tunnels;
        self
    }

    /// The plugin this app carries, so a server's copy can be compared with it.
    pub fn set_plugin_dir(&self, dir: Option<PathBuf>) {
        if let Some(dir) = dir {
            let _ = self.bundle.set(dir);
        }
    }

    /// The version of the plugin this app carries.
    #[must_use]
    pub fn wanted(&self) -> Option<String> {
        self.bundle
            .get()
            .and_then(|d| crate::setup::install::plugin_version(d))
    }

    /// The endpoint of the set-up server `id`, when it is one.
    #[must_use]
    pub fn tunnel_endpoint(self: &Arc<Self>, root: &Path, id: &str) -> Option<Arc<dyn Endpoint>> {
        Self::tunnel_server(root, id).ok()?;
        if crate::places::engine::is_local_profile(root, id) {
            return None;
        }
        Some(Arc::new(Tunneled::new(Arc::clone(self), root, id)))
    }

    /// Let go of the forward of `id` (a server removed, or set up again).
    pub async fn tunnel_stop(&self, id: &str) {
        self.tunnels.stop(id).await;
    }

    /// Let go of every forward when the app exits, waiting at most `wait` in all.
    pub async fn shutdown(&self, wait: Duration) {
        self.tunnels.stop_all(wait).await;
    }
}
