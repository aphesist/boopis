//! A link to a set-up server's gateway: a ticket minted over SSH as the service user for this one dial, the forward found or
//! opened, then the socket on 127.0.0.1. The ticket lives in a [`Ticket`] and nowhere else: not logged, stored or returned.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use async_trait::async_trait;

use super::args::{forward_args, tickets_args};
use super::ticket::{REQUEST, Reading};
use super::{Gateway, gone, uds};
use crate::endpoint::{Endpoint, EndpointKind};
use crate::error::Result;
use crate::gateway::link::GatewayConn;
use crate::hermes::attach::Ticket;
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

    /// What `tickets --serve` says over SSH as the service user, given `input` (a request, or none for the gateway's hello only).
    async fn tickets(&self, server: &Server, hosts: &Path, input: &[u8]) -> Result<Reading> {
        let reading = Mutex::new(Reading::default());
        let on_line = |text: &str| {
            reading
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .line(text);
        };
        let exit = self
            .remote
            .run(&tickets_args(server, hosts), input, TICKET_WAIT, &on_line)
            .await
            .map_err(|e| gone(&e))?;
        let got = reading.into_inner().unwrap_or_else(PoisonError::into_inner);
        if got.unusable {
            return Err(gone("the gateway is not ready"));
        }
        if exit.code != Some(0) {
            return Err(gone(reason(&exit.stderr, exit.code)));
        }
        Ok(got)
    }

    /// Where the gateway listens, with no ticket asked for.
    async fn probe(&self, server: &Server, hosts: &Path) -> Result<Gateway> {
        let got = self.tickets(server, hosts, &[]).await?;
        got.gateway().ok_or_else(|| gone("no gateway answered"))
    }

    /// One ticket for the one dial, and where the gateway listens now.
    async fn mint(&self, server: &Server, hosts: &Path) -> Result<(Gateway, Ticket)> {
        let got = self.tickets(server, hosts, REQUEST).await?;
        got.done().ok_or_else(|| gone("no ticket was given"))
    }

    /// The forward's socket to `gateway`, opened if it is not there.
    async fn forwarded(
        &self,
        id: &str,
        server: &Server,
        hosts: &Path,
        gateway: Gateway,
    ) -> Result<(PathBuf, Option<u32>)> {
        self.tunnels
            .ensure(id, gateway, |sock| {
                forward_args(server, hosts, sock, &gateway)
            })
            .await
    }

    /// Dial the gateway of the set-up server `id`: the forward is up and proven before a ticket is asked for, and the ticket
    /// goes only into its socket. A host key that changed or a key refused parks the link (`hx.places.refused`).
    #[allow(clippy::missing_errors_doc)] // `hx.places.not_found` for a server that is not set up
    pub async fn tunnel_dial(&self, root: &Path, id: &str) -> Result<GatewayConn> {
        let server = Self::tunnel_server(root, id)?;
        self.restore_keys(root).await;
        let hosts = known_hosts(root);
        let started = std::time::Instant::now();
        let known = self.tunnels.gateway_of(id).await;
        let gateway = match known {
            Some(g) => g,
            None => self.probe(&server, &hosts).await?,
        };
        let mut fwd = self.forwarded(id, &server, &hosts, gateway).await?;
        let (now, ticket) = self.mint(&server, &hosts).await?;
        if now != gateway {
            // the gateway moved since the forward was made: a forward to where it is now, and the ticket goes there
            fwd = self.forwarded(id, &server, &hosts, now).await?;
        }
        let limits = &self.tunnels.limits;
        let (sock, pid) = fwd;
        let mut conn = uds::dial(
            &sock,
            pid,
            &ticket,
            limits.max_inbound_frame,
            limits.cli_timeout,
        )
        .await?;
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
