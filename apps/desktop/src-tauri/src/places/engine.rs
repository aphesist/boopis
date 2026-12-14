//! A server you rent that already runs the engine (ADR-0070, spec `docs/specs/bots-computer.md` 2c): added by its address and an
//! access key, reached over `wss` with the certificate checked (`gateway/remote.rs`).
//!
//! What is kept: the record (`engines` in `places.json`: the name, the address, what the engine and boopis's plugin there said) and
//! the access key, **only** in the secret store (`boopis.places`, account `<id>/access`). The key is read when a link dials and
//! is in no record, argument, event, log or answer; the window sends it once, when it is typed.
//!
//! What it does with the plugin there: reads its version over the gateway (`plugin.boopis.describe`), compares it with the
//! version this app carries, and says `current`, `install` (none there) or `update` (an older one). **Nothing is installed**:
//! the engine installs a plugin from a source it fetches itself (a git address pinned to a commit), not from an upload, and
//! boopis has no such source published; the spec's other way (placing the directory over SSH) needs a login that the access-key
//! form does not collect. `install_plugin` says so and changes nothing. See the spec's phase 4 notes.

use std::cmp::Ordering;
use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Places, Record, SECRET_SERVICE, not_found, now};
use crate::chatgpt::oauth::Https;
use crate::config::Limits;
use crate::endpoint::{Endpoint, Remote};
use crate::error::{Error, Result, kept};
use crate::gateway::link::GatewayConn;
use crate::gateway::oneshot::Link;
use crate::gateway::remote::{self, AccessKey, Origin, UNREACHABLE};
use crate::secrets::store::SecretStore;

/// The most servers of this kind boopis keeps.
const MAX_ENGINES: usize = 32;

/// A server that runs the engine, as the record keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineServer {
    /// `server-<slug>`.
    pub id: String,
    /// The name the person gave it.
    pub name: String,
    /// Its address as the person's words read it (`build-box.example.org`, with a port or prefix when it has one).
    pub address: String,
    /// The engine's version, as `/api/status` said when it was added.
    pub engine: String,
    /// The boopis plugin's version there, or none.
    pub plugin: Option<String>,
    /// What the plugin there needs: `current`, `install` or `update`.
    pub needs: String,
    /// When it was added (RFC 3339).
    pub added: String,
}

impl EngineServer {
    /// Its address, read again (it was valid when it was kept).
    ///
    /// # Errors
    /// `InvalidInput` for a record somebody edited.
    pub fn origin(&self) -> Result<Origin> {
        Origin::parse(&self.address)
    }

    /// `ok` while the plugin there is current; `install` or `update` until the person says yes to it.
    #[must_use]
    pub fn state(&self) -> &str {
        if self.needs == "current" {
            "ok"
        } else {
            &self.needs
        }
    }
}

/// What the plugin on a server needs, from its version and ours.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Need {
    /// Same version, or a newer one (never downgraded).
    Current,
    /// None there.
    Install,
    /// An older one, or one whose version cannot be read.
    Update,
}

impl Need {
    /// The word the record and the window use.
    #[must_use]
    pub const fn word(self) -> &'static str {
        match self {
            Self::Current => "current",
            Self::Install => "install",
            Self::Update => "update",
        }
    }
}

/// `found` (the version on the server) against `wanted` (this app's). A version that is not dotted numbers is not trusted to be
/// current: it is an `Update`.
#[must_use]
pub fn need_of(found: Option<&str>, wanted: &str) -> Need {
    let Some(found) = found else {
        return Need::Install;
    };
    match compare(found, wanted) {
        Some(Ordering::Less) | None => Need::Update,
        Some(_) => Need::Current,
    }
}

/// Dotted numbers compared number by number (`0.9.1` < `0.10.0`); a missing part is zero. `None` when either is not that.
#[must_use]
pub fn compare(a: &str, b: &str) -> Option<Ordering> {
    let parts = |s: &str| -> Option<Vec<u64>> {
        let core = s.trim().trim_start_matches('v');
        let core = core.split(['-', '+']).next()?;
        core.split('.').map(|p| p.parse().ok()).collect()
    };
    let (mut x, mut y) = (parts(a)?, parts(b)?);
    let len = x.len().max(y.len());
    x.resize(len, 0);
    y.resize(len, 0);
    Some(x.cmp(&y))
}

/// What the host asks of a server's engine. A trait so the tests answer it; [`Wire`] is the real one.
#[async_trait]
pub trait Servers: Send + Sync + 'static {
    /// Is there an engine at `origin` with its gate on?
    async fn probe(&self, origin: &Origin) -> Result<remote::Status>;
    /// Whether `key` is accepted there, and the version of boopis's plugin on that engine (none when it has none).
    async fn plugin(&self, origin: &Origin, key: &AccessKey) -> Result<Option<String>>;
    /// The bots on that engine, by name.
    async fn bots(&self, origin: &Origin, key: &AccessKey) -> Result<Vec<String>>;
}

/// The real thing: HTTPS and the gateway, with the certificate checked.
pub struct Wire {
    limits: Limits,
}

impl Wire {
    /// Over these limits (the timeouts and the frame size of every other link).
    #[must_use]
    pub fn new(limits: Limits) -> Self {
        Self { limits }
    }

    async fn link(&self, origin: &Origin, key: &AccessKey) -> Result<Link> {
        let remote = Remote::new(origin.clone(), key.clone(), self.limits.clone())?;
        Link::open(
            &remote,
            false,
            self.limits.max_inbound_frame,
            self.limits.cli_timeout,
        )
        .await
    }
}

#[async_trait]
impl Servers for Wire {
    async fn probe(&self, origin: &Origin) -> Result<remote::Status> {
        let (origin, timeout) = (origin.clone(), self.limits.cli_timeout);
        tokio::task::spawn_blocking(move || {
            let trust = remote::Trust::platform()?;
            remote::probe(&Https::with_tls(timeout, trust.http_config()), &origin)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }

    async fn plugin(&self, origin: &Origin, key: &AccessKey) -> Result<Option<String>> {
        let mut link = self.link(origin, key).await?;
        match link.call_rpc("plugin.boopis.describe", &json!({})).await? {
            Ok(v) => Ok(v.get("version").and_then(Value::as_str).map(str::to_owned)),
            // an engine with no such method has no boopis on it
            Err(f) if f.code == -32601 => Ok(None),
            Err(f) => Err(kept(
                Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
                format!("describe: {} {}", f.code, f.message),
            )),
        }
    }

    async fn bots(&self, origin: &Origin, key: &AccessKey) -> Result<Vec<String>> {
        let mut link = self.link(origin, key).await?;
        let got = link
            .call_rpc("plugin.boopis.bots.read", &json!({}))
            .await?
            .map_err(|f| {
                kept(
                    Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
                    format!("bots.read: {} {}", f.code, f.message),
                )
            })?;
        Ok(crate::bots::governed_of(&got).into_keys().collect())
    }
}

/// The engine of a stored server: the key is read from the secret store when a link dials, not before, and not kept.
pub struct Stored {
    origin: Origin,
    store: Arc<dyn SecretStore>,
    account: String,
    limits: Limits,
}

impl Stored {
    /// The server `id` at `origin`, whose key is in `store`.
    #[must_use]
    pub fn new(origin: Origin, store: Arc<dyn SecretStore>, id: &str, limits: Limits) -> Self {
        Self {
            origin,
            store,
            account: access_account(id),
            limits,
        }
    }
}

#[async_trait]
impl Endpoint for Stored {
    fn kind(&self) -> crate::endpoint::EndpointKind {
        crate::endpoint::EndpointKind::Remote
    }

    async fn connect(&self) -> Result<GatewayConn> {
        let (store, account) = (self.store.clone(), self.account.clone());
        let key = tokio::task::spawn_blocking(move || store.get(SECRET_SERVICE, &account))
            .await
            .map_err(|e| crate::error::joined(&e))??
            .ok_or_else(|| Error::Bots("hx.places.refused", remote::KEY_REFUSED.to_owned()))?;
        Remote::new(
            self.origin.clone(),
            AccessKey::new(&key)?,
            self.limits.clone(),
        )?
        .connect()
        .await
    }
}

/// The secret store's account of a server's access key.
#[must_use]
pub fn access_account(id: &str) -> String {
    format!("{id}/access")
}

fn slug_id(name: &str, taken: &[EngineServer], servers: &[super::Server]) -> String {
    let base = super::form::id_for(name, servers);
    let mut id = base.clone();
    let mut n = 2;
    while taken.iter().any(|e| e.id == id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

impl Record {
    /// A server that runs the engine.
    #[must_use]
    pub fn engine(&self, id: &str) -> Option<&EngineServer> {
        self.engines.iter().find(|e| e.id == id)
    }
}

/// The view of one such server, as the window reads a place.
#[must_use]
pub fn view_of(e: &EngineServer, record: &Record) -> Value {
    json!({
        "id": e.id, "kind": "server", "label": e.name, "hint": "Always on", "host": e.address,
        "state": e.state(), "engine": true, "plugin": e.plugin, "needs": e.needs, "bots": record.bots_on(&e.id),
    })
}

impl Places {
    /// The same, with another way to ask a server (tests).
    #[must_use]
    pub fn with_servers(mut self, servers: Arc<dyn Servers>) -> Self {
        self.servers = servers;
        self
    }

    /// Is there an engine at `address`, ready for an access key? The certificate is checked; nothing is sent but a public
    /// probe. Returns `{address, engine}`: the address as it will be kept and the engine's version.
    ///
    /// # Errors
    /// `hx.invalid_params` for an address a key may not travel to; `hx.places.unreachable` for no answer, a certificate that
    /// is not trusted, an answer that is not an engine's, or an engine with no gate.
    pub async fn check_engine(&self, address: &str) -> Result<Value> {
        let origin = Origin::parse(address)?;
        let status = self.servers.probe(&origin).await?;
        Ok(json!({"address": origin.to_string(), "engine": status.version}))
    }

    /// Add the server at `address`: the key is tried (a ticket is asked for and dropped), boopis's plugin there is read and
    /// compared with `wanted`, the key goes into the secret store, and the server into the record. Nothing is put on the server.
    /// Returns its place with `needs` (`current`, `install` or `update`).
    ///
    /// # Errors
    /// `hx.invalid_params` for the name, the address or the key; `hx.places.unreachable`; `hx.places.refused` when the server
    /// refused the key or the key could not be kept.
    pub async fn add_engine(
        &self,
        root: &Path,
        name: &str,
        address: &str,
        key: &str,
        wanted: &str,
    ) -> Result<Value> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
            return Err(Error::InvalidInput(
                "a server's name is 1 to 64 characters".into(),
            ));
        }
        let origin = Origin::parse(address)?;
        let typed = key;
        let key = AccessKey::new(typed)?;
        let status = self.servers.probe(&origin).await?;
        let found = self.servers.plugin(&origin, &key).await?;
        let need = need_of(found.as_deref(), wanted);
        let record = Record::load(root);
        if record.servers.len() + record.engines.len() >= MAX_ENGINES {
            return Err(super::refused("That is as many servers as boopis keeps."));
        }
        if let Some(same) = record
            .engines
            .iter()
            .find(|e| e.origin().is_ok_and(|o| o == origin))
        {
            return Err(super::refused(&format!("{} is added already.", same.name)));
        }
        let id = slug_id(name, &record.engines, &record.servers);
        let (store, account, value) = (
            self.secrets.clone(),
            access_account(&id),
            typed.trim().to_owned(),
        );
        tokio::task::spawn_blocking(move || store.set(SECRET_SERVICE, &account, &value))
            .await
            .map_err(|e| crate::error::joined(&e))?
            .map_err(|e| {
                kept(
                    super::refused("boopis could not keep that key."),
                    e.to_string(),
                )
            })?;
        let server = EngineServer {
            id: id.clone(),
            name: name.to_owned(),
            address: origin.to_string(),
            engine: status.version,
            plugin: found,
            needs: need.word().to_owned(),
            added: now(),
        };
        let kept_ok = Record::update(root, |r| {
            r.engines.push(server.clone());
            Ok(())
        });
        if let Err(e) = kept_ok {
            self.delete_key(&id).await;
            return Err(e);
        }
        self.tell(&id, server.state());
        Ok(view_of(&server, &Record::load(root)))
    }

    /// The bots on a server that runs the engine, by name, over its gateway.
    ///
    /// # Errors
    /// `hx.places.not_found`; the connection's (`hx.places.unreachable`, `hx.places.refused`).
    pub async fn engine_bots(&self, root: &Path, id: &str) -> Result<Vec<String>> {
        let record = Record::load(root);
        let e = record.engine(id).ok_or_else(not_found)?;
        let origin = e.origin()?;
        let key = self.key_of(id).await?;
        self.servers.bots(&origin, &key).await
    }

    /// What putting boopis on this server would take. **Not done here**, and nothing on the server changes: the engine installs a
    /// plugin from a source it fetches by itself, and boopis has none to name; the way the spec lists (placing the plugin over
    /// SSH) needs a login this form does not ask for. Always `hx.places.refused`, with the reason kept for Diagnostics.
    ///
    /// # Errors
    /// `hx.places.not_found`; `hx.places.refused`.
    pub fn install_plugin(&self, root: &Path, id: &str) -> Result<Value> {
        Record::load(root).engine(id).ok_or_else(not_found)?;
        Err(kept(
            super::refused("That place cannot take bots now."),
            "boopis has no source to install its plugin on a server from: the engine fetches a plugin from a git address, and the \
             placing over SSH needs a login the form does not collect (spec, phase 4 notes)",
        ))
    }

    async fn key_of(&self, id: &str) -> Result<AccessKey> {
        let (store, account) = (self.secrets.clone(), access_account(id));
        let raw = tokio::task::spawn_blocking(move || store.get(SECRET_SERVICE, &account))
            .await
            .map_err(|e| crate::error::joined(&e))??
            .ok_or_else(|| super::refused(remote::KEY_REFUSED))?;
        AccessKey::new(&raw)
    }

    pub(super) async fn delete_key(&self, id: &str) {
        let (store, account) = (self.secrets.clone(), access_account(id));
        let gone =
            tokio::task::spawn_blocking(move || store.delete(SECRET_SERVICE, &account)).await;
        if !matches!(gone, Ok(Ok(()))) {
            tracing::warn!(server = %id, "a removed server's access key stayed in the secret store");
        }
    }

    /// The endpoint of the server `id` for a link: its key is read from the secret store when the link dials.
    #[must_use]
    pub fn engine_endpoint(
        &self,
        root: &Path,
        id: &str,
        limits: &Limits,
    ) -> Option<Arc<dyn Endpoint>> {
        let origin = Record::load(root).engine(id)?.origin().ok()?;
        Some(Arc::new(Stored::new(
            origin,
            self.secrets.clone(),
            id,
            limits.clone(),
        )))
    }

    /// Forget the server `id` that runs the engine: its record and its key. Bots working there make it refuse.
    pub(super) async fn forget_engine(&self, root: &Path, id: &str) -> Result<()> {
        if !Record::load(root).bots_on(id).is_empty() {
            return Err(Error::Bots(
                "hx.places.in_use",
                "Bots work there. Move them first.".to_owned(),
            ));
        }
        Record::update(root, |r| {
            r.engines.retain(|x| x.id != id);
            if r.default.as_deref() == Some(id) {
                r.default = None;
            }
            Ok(())
        })?;
        self.delete_key(id).await;
        self.tell(id, "removed");
        Ok(())
    }
}

#[cfg(test)]
mod tests;
