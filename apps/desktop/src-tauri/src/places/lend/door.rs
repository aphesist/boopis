//! The pairing's hooks into the lend screen, one per connection.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use tokio_util::sync::CancellationToken;

use super::{Lend, MAX_PEERS, Peer, keys, load, lock, os, save};
use crate::places::pair::{Host, Offer, RelayOffer};
use crate::places::yours::relay::table::Table;

/// What one connection does on the lend screen; `off` is the lend being turned off, after which no key goes in.
pub(super) struct Door {
    lend: Lend,
    off: CancellationToken,
    shown: AtomicBool,
}

impl Door {
    pub(super) const fn new(lend: Lend, off: CancellationToken) -> Self {
        Self {
            lend,
            off,
            shown: AtomicBool::new(false),
        }
    }

    /// Whether this connection put a code on the screen.
    pub(super) fn showed(&self) -> bool {
        self.shown.load(Ordering::SeqCst)
    }
}

#[async_trait]
impl Host for Door {
    async fn shown(&self, peer: &str, code: &str) {
        let mut s = lock(&self.lend.0.shared);
        s.peer = Some(peer.to_owned());
        s.code = Some(code.to_owned());
        s.answer = None;
        self.shown.store(true, Ordering::SeqCst);
    }

    async fn approved(&self, peer: &str, within: Duration) -> bool {
        let shared = &self.lend.0.shared;
        let end = tokio::time::Instant::now() + within;
        lock(shared).peer = Some(peer.to_owned());
        loop {
            let waiting = self.lend.0.changed.notified();
            tokio::pin!(waiting);
            waiting.as_mut().enable();
            let said = lock(shared).answer.take();
            if let Some(a) = said {
                lock(shared).peer = None;
                return a;
            }
            if tokio::time::timeout_at(end, waiting).await.is_err() {
                lock(shared).peer = None;
                return false;
            }
        }
    }

    async fn offer(&self, local: std::net::IpAddr) -> std::result::Result<Offer, String> {
        let e = &self.lend.0.env;
        let keys = self
            .lend
            .0
            .ssh
            .scan("127.0.0.1", e.ssh_port)
            .await
            .map(|t| super::super::parse_scan(&t))
            .unwrap_or_default();
        let adapter = self.lend.adapter_with_gateway().await;
        let root = lock(&self.lend.0.root).clone();
        let relay = self
            .lend
            .0
            .relay
            .ensure(&root)
            .await
            .map(|(fp, port)| RelayOffer { fp, port });
        Ok(Offer {
            relay,
            name: self.lend.who().0,
            user: self.lend.who().1,
            os: os::word(e.os).to_owned(),
            port: e.ssh_port,
            addresses: vec![local.to_string()],
            host_keys: keys
                .iter()
                .map(|k| format!("{} {}", k.kind, k.blob))
                .collect(),
            mac: adapter.as_ref().map(|a| a.mac.clone()),
            gateway: adapter.as_ref().and_then(|a| a.gateway.clone()),
            broadcast: adapter.and_then(|a| a.broadcast).map(|b| b.to_string()),
        })
    }

    async fn authorize(
        &self,
        peer: &str,
        key: &(String, String),
        relay: Option<&str>,
    ) -> std::result::Result<(), String> {
        let root = lock(&self.lend.0.root).clone();
        let mut saved = load(&root);
        if saved.peers.len() >= MAX_PEERS {
            return Err("That is as many computers as boopis keeps.".to_owned());
        }
        {
            // a revoke takes this lock after it cancels: either the key is in before it looks, or it is not put in
            let _held = self.lend.0.keys.lock().await;
            if self.off.is_cancelled() {
                return Err("Lending is off.".to_owned());
            }
            self.lend.put(&key.0, &key.1).await?;
        }
        let tag = keys::tag_of(&key.1);
        if let Some(fp) = relay
            && let Err(e) = Table::at(&root).pin(&tag, fp)
        {
            // no pin, no pairing: the key just written goes out again
            let _ = self.lend.take(Some(&tag)).await;
            return Err(e);
        }
        saved.peers.retain(|p| p.tag != tag);
        saved.peers.push(Peer {
            tag,
            name: peer.to_owned(),
            at: super::super::now(),
        });
        save(&root, &saved).map_err(|e| e.to_string())
    }

    async fn revoke(&self, key: &(String, String)) {
        let root = lock(&self.lend.0.root).clone();
        let _ = self.lend.revoke(&root, &keys::tag_of(&key.1)).await;
    }
}
