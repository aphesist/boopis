//! A server you rent that already runs the engine (ADR-0070, spec `bots-computer.md` 2c): added by address and access key, over `wss`.
//! The key lives only in the secret store (`boopis.places`, `<id>/access`); nothing is installed on the server (spec, phase 4 notes).

use std::cmp::Ordering;
use std::path::Path;
use std::sync::Arc;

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
    pub held_before: Option<Value>,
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

mod guard;
mod wire;
pub use wire::{Servers, Stored, Wire, read_roster};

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

/// Neither the cap nor a second add of the same address.
fn check_room(record: &Record, origin: &Origin) -> Result<()> {
    if record.servers.len() + record.engines.len() >= MAX_ENGINES {
        return Err(super::refused("That is as many servers as boopis keeps."));
    }
    match record
        .engines
        .iter()
        .find(|e| e.origin().is_ok_and(|o| o == *origin))
    {
        Some(same) => Err(super::refused(&format!("{} is added already.", same.name))),
        None => Ok(()),
    }
}

/// H7: a server whose approvals are off asks for nothing, so a bot there could not be held to the person's rules. The sentence is
/// the 6c one (no approved copy of its own, spec item 15).
fn mode_allowed(saved: &remote::approvals::Saved) -> Result<()> {
    if saved.mode_is_off() {
        return Err(kept(
            Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
            "approvals.mode is off on that server",
        ));
    }
    Ok(())
}

/// A text a server sent about itself, as short and as plain as the window may show it.
fn clean(s: &str) -> String {
    s.chars().filter(|c| !c.is_control()).take(32).collect()
}

/// Whether `id` is a profile of this computer's own engine: a server never takes such a name.
pub(in crate::places) fn is_local_profile(root: &Path, id: &str) -> bool {
    root.join("profiles").join(id).exists()
}

fn add_lock() -> &'static tokio::sync::Mutex<()> {
    static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    &ONE
}

fn slug_id(name: &str, record: &Record, root: &Path) -> String {
    let (taken, servers) = (&record.engines, &record.servers);
    let base = super::form::id_for(name, servers);
    let mut id = base.clone();
    let mut n = 2;
    while taken.iter().any(|e| e.id == id) || is_local_profile(root, &id) {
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
        "state": if key { "key" } else { e.state() }, "reason": key.then_some(remote::KEY_REFUSED), "engine": true, "plugin": e.plugin.as_deref().map(clean), "needs": e.needs, "bots": record.bots_on(&e.id),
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
        let own = places.engine_endpoint(&root, id, &limits);
        let inner = own.or_else(|| places.tunnel_endpoint(&root, id))?;
        Some(guard::Guarded::wrap(places.clone(), root, id, inner))
    })
}

/// The host's places: the system's SSH and container runtime, and a window told when a place changes.
#[must_use]
pub fn production(
    secrets: Arc<dyn SecretStore>,
    app: tauri::AppHandle,
    limits: &Limits,
) -> Arc<Places> {
    let sink = Arc::new(move |e: super::PlaceChangedEvent| {
        // a place that takes bots now takes the bots that waited for it
        if matches!(e.state.as_str(), "ready" | "ok") {
            super::adopt::waiting::settle_soon(&app);
        }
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
    .with_tunnels(Arc::new(super::tunnel::Tunnels::new(
        Arc::new(super::tunnel::OpenSshForward),
        limits.clone(),
    )))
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
        // one add at a time: the checks, the server's own value and the record are read and written under it
        let _one = add_lock().lock().await;
        let status = self.servers.probe(&origin).await?;
        let found = self.servers.plugin(&origin, &key).await?;
        let need = need_of(found.as_deref(), wanted);
        check_room(&Record::load(root), &origin)?;
        let saved = self.servers.approvals(&origin, &key).await?;
        mode_allowed(&saved)?;
        // the server's own value, never the one boopis wrote itself (a hold left by an add that did not finish)
        let previous = saved
            .timeout
            .filter(|v| *v != json!(remote::approvals::HELD));
        let id = slug_id(name, &Record::load(root), root);
        // hold approvals on the server until boopis opens: its own value is kept to be put back, and no other key is written
        self.servers
            .hold(&origin, &key, &json!(remote::approvals::HELD))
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
            self.release(&origin, &key, previous.as_ref()).await;
            return Err(e);
        }
        let server = EngineServer {
            id: id.clone(),
            name: name.to_owned(),
            address: origin.to_string(),
            engine: clean(&status.version),
            plugin: found.as_deref().map(clean),
            needs: need.word().to_owned(),
            added: now(),
            held: true,
            held_before: previous.clone(),
        };
        let kept_ok = Record::update(root, |r| {
            check_room(r, &origin)?;
            if r.engines.iter().any(|e| e.id == id) || r.servers.iter().any(|x| x.id == id) {
                return Err(super::refused("That is added already."));
            }
            r.engines.push(server.clone());
            Ok(())
        });
        if let Err(e) = kept_ok {
            self.release(&origin, &key, previous.as_ref()).await;
            self.delete_key(&id).await;
            return Err(e);
        }
        self.tell(&id, server.state());
        Ok(view_of(&server, &Record::load(root)))
    }

    /// The roster of a server's bots, `{profiles, bots}` as its engine and its plugin report them.
    pub async fn engine_roster(self: &Arc<Self>, root: &Path, id: &str) -> Result<Value> {
        let record = Record::load(root);
        let Some(engine) = record.engine(id) else {
            return self.tunnel_roster(root, id).await;
        };
        let origin = engine.origin()?;
        let key = self.key_of(id).await?;
        self.servers.roster(&origin, &key).await
    }

    /// Put boopis on a server, or update it there. Over SSH for a server boopis set up (the app's own plugin, copied as the setup
    /// does); a server reached by access key has no way in for it, and nothing changes there (`hx.places.refused`).
    pub async fn install_plugin(
        &self,
        root: &Path,
        id: &str,
        bundle: Option<&Path>,
    ) -> Result<Value> {
        if Self::tunnel_server(root, id).is_ok() {
            return self.put_plugin(root, id, bundle).await;
        }
        Record::load(root).engine(id).ok_or_else(not_found)?;
        Err(kept(
            super::refused("That place cannot take bots now."),
            "a server reached by access key has no login for boopis to put its plugin there with",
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
        if is_local_profile(root, id) {
            return None;
        }
        Some(Arc::new(Stored::new(
            origin,
            self.secrets.clone(),
            id,
            limits.clone(),
        )))
    }

    /// Put `approvals.timeout` back as the server had it. With none of its own, the default is written: the engine keeps no value
    /// equal to its default, and its route cannot remove a key [V `save_config`]. An unreachable server is let go all the same.
    async fn release(&self, origin: &Origin, key: &AccessKey, previous: Option<&Value>) {
        let back = previous
            .cloned()
            .unwrap_or_else(|| json!(remote::approvals::ENGINE_DEFAULT));
        if let Err(e) = self.servers.hold(origin, key, &back).await {
            let _ = kept(
                e,
                "approvals.timeout was not put back on a server being removed",
            );
        }
    }

    /// The H7 check (spec 2f): the server's `approvals.mode` is read, and one whose mode is `off` is refused. Failing to read it
    /// refuses too. Before a bot of the server connects.
    pub async fn engine_guard(&self, root: &Path, id: &str) -> Result<()> {
        let record = Record::load(root);
        let Some(engine) = record.engine(id) else {
            return self.tunnel_guard(root, id).await;
        };
        let origin = engine.origin()?;
        let key = self.key_of(id).await?;
        mode_allowed(&self.servers.approvals(&origin, &key).await?)
    }

    /// A new access key for a server whose old one was refused: tried, kept, and the parked link may dial again.
    /// `hx.places.refused` when this key is refused too.
    pub async fn rekey_engine(&self, root: &Path, id: &str, key: &str) -> Result<Value> {
        let record = Record::load(root);
        let server = record.engine(id).ok_or_else(not_found)?;
        let checked = AccessKey::new(key)?;
        let origin = server.origin()?;
        self.servers.plugin(&origin, &checked).await?;
        mode_allowed(&self.servers.approvals(&origin, &checked).await?)?;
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
            self.release(&origin, &key, record.held_before.as_ref())
                .await;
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
