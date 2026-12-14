//! The relay on an awake computer: it wakes a computer paired with the asker, for the asker. A request comes over TLS 1.3 from a
//! certificate given at a pairing, names one MAC, and gets the one fixed packet to this computer's own network, for an enrolled MAC.

use std::net::SocketAddr;
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::Semaphore;
use tokio_rustls::TlsAcceptor;
use tokio_util::sync::CancellationToken;

use super::id::{self, Id};
use super::pending::Pending;
use super::table::{Limiter, Table};
use crate::places::install::Os;
use crate::places::lend::adapter;
use crate::places::pair::wire::{self, mac_of};
use crate::places::yours::wake;

/// The port the relay listens on when it is free.
pub const PORT: u16 = 47078;
/// How long a connection has to finish its handshake; one that is slower is let go.
const HANDSHAKE: Duration = Duration::from_secs(3);
/// How long a whole connection may last.
const WHOLE: Duration = Duration::from_secs(10);
const AT_ONCE: usize = 8;
const FILE: &str = "relay-id.json";

/// What an asker may say. Anything else is not read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
pub enum Request {
    /// Send the packet for this MAC (it must have been enrolled).
    Wake {
        /// `aa:bb:cc:dd:ee:ff`.
        mac: String,
    },
    /// This MAC is one of the computers paired with the asker.
    Enroll {
        /// `aa:bb:cc:dd:ee:ff`.
        mac: String,
    },
    /// This MAC is no longer paired with the asker.
    Forget {
        /// `aa:bb:cc:dd:ee:ff`.
        mac: String,
    },
    /// The asker is no longer paired with this computer: its certificate is unpinned, with what it enrolled.
    Leave {},
}

/// The answer: `ok`, or why not (`unpaired`, `busy`, `unknown`, `malformed`, `failed`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reply {
    /// It was done.
    pub ok: bool,
    /// Why not.
    #[serde(default)]
    pub why: Option<String>,
}

impl Reply {
    const OK: Self = Self {
        ok: true,
        why: None,
    };

    fn no(why: &str) -> Self {
        Self {
            ok: false,
            why: Some(why.to_owned()),
        }
    }
}

/// How the packet goes out of the relay's computer.
#[async_trait]
pub trait Wake: Send + Sync {
    /// Send the magic packet for `mac`.
    async fn send(&self, mac: &[u8; 6]) -> Result<(), String>;
}

/// The system's: a broadcast to the port 9 of this computer's own network.
pub struct Own;

#[async_trait]
impl Wake for Own {
    async fn send(&self, mac: &[u8; 6]) -> Result<(), String> {
        let bc = adapter::read(Os::here())
            .await
            .and_then(|a| a.broadcast)
            .ok_or("This computer has no network to send it to.")?;
        wake::send_to(mac, SocketAddr::new(bc.into(), wake::PORT)).await
    }
}

#[cfg(test)]
/// A fixed place to send to (the tests').
pub struct To(pub SocketAddr);

#[cfg(test)]
#[async_trait]
impl Wake for To {
    async fn send(&self, mac: &[u8; 6]) -> Result<(), String> {
        wake::send_to(mac, self.0).await
    }
}

/// What a wake needs of this computer; the tests' are not the system's.
pub struct Env {
    /// Where the relay listens.
    pub bind: SocketAddr,
    /// How its packet goes out.
    pub waker: Arc<dyn Wake>,
    /// How long a woken computer is waited for, and how often it is looked at.
    pub poll: (Duration, Duration),
}

impl Env {
    /// This computer, as it is.
    #[must_use]
    pub fn system() -> Self {
        Self {
            bind: SocketAddr::from(([0, 0, 0, 0], PORT)),
            waker: Arc::new(Own),
            poll: (wake::WAIT, wake::EVERY),
        }
    }
}

struct Live {
    port: u16,
    cancel: CancellationToken,
}

/// The relay of this computer.
pub struct Relay {
    env: Mutex<Arc<Env>>,
    limiter: Mutex<Limiter>,
    live: Mutex<Option<Live>>,
}

impl std::fmt::Debug for Relay {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Relay").finish_non_exhaustive()
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// This computer's relay certificate, kept under the engine's `root`.
#[allow(clippy::missing_errors_doc)] // The file or the certificate could not be made.
pub fn identity(root: &Path) -> Result<Id, String> {
    Id::load_or_make(&root.join("boopis").join(FILE))
}

impl Relay {
    /// A relay over `env`.
    #[must_use]
    pub fn new(env: Env) -> Self {
        Self {
            env: Mutex::new(Arc::new(env)),
            limiter: Mutex::default(),
            live: Mutex::new(None),
        }
    }

    /// Another environment (the tests'); a listener already going keeps the one it started with.
    pub fn set_env(&self, env: Env) {
        *lock(&self.env) = Arc::new(env);
    }

    /// The environment now.
    #[must_use]
    pub fn env(&self) -> Arc<Env> {
        lock(&self.env).clone()
    }

    /// Answer one request from the certificate `fp`, at `now` (milliseconds).
    pub async fn handle(&self, table: &Table, fp: &[u8; 32], req: Request, now: u64) -> Reply {
        let who = id::hex(fp);
        lock(&self.limiter).retain_askers(&table.fps(), now);
        if !table.has(fp) {
            return Reply::no("unpaired");
        }
        if req == (Request::Leave {}) {
            table.unpin_fp(fp);
            lock(&self.limiter).retain_askers(&table.fps(), now);
            return Reply::OK;
        }
        let (Request::Wake { mac } | Request::Enroll { mac } | Request::Forget { mac }) = &req
        else {
            return Reply::no("malformed");
        };
        let Some(bytes) = mac_of(mac).and_then(|m| wake::mac_bytes(&m)) else {
            return Reply::no("malformed");
        };
        let mac = wake::colon(bytes);
        match req {
            Request::Wake { .. } => {
                // an unknown MAC sends nothing and counts for nothing: the enroll that follows may wake at once
                if !table.allows(fp, &mac) {
                    return Reply::no("unknown");
                }
                if lock(&self.limiter).wake(&who, &mac, now).is_err() {
                    return Reply::no("busy");
                }
                if let Ok(()) = self.env().waker.send(&bytes).await {
                    Reply::OK
                } else {
                    lock(&self.limiter).release(&who, &mac, now);
                    Reply::no("failed")
                }
            }
            Request::Leave {} => Reply::no("malformed"),
            Request::Enroll { .. } | Request::Forget { .. } => {
                if lock(&self.limiter).edit(&who, now).is_err() {
                    return Reply::no("busy");
                }
                if matches!(req, Request::Forget { .. }) {
                    table.forget(fp, &mac);
                    Reply::OK
                } else if table.enroll(fp, &mac) {
                    Reply::OK
                } else {
                    Reply::no("refused")
                }
            }
        }
    }

    /// Listen (once) for the computers paired with this one, and say how to reach the relay: its certificate's fingerprint and port.
    /// `None` when it cannot listen.
    pub async fn ensure(self: &Arc<Self>, root: &Path) -> Option<(String, u16)> {
        let id = identity(root).ok()?;
        let hex = id.hex();
        if let Some(l) = lock(&self.live).as_ref() {
            return Some((hex, l.port));
        }
        let bind = self.env().bind;
        let listener = match TcpListener::bind(bind).await {
            Ok(l) => l,
            Err(_) => TcpListener::bind(SocketAddr::new(bind.ip(), 0))
                .await
                .ok()?,
        };
        let port = listener.local_addr().ok()?.port();
        let table = Table::at(root);
        let seen = table.clone();
        let cfg = super::id::server_config(&id, Arc::new(move |f| seen.has(f))).ok()?;
        let cancel = CancellationToken::new();
        {
            let mut live = lock(&self.live);
            if let Some(l) = live.as_ref() {
                return Some((hex, l.port));
            }
            *live = Some(Live {
                port,
                cancel: cancel.clone(),
            });
        }
        tokio::spawn(Arc::clone(self).serve(listener, cfg, table, cancel));
        Some((hex, port))
    }

    /// Whether it is listening now.
    #[must_use]
    pub fn listening(&self) -> bool {
        lock(&self.live).is_some()
    }

    /// Stop listening.
    pub fn stop(&self) {
        if let Some(l) = lock(&self.live).take() {
            l.cancel.cancel();
        }
    }

    async fn serve(
        self: Arc<Self>,
        listener: TcpListener,
        cfg: Arc<rustls::ServerConfig>,
        table: Table,
        cancel: CancellationToken,
    ) {
        let room = Arc::new(Semaphore::new(AT_ONCE));
        let pending = Pending::default();
        loop {
            let (tcp, from) = tokio::select! {
                () = cancel.cancelled() => break,
                r = listener.accept() => {
                    let Ok(got) = r else {
                        tokio::time::sleep(Duration::from_millis(250)).await;
                        continue;
                    };
                    got
                },
            };
            // a source with its share of handshakes going, or no seat left, is let go at once
            let Some(seat) = pending.take(from.ip().to_canonical()) else {
                continue;
            };
            let Ok(permit) = room.clone().try_acquire_owned() else {
                continue;
            };
            let (me, cfg, table, cancel) =
                (self.clone(), cfg.clone(), table.clone(), cancel.clone());
            tokio::spawn(async move {
                tokio::select! {
                    () = cancel.cancelled() => {}
                    _ = tokio::time::timeout(WHOLE, me.one(tcp, cfg, &table, seat)) => {}
                }
                drop(permit);
            });
        }
    }

    async fn one(
        &self,
        tcp: tokio::net::TcpStream,
        cfg: Arc<rustls::ServerConfig>,
        table: &Table,
        seat: super::pending::Seat,
    ) {
        let shaken = tokio::time::timeout(HANDSHAKE, TlsAcceptor::from(cfg).accept(tcp)).await;
        drop(seat);
        let Ok(Ok(mut s)) = shaken else {
            return;
        };
        let Some(fp) = s
            .get_ref()
            .1
            .peer_certificates()
            .and_then(<[_]>::first)
            .map(|c| crate::places::pair::tls::fingerprint(c.as_ref()))
        else {
            return;
        };
        let reply = match wire::read_json::<_, Request>(&mut s).await {
            Ok(req) => self.handle(table, &fp, req, boopis_hostops::now_ms()).await,
            Err(_) => Reply::no("malformed"),
        };
        let _ = wire::write_json(&mut s, &reply).await;
        let _ = tokio::io::AsyncWriteExt::shutdown(&mut s).await;
    }
}
