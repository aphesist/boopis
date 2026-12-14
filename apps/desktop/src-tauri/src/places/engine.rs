//! A server you rent that already runs the engine (ADR-0070, spec `bots-computer.md` 2c): added by address and access key, over `wss`.
//! The key lives only in the secret store (`boopis.places`, `<id>/access`); nothing is installed on the server (spec, phase 4 notes).

use std::cmp::Ordering;
use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Places, Record, SECRET_SERVICE, not_found, now};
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
    /// Whether boopis holds approvals on the server (writes its `approvals.timeout`).
    #[serde(default)]
    pub held: bool,
    /// The `approvals.timeout` the server had before (none: it kept no value), written back when the server is removed.
    #[serde(default)]
    pub held_before: Option<i64>,
}

impl EngineServer {
    /// Its address, read again (valid when it was kept); `InvalidInput` for a record somebody edited.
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
    /// Its bots as the engine lists them (`profiles.list`) and as the plugin reads them (`plugin.boopis.bots.read`).
    async fn roster(&self, origin: &Origin, key: &AccessKey) -> Result<Value>;
    /// The `approvals.timeout` the server saved itself (none: it keeps no value).
    async fn approvals(&self, origin: &Origin, key: &AccessKey) -> Result<Option<i64>>;
    /// Write `approvals.timeout`, and no other key.
    async fn hold(&self, origin: &Origin, key: &AccessKey, seconds: i64) -> Result<()>;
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
            remote::probe(&remote::Tls::new(timeout, trust.http_config()), &origin)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }

    async fn plugin(&self, origin: &Origin, key: &AccessKey) -> Result<Option<String>> {
        let mut link = self.link(origin, key).await?;
        // `hermes serve` has no session authority, so it serves no `plugin.*` call: the version is read from the plugin listing
        match link.call_rpc("plugins.list", &json!({})).await? {
            Ok(v) => Ok(v
                .get("plugins")
                .and_then(Value::as_array)
                .and_then(|rows| {
                    rows.iter()
                        .find(|r| r.get("name").and_then(Value::as_str) == Some("boopis"))
                })
                .and_then(|r| r.get("version").and_then(Value::as_str))
                .map(str::to_owned)),
            Err(f) => Err(kept(
                Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
                format!("plugins.list: {} {}", f.code, f.message),
            )),
        }
    }

    async fn roster(&self, origin: &Origin, key: &AccessKey) -> Result<Value> {
        let mut link = self.link(origin, key).await?;
        let fail = |what: &str, code: i64, message: &str| {
            kept(
                Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
                format!("{what}: {code} {message}"),
            )
        };
        let profiles = link
            .call_rpc("profiles.list", &json!({"include_sessions": true}))
            .await?
            .map_err(|f| fail("profiles.list", f.code, &f.message))?;
        // a server with no boopis on it has no records: its bots are the engine's own, shown as they are
        let bots = link
            .call_rpc("plugin.boopis.bots.read", &json!({}))
            .await?
            .unwrap_or_else(|_| json!({"bots": []}));
        Ok(
            json!({"profiles": profiles.get("profiles").cloned().unwrap_or_else(|| json!([])), "bots": bots.get("bots").cloned().unwrap_or_else(|| json!([]))}),
        )
    }

    async fn approvals(&self, origin: &Origin, key: &AccessKey) -> Result<Option<i64>> {
        let (origin, key, timeout) = (origin.clone(), key.clone(), self.limits.cli_timeout);
        tokio::task::spawn_blocking(move || {
            let tls = remote::Tls::new(timeout, remote::Trust::platform()?.http_config());
            remote::approvals::read(&tls, &origin, &key)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }

    async fn hold(&self, origin: &Origin, key: &AccessKey, seconds: i64) -> Result<()> {
        let (origin, key, timeout) = (origin.clone(), key.clone(), self.limits.cli_timeout);
        tokio::task::spawn_blocking(move || {
            let tls = remote::Tls::new(timeout, remote::Trust::platform()?.http_config());
            remote::approvals::write(&tls, &origin, &key, seconds)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }
}

/// The engine of a stored server: the key is read from the secret store when a link dials, not before, and not kept.
pub struct Stored {
    id: String,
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
            id: id.to_owned(),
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
        let got = self.dial().await;
        match &got {
            Err(Error::Bots("hx.places.refused", _)) => refused_set().insert(self.id.clone()),
            Ok(_) => refused_set().remove(&self.id),
            Err(_) => false,
        };
        got
    }
}

impl Stored {
    async fn dial(&self) -> Result<GatewayConn> {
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

/// The servers whose key was refused at the last dial: their link is parked, and their row asks for a new key.
fn refused_set() -> std::sync::MutexGuard<'static, std::collections::BTreeSet<String>> {
    static SET: std::sync::Mutex<std::collections::BTreeSet<String>> =
        std::sync::Mutex::new(std::collections::BTreeSet::new());
    SET.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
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
    /// Forget the server `id` of either kind, and the default if it was that.
    pub(super) fn drop_place(&mut self, id: &str) {
        self.servers.retain(|x| x.id != id);
        self.engines.retain(|x| x.id != id);
        if self.default.as_deref() == Some(id) {
            self.default = None;
        }
    }

    /// A server that runs the engine.
    #[must_use]
    pub fn engine(&self, id: &str) -> Option<&EngineServer> {
        self.engines.iter().find(|e| e.id == id)
    }
}

/// The view of one such server, as the window reads a place.
#[must_use]
pub fn view_of(e: &EngineServer, record: &Record) -> Value {
    let key = refused_set().contains(&e.id);
    json!({
        "id": e.id, "kind": "server", "label": e.name, "hint": "Always on", "host": e.address,
        "state": if key { "key" } else { e.state() }, "reason": key.then_some(remote::KEY_REFUSED), "engine": true, "plugin": e.plugin, "needs": e.needs, "bots": record.bots_on(&e.id),
    })
}

/// What a hub asks to attach a bot of a server: its endpoint, from the key `server-<slug>`.
#[must_use]
pub fn resolver(
    places: &Arc<Places>,
    supervisor: &Arc<crate::hermes::Supervisor>,
    limits: &Limits,
) -> crate::state::EngineOf {
    let (places, supervisor, limits) = (places.clone(), supervisor.clone(), limits.clone());
    Arc::new(move |id| {
        let root = supervisor.environment().hermes_root();
        places.engine_endpoint(&root, id, &limits)
    })
}

/// The host's places: the system's SSH and container runtime, and a window told when a place changes.
#[must_use]
pub fn production(
    secrets: Arc<dyn SecretStore>,
    app: tauri::AppHandle,
    limits: &Limits,
) -> Arc<Places> {
    let sink = Arc::new(move |e| {
        if let Err(err) = tauri_specta::Event::emit(&e, &app) {
            tracing::debug!(error = %err, "could not tell the windows a place changed");
        }
    });
    let places = Places::new(
        secrets,
        Arc::new(super::ssh::OpenSsh),
        Arc::new(super::container::System),
    )
    .with_servers(Arc::new(Wire::new(limits.clone())))
    .with_sink(sink);
    Arc::new(places)
}

impl Places {
    /// The same, with another way to ask a server (tests).
    #[must_use]
    pub fn with_servers(mut self, servers: Arc<dyn Servers>) -> Self {
        self.servers = servers;
        self
    }

    /// Is there an engine at `address`, ready for an access key? Only a public probe is sent; the certificate is checked.
    /// Returns `{address, engine}`; `hx.invalid_params` or `hx.places.unreachable` when it is not so.
    pub async fn check_engine(&self, address: &str) -> Result<Value> {
        let origin = Origin::parse(address)?;
        let status = self.servers.probe(&origin).await?;
        Ok(json!({"address": origin.to_string(), "engine": status.version}))
    }

    /// Add the server: the key is tried and kept in the secret store, boopis's plugin there is read and compared with `wanted`.
    /// Returns its place with `needs`; nothing is put on the server. `hx.places.refused` when the key was refused.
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
        // hold approvals on the server until boopis opens: its own value is kept to be put back, and no other key is written
        let previous = self.servers.approvals(&origin, &key).await?;
        self.servers
            .hold(&origin, &key, remote::approvals::HELD)
            .await?;
        let (store, account, value) = (
            self.secrets.clone(),
            access_account(&id),
            typed.trim().to_owned(),
        );
        let stored =
            tokio::task::spawn_blocking(move || store.set(SECRET_SERVICE, &account, &value))
                .await
                .map_err(|e| crate::error::joined(&e))?
                .map_err(|e| {
                    kept(
                        super::refused("boopis could not keep that key."),
                        e.to_string(),
                    )
                });
        if let Err(e) = stored {
            self.release(&origin, &key, previous).await;
            return Err(e);
        }
        let server = EngineServer {
            id: id.clone(),
            name: name.to_owned(),
            address: origin.to_string(),
            engine: status.version,
            plugin: found,
            needs: need.word().to_owned(),
            added: now(),
            held: true,
            held_before: previous,
        };
        let kept_ok = Record::update(root, |r| {
            r.engines.push(server.clone());
            Ok(())
        });
        if let Err(e) = kept_ok {
            self.release(&origin, &key, previous).await;
            self.delete_key(&id).await;
            return Err(e);
        }
        self.tell(&id, server.state());
        Ok(view_of(&server, &Record::load(root)))
    }

    /// The roster of a server's bots, `{profiles, bots}` as its engine and its plugin report them.
    pub async fn engine_roster(&self, root: &Path, id: &str) -> Result<Value> {
        let record = Record::load(root);
        let origin = record.engine(id).ok_or_else(not_found)?.origin()?;
        let key = self.key_of(id).await?;
        self.servers.roster(&origin, &key).await
    }

    /// Putting boopis on a server is not built (spec question 12): nothing changes, and the answer is always `hx.places.refused`.
    /// The reason is kept for Diagnostics; `hx.places.not_found` for an unknown id.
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
        self.delete_secret(id, &access_account(id)).await;
    }

    /// Delete `account` from the secret store; a failure is logged, never the key.
    pub(super) async fn delete_secret(&self, id: &str, account: &str) {
        let (store, account) = (self.secrets.clone(), account.to_owned());
        let gone =
            tokio::task::spawn_blocking(move || store.delete(SECRET_SERVICE, &account)).await;
        if !matches!(gone, Ok(Ok(()))) {
            tracing::warn!(server = %id, "a removed server's key stayed in the secret store");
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

    /// Put `approvals.timeout` back as the server had it (the engine's own default when it kept no value). A server that cannot
    /// be reached is let go all the same: the reason is kept for Diagnostics.
    async fn release(&self, origin: &Origin, key: &AccessKey, previous: Option<i64>) {
        let back = previous.unwrap_or(remote::approvals::ENGINE_DEFAULT);
        if let Err(e) = self.servers.hold(origin, key, back).await {
            let _ = kept(
                e,
                "approvals.timeout was not put back on a server being removed",
            );
        }
    }

    /// A new access key for a server whose old one was refused: tried, kept, and the parked link may dial again.
    /// `hx.places.refused` when this key is refused too.
    pub async fn rekey_engine(&self, root: &Path, id: &str, key: &str) -> Result<Value> {
        let record = Record::load(root);
        let server = record.engine(id).ok_or_else(not_found)?;
        let checked = AccessKey::new(key)?;
        self.servers.plugin(&server.origin()?, &checked).await?;
        let (store, account, value) = (
            self.secrets.clone(),
            access_account(id),
            key.trim().to_owned(),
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
        refused_set().remove(id);
        self.tell(id, server.state());
        Ok(view_of(server, &record))
    }

    /// Forget the server `id` that runs the engine: its record and its key. Bots working there make it refuse.
    pub(super) async fn forget_engine(&self, root: &Path, id: &str) -> Result<()> {
        let record = Record::load(root).engine(id).ok_or_else(not_found)?.clone();
        if !Record::load(root).bots_on(id).is_empty() {
            return Err(Error::Bots(
                "hx.places.in_use",
                "Bots work there. Move them first.".to_owned(),
            ));
        }
        if record.held
            && let (Ok(origin), Ok(key)) = (record.origin(), self.key_of(id).await)
        {
            self.release(&origin, &key, record.held_before).await;
        }
        Record::update(root, |r| {
            r.drop_place(id);
            Ok(())
        })?;
        self.delete_key(id).await;
        refused_set().remove(id);
        self.tell(id, "removed");
        Ok(())
    }
}

#[cfg(test)]
mod tests;
