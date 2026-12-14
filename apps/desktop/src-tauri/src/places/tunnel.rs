//! The tunnel to a set-up server's gateway (spec 2c): `ssh -L` from a free loopback port here to the gateway's loopback port.
//! Started when a link dials, let go on remove, on a new setup and at exit; the hub's backoff redials it.

mod args;
mod dial;
mod proc;
mod roster;
mod ticket;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde_json::Value;

pub use args::{HERMES, config_args, forward_args, tickets_args};
pub use dial::Tunneled;
pub use proc::{Forwarder, Open, OpenSshForward};
pub use ticket::{Gateway, REQUEST, Reading};

use crate::config::Limits;
use crate::error::{Error, Result, kept};

/// How long a forward is waited for when it is let go.
pub const STOP_WAIT: Duration = Duration::from_secs(3);
/// How long the roster of a server is reused.
const ROSTER_FRESH: Duration = Duration::from_secs(30);

struct Live {
    gateway: Gateway,
    local: u16,
    open: Box<dyn Open>,
}

type Slot = Arc<tokio::sync::Mutex<Option<Live>>>;

/// The forwards of this process, one per server, and the rosters read through them.
pub struct Tunnels {
    fwd: Arc<dyn Forwarder>,
    limits: Limits,
    slots: Mutex<HashMap<String, Slot>>,
    rosters: Mutex<HashMap<String, (Instant, Value)>>,
}

impl Tunnels {
    /// Over `fwd`, dialling under `limits`.
    #[must_use]
    pub fn new(fwd: Arc<dyn Forwarder>, limits: Limits) -> Self {
        Self {
            fwd,
            limits,
            slots: Mutex::default(),
            rosters: Mutex::default(),
        }
    }

    fn slot(&self, id: &str) -> Slot {
        let mut slots = self.slots.lock().unwrap_or_else(PoisonError::into_inner);
        slots.entry(id.to_owned()).or_default().clone()
    }

    /// The local port that leads to `gateway` on `id`: the forward while it lives and leads there, else a new one.
    /// `args` builds the `ssh` arguments for a port.
    #[allow(clippy::missing_errors_doc)] // `hx.places.unreachable`, the reason kept for Diagnostics
    pub async fn ensure(
        &self,
        id: &str,
        gateway: Gateway,
        args: impl Fn(u16) -> Vec<String> + Send,
    ) -> Result<u16> {
        let slot = self.slot(id);
        let mut live = slot.lock().await;
        if let Some(l) = live.as_mut()
            && l.gateway == gateway
            && l.open.alive()
        {
            return Ok(l.local);
        }
        if let Some(old) = live.take() {
            old.open.close(STOP_WAIT).await;
        }
        let local = free_port().map_err(|e| gone(&format!("no free port: {e}")))?;
        let open = self
            .fwd
            .open(&args(local), local)
            .await
            .map_err(|why| gone(&why))?;
        *live = Some(Live {
            gateway,
            local,
            open,
        });
        Ok(local)
    }

    /// Let go of the forward of `id` and of what was read through it, waiting at most [`STOP_WAIT`] for it.
    pub async fn stop(&self, id: &str) {
        self.rosters
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(id);
        let slot = self
            .slots
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(id);
        if let Some(slot) = slot {
            let old = slot.lock().await.take();
            if let Some(old) = old {
                old.open.close(STOP_WAIT).await;
            }
        }
    }

    /// Let go of every forward, together, within `wait` in all.
    pub async fn stop_all(&self, wait: Duration) {
        let ids: Vec<String> = self
            .slots
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .keys()
            .cloned()
            .collect();
        let all = futures_util::future::join_all(ids.iter().map(|id| self.stop(id)));
        let _ = tokio::time::timeout(wait, all).await;
    }

    /// Whether `id` has a forward now.
    pub async fn is_open(&self, id: &str) -> bool {
        let slot = self
            .slots
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(id)
            .cloned();
        match slot {
            Some(s) => s.lock().await.as_mut().is_some_and(|l| l.open.alive()),
            None => false,
        }
    }
}

/// A port of 127.0.0.1 nobody holds now.
fn free_port() -> std::io::Result<u16> {
    Ok(std::net::TcpListener::bind(("127.0.0.1", 0))?
        .local_addr()?
        .port())
}

/// The server could not be reached: the sentence for the person, the raw reason for Diagnostics.
pub(super) fn gone(why: &str) -> Error {
    use crate::places::ssh::CHANGED;
    let (code, say) = match why {
        CHANGED | "The server refused the key." => ("hx.places.refused", why),
        _ => ("hx.places.unreachable", crate::gateway::remote::UNREACHABLE),
    };
    kept(Error::Bots(code, say.to_owned()), why)
}

#[cfg(test)]
mod tests;
