//! The endpoint abstraction (ADR-0018): how the host reaches *a* gateway. The proxy and the UI never know which kind
//! they talk to. `Local` (this computer's engine) and `Remote` (a server you rent: its address and access key, `wss`, the
//! certificate checked, `gateway/remote.rs`) are implemented; `Cloud` is a typed variant that answers
//! `hx.engine.unavailable` ("not yet supported").

use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use async_trait::async_trait;
use serde::Serialize;
use specta::Type;

use crate::config::Limits;
use crate::error::{Error, Result};
use crate::gateway::link::GatewayConn;
use crate::gateway::remote::{self, AccessKey, Origin, Trust};
use crate::gateway::remote::{Http, Tls};
use crate::gateway::ws;
use crate::hermes::{Dial, Supervisor};

/// Which kind of endpoint (for status displays; the proxy does not branch on it).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum EndpointKind {
    /// The Hermes on this machine: `ensure` and `attach`.
    Local,
    /// A home on another machine: a URL and a device token.
    Remote,
    /// A cloud session: a control plane and a session.
    Cloud,
}

/// A way to reach a gateway.
#[async_trait]
pub trait Endpoint: Send + Sync {
    /// Which kind this is.
    fn kind(&self) -> EndpointKind;

    /// Open a link to the gateway (a fresh ticket each call) and return it.
    async fn connect(&self) -> Result<GatewayConn>;
}

/// The endpoint a profile uses. A server's access key lives in the secret store, never in settings; this value carries it only
/// while a connection is made, as an [`AccessKey`](crate::gateway::remote::AccessKey), which never prints.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EndpointConfig {
    /// This machine's Hermes, for a profile (`None` is the active, default one).
    Local {
        /// The Hermes profile.
        profile: Option<String>,
    },
    /// The engine of a server you rent.
    Remote {
        /// Its address.
        origin: Origin,
        /// Its access key.
        key: AccessKey,
    },
    /// A cloud session (`docs/CLOUD.md`).
    Cloud {
        /// The control plane's URL.
        control_plane: String,
        /// The session id.
        session: String,
    },
}

impl EndpointConfig {
    /// Build the endpoint. `Local` needs the supervisor.
    ///
    /// # Errors
    /// `InvalidInput` for a bad profile name.
    pub fn build(self, supervisor: &Arc<Supervisor>, limits: &Limits) -> Result<Arc<dyn Endpoint>> {
        Ok(match self {
            Self::Local { profile } => {
                let home = supervisor.environment().profile_home(profile.as_deref())?;
                Arc::new(Local {
                    supervisor: supervisor.clone(),
                    home,
                    limits: limits.clone(),
                })
            }
            Self::Remote { origin, key } => Arc::new(Remote::new(origin, key, limits.clone())?),
            Self::Cloud {
                control_plane,
                session,
            } => Arc::new(Cloud {
                control_plane,
                session,
            }),
        })
    }
}

/// The Hermes on this machine.
pub struct Local {
    supervisor: Arc<Supervisor>,
    home: PathBuf,
    limits: Limits,
}

impl Local {
    /// The Hermes of `home` on this machine.
    #[must_use]
    pub fn new(supervisor: Arc<Supervisor>, home: PathBuf, limits: Limits) -> Self {
        Self {
            supervisor,
            home,
            limits,
        }
    }
}

#[async_trait]
impl Endpoint for Local {
    fn kind(&self) -> EndpointKind {
        EndpointKind::Local
    }

    async fn connect(&self) -> Result<GatewayConn> {
        let started = Instant::now();
        self.supervisor.ensure_if_needed(&self.home).await?;
        let dial = self.supervisor.attach(&self.home).await?;
        let mut conn = ws::dial(
            &dial,
            self.limits.max_inbound_frame,
            self.limits.cli_timeout,
        )
        .await?;
        conn.attach = started.elapsed();
        Ok(conn)
    }
}

/// Where the app's own links wait before they dial. It is closed while the host puts this app's code in place for the
/// gateway (`setup::update`): a link that dialed in between would start a gateway on the code being replaced. Open
/// otherwise, and opened again however the update ends ([`Closed`] opens it when dropped).
#[derive(Clone, Debug)]
pub struct Gate(Arc<tokio::sync::watch::Sender<usize>>);

impl Default for Gate {
    fn default() -> Self {
        Self(Arc::new(tokio::sync::watch::channel(0).0))
    }
}

impl Gate {
    /// Close the gate until the returned guard is dropped.
    #[must_use]
    pub fn close(&self) -> Closed {
        self.0.send_modify(|held| *held += 1);
        Closed(self.clone())
    }

    /// Whether links may dial now.
    #[must_use]
    pub fn is_open(&self) -> bool {
        *self.0.borrow() == 0
    }

    /// Wait until links may dial.
    pub async fn wait(&self) {
        let mut rx = self.0.subscribe();
        // The sender lives in `self`, so the channel cannot close while this waits.
        let _ = rx.wait_for(|held| *held == 0).await;
    }
}

/// The gate held closed; dropping this opens it again.
#[derive(Debug)]
pub struct Closed(Gate);

impl Closed {
    /// The gate this holds closed.
    #[must_use]
    pub fn gate(&self) -> &Gate {
        &self.0
    }
}

impl Drop for Closed {
    fn drop(&mut self) {
        self.0.0.send_modify(|held| *held = held.saturating_sub(1));
    }
}

/// An endpoint whose links wait at a [`Gate`] before they dial.
pub struct Gated {
    inner: Arc<dyn Endpoint>,
    gate: Gate,
}

impl Gated {
    /// `inner`, waiting at `gate`.
    #[must_use]
    pub fn new(inner: Arc<dyn Endpoint>, gate: Gate) -> Self {
        Self { inner, gate }
    }
}

#[async_trait]
impl Endpoint for Gated {
    fn kind(&self) -> EndpointKind {
        self.inner.kind()
    }

    async fn connect(&self) -> Result<GatewayConn> {
        self.gate.wait().await;
        self.inner.connect().await
    }
}

/// The engine of a server you rent: asked for a fresh single-use ticket with the access key on every dial, then dialled over
/// `wss` with the certificate checked. The ticket is never kept and never used twice.
pub struct Remote {
    origin: Origin,
    key: AccessKey,
    trust: Trust,
    wire: Arc<dyn Http>,
    limits: Limits,
}

impl Remote {
    /// The server at `origin`, checked by the system's certificate verifier (`Unavailable` when it cannot start).
    pub fn new(origin: Origin, key: AccessKey, limits: Limits) -> Result<Self> {
        let trust = Trust::platform()?;
        let wire = Arc::new(Tls::new(limits.cli_timeout, trust.http_config()));
        Ok(Self::with(origin, key, trust, wire, limits))
    }

    /// As [`Self::new`], with the trust and the way out given (tests).
    #[must_use]
    pub fn with(
        origin: Origin,
        key: AccessKey,
        trust: Trust,
        wire: Arc<dyn Http>,
        limits: Limits,
    ) -> Self {
        Self {
            origin,
            key,
            trust,
            wire,
            limits,
        }
    }
}

impl fmt::Debug for Remote {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Remote")
            .field("origin", &self.origin.to_string())
            .finish_non_exhaustive()
    }
}

#[async_trait]
impl Endpoint for Remote {
    fn kind(&self) -> EndpointKind {
        EndpointKind::Remote
    }

    async fn connect(&self) -> Result<GatewayConn> {
        let started = Instant::now();
        let (wire, origin, key) = (self.wire.clone(), self.origin.clone(), self.key.clone());
        let ticket =
            tokio::task::spawn_blocking(move || remote::mint_ticket(wire.as_ref(), &origin, &key))
                .await
                .map_err(|e| crate::error::joined(&e))??;
        let dial = Dial::remote(&self.origin, &ticket, self.trust.clone())?;
        let mut conn = ws::dial(
            &dial,
            self.limits.max_inbound_frame,
            self.limits.cli_timeout,
        )
        .await?;
        conn.attach = started.elapsed();
        Ok(conn)
    }
}

/// A cloud session. Not yet supported.
#[derive(Debug)]
pub struct Cloud {
    control_plane: String,
    session: String,
}

#[async_trait]
impl Endpoint for Cloud {
    fn kind(&self) -> EndpointKind {
        EndpointKind::Cloud
    }

    async fn connect(&self) -> Result<GatewayConn> {
        let _ = (&self.control_plane, &self.session);
        Err(Error::Unavailable(
            "cloud sessions are not yet supported".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hermes::Environment;

    fn supervisor() -> Arc<Supervisor> {
        let env = Environment {
            hermes_home: Some("/nonexistent-hermes".into()),
            ..Environment::default()
        };
        Arc::new(Supervisor::new(env, Limits::default()))
    }

    #[tokio::test]
    async fn a_server_builds_as_remote_and_a_cloud_session_is_unavailable() {
        let sup = supervisor();
        let remote = EndpointConfig::Remote {
            origin: Origin::parse("home.example").unwrap(),
            key: AccessKey::new("tok").unwrap(),
        }
        .build(&sup, &Limits::default())
        .unwrap();
        assert_eq!(remote.kind(), EndpointKind::Remote);
        let cloud = EndpointConfig::Cloud {
            control_plane: "https://cp.example".into(),
            session: "s1".into(),
        }
        .build(&sup, &Limits::default())
        .unwrap();
        assert_eq!(cloud.kind(), EndpointKind::Cloud);
        let err = cloud.connect().await.err().unwrap();
        assert_eq!(err.code(), "hx.engine.unavailable");
    }

    #[test]
    fn local_builds_for_a_valid_profile_only() {
        let sup = supervisor();
        let ok = EndpointConfig::Local {
            profile: Some("nina".into()),
        }
        .build(&sup, &Limits::default())
        .unwrap();
        assert_eq!(ok.kind(), EndpointKind::Local);
        assert!(
            EndpointConfig::Local {
                profile: Some("../x".into())
            }
            .build(&sup, &Limits::default())
            .is_err()
        );
    }

    #[test]
    fn a_remote_access_key_never_prints() {
        let c = EndpointConfig::Remote {
            origin: Origin::parse("https://h.example").unwrap(),
            key: AccessKey::new("s3cret-token").unwrap(),
        };
        assert!(!format!("{c:?}").contains("s3cret"));
    }

    #[tokio::test]
    async fn a_link_waits_at_a_closed_gate_and_dials_once_it_opens() {
        struct Counting(std::sync::atomic::AtomicU32);
        #[async_trait]
        impl Endpoint for Counting {
            fn kind(&self) -> EndpointKind {
                EndpointKind::Local
            }
            async fn connect(&self) -> Result<GatewayConn> {
                self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                Err(Error::Unavailable("counted".into()))
            }
        }
        let inner = Arc::new(Counting(std::sync::atomic::AtomicU32::new(0)));
        let gate = Gate::default();
        let gated = Arc::new(Gated::new(inner.clone(), gate.clone()));
        let closed = gate.close();
        assert!(!gate.is_open());
        let dial = tokio::spawn({
            let gated = gated.clone();
            async move { gated.connect().await.err().map(|e| e.to_string()) }
        });
        tokio::time::sleep(std::time::Duration::from_millis(30)).await;
        assert_eq!(
            inner.0.load(std::sync::atomic::Ordering::SeqCst),
            0,
            "nothing dials while it is closed"
        );
        drop(closed);
        assert!(dial.await.unwrap().unwrap().contains("counted"));
        assert_eq!(inner.0.load(std::sync::atomic::Ordering::SeqCst), 1);
        assert!(gate.is_open());
        let (one, two) = (gate.close(), gate.close());
        drop(one);
        assert!(!gate.is_open(), "the other still holds it");
        drop(two);
        assert!(gate.is_open());
        // a guard dropped on any path (an update that fails or panics) opens it too
        let again = gate.close();
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
            let _held = again;
            panic!("an update that panics");
        }))
        .unwrap_err();
        assert!(gate.is_open());
    }

    #[tokio::test]
    async fn local_without_hermes_is_unavailable() {
        let sup = supervisor();
        let local = EndpointConfig::Local { profile: None }
            .build(&sup, &Limits::default())
            .unwrap();
        let err = local.connect().await.err().unwrap();
        assert_eq!(err.code(), "hx.engine.unavailable");
    }
}
