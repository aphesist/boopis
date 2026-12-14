//! The tunnel to a set-up server's gateway (spec 2c): `ssh -L` from a socket in a private folder here to the gateway's loopback port.
//! Started when a link dials, let go on remove, on a new setup and at exit; the hub's backoff redials it.

mod args;
mod dial;
mod dir;
mod proc;
mod roster;
mod ticket;
mod uds;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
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
    sock: PathBuf,
    open: Box<dyn Open>,
    /// Removed with the forward, after it is closed.
    _dir: dir::PrivateDir,
}

type Slot = Arc<tokio::sync::Mutex<Option<Live>>>;

/// The forwards of this process, one per server, and the rosters read through them.
pub struct Tunnels {
    fwd: Arc<dyn Forwarder>,
    limits: Limits,
    slots: Mutex<HashMap<String, Slot>>,
    rosters: Mutex<HashMap<String, (Instant, Value)>>,
    /// The app is quitting: no forward is opened any more.
    closing: AtomicBool,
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
            closing: AtomicBool::new(false),
        }
    }

    fn slot(&self, id: &str) -> Slot {
        let mut slots = self.slots.lock().unwrap_or_else(PoisonError::into_inner);
        slots.entry(id.to_owned()).or_default().clone()
    }

    /// The gateway the live forward of `id` leads to, when it lives.
    pub async fn gateway_of(&self, id: &str) -> Option<Gateway> {
        let slot = self.slots.lock().ok()?.get(id).cloned()?;
        let mut live = slot.lock().await;
        let l = live.as_mut()?;
        l.open.alive().then_some(l.gateway)
    }

    /// The socket that leads to `gateway` on `id`, and the process that listens on it: the forward while it lives and leads there, else a new one. `args` builds
    /// the `ssh` arguments for a socket path.
    #[allow(clippy::missing_errors_doc)] // `hx.places.unreachable`, the reason kept for Diagnostics
    pub async fn ensure(
        &self,
        id: &str,
        gateway: Gateway,
        args: impl Fn(&std::path::Path) -> Vec<String> + Send,
    ) -> Result<(PathBuf, Option<u32>)> {
        let slot = self.slot(id);
        let mut live = slot.lock().await;
        let listed = self
            .slots
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(id)
            .is_some_and(|s| Arc::ptr_eq(s, &slot));
        if self.closing.load(Ordering::SeqCst) || !listed {
            return Err(gone("the server was let go or the app is quitting"));
        }
        if let Some(l) = live.as_mut()
            && l.gateway == gateway
            && l.open.alive()
        {
            return Ok((l.sock.clone(), l.open.pid()));
        }
        if let Some(old) = live.take() {
            old.open.close(STOP_WAIT).await;
        }
        let dir = dir::PrivateDir::new().map_err(|e| gone(&format!("no private folder: {e}")))?;
        let sock = dir.socket();
        let open = self
            .fwd
            .open(&args(&sock), &sock)
            .await
            .map_err(|why| gone(&why))?;
        if self.closing.load(Ordering::SeqCst) {
            open.close(STOP_WAIT).await;
            return Err(gone("the app is quitting"));
        }
        let pid = open.pid();
        *live = Some(Live {
            gateway,
            sock: sock.clone(),
            open,
            _dir: dir,
        });
        Ok((sock, pid))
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

    /// Let go of every forward, together, within `wait` in all; none is opened afterwards.
    pub async fn stop_all(&self, wait: Duration) {
        self.closing.store(true, Ordering::SeqCst);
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
