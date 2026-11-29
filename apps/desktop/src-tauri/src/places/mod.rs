//! Where bots work (ADR-0067): this computer, a container on it, or a server over SSH, each written into the bot's own
//! engine configuration through the engine's `config set`, never by editing its files.
//!
//! What the bundled engine can do decides what is offered (REPASS rule 2; v0.23.2, `tools/terminal_tool_backends.py`):
//! - **This computer**: `terminal.backend: local`, the default, always there.
//! - **A container here**: `terminal.backend: docker` with the engine's documented default image (`docker_image`), only when
//!   `docker` or `podman` is on this computer and answers (the engine finds them in that order, `find_docker`). The image is
//!   fetched once, before the first bot moves there, and the setup watch counts its layers.
//! - **A server**: `terminal.backend: ssh` with `ssh_host`, `ssh_user`, `ssh_port` and `ssh_key`. The engine runs OpenSSH
//!   with `BatchMode=yes`, so a key is the only way in (no password); it checks host keys with `StrictHostKeyChecking=accept-new`
//!   against the OS user's own `known_hosts`. Its file tools run on the server too (every file operation is a shell command
//!   through the same backend). The bot works in the server's folder (`terminal.cwd`, `~` by default); its own project folder
//!   on this computer is kept here and given back when it comes home.
//!
//! The record is `<root>/boopis/places.json` (a governance file no bot may write); a key boopis makes is kept in the secret
//! store (`boopis.places`, the server's id) and in `<root>/boopis/places/keys/<id>` for the engine to read (it takes a key
//! file, nothing else), a path no tool of a bot may read. Host keys are trusted on first use: the person sees the fingerprint
//! and says yes, and a later test that meets another key is refused.

pub mod container;
pub mod ssh;
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;

use crate::bots::{Engine, Layout};
use crate::error::{Error, Result};
use crate::secrets::store::SecretStore;

/// This computer's id.
pub const HERE: &str = "here";
/// The container's id.
pub const CONTAINER: &str = "container";
/// The container image, pinned: the engine's documented default sandbox (`hermes_cli/config_defaults.py`
/// `DEFAULT_SANDBOX_IMAGE`, v0.23.2).
pub const IMAGE: &str = "nousresearch/hermes-sandbox:desktop";
/// The secret store's service for the keys boopis makes.
pub const SECRET_SERVICE: &str = "boopis.places";
/// The engine settings boopis writes for a place, in a bot's own configuration (ADR-0067 extends the named list).
pub const KEYS: &[&str] = &[
    "terminal.backend",
    "terminal.ssh_host",
    "terminal.ssh_user",
    "terminal.ssh_port",
    "terminal.ssh_key",
    "terminal.docker_image",
    "terminal.cwd",
];
const SSH_KEYS: &[&str] = &[
    "terminal.ssh_host",
    "terminal.ssh_user",
    "terminal.ssh_port",
    "terminal.ssh_key",
];
const MAX_SERVERS: usize = 32;

/// How a server is reached: a key file the person named, or one boopis made.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Key {
    /// A key file the person pointed to; boopis never reads it.
    File {
        /// Its path.
        path: String,
    },
    /// A key boopis made: the private half in the secret store and in `path`, the public half to copy to the server.
    Made {
        /// Where the engine reads it.
        path: String,
        /// The public half (`ssh-ed25519 AAAA... boopis`).
        public: String,
    },
}

impl Key {
    /// The file the engine reads.
    #[must_use]
    pub fn path(&self) -> &str {
        match self {
            Self::File { path } | Self::Made { path, .. } => path,
        }
    }
}

/// One host key as `ssh-keyscan` gives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostKey {
    /// Its type (`ssh-ed25519`).
    pub kind: String,
    /// Its blob, base64.
    pub blob: String,
}

impl HostKey {
    /// `SHA256:<base64 without padding>`, the way OpenSSH prints it; `None` for a blob that is not base64.
    #[must_use]
    pub fn fingerprint(&self) -> Option<String> {
        use sha2::Digest;
        let bytes = crate::chatgpt::oauth::b64url_decode(&self.blob)?;
        let digest = sha2::Sha256::digest(&bytes);
        let url = crate::chatgpt::oauth::b64url_encode(&digest);
        Some(format!(
            "SHA256:{}",
            url.replace('-', "+").replace('_', "/")
        ))
    }
}

const KEY_ORDER: &[&str] = &[
    "ssh-ed25519",
    "ecdsa-sha2-nistp256",
    "ecdsa-sha2-nistp384",
    "ecdsa-sha2-nistp521",
    "rsa-sha2-512",
    "rsa-sha2-256",
    "ssh-rsa",
];

/// The key a person is shown: the strongest type the server offered.
#[must_use]
pub fn preferred(keys: &[HostKey]) -> Option<&HostKey> {
    KEY_ORDER
        .iter()
        .find_map(|k| keys.iter().find(|h| h.kind == *k))
        .or_else(|| keys.first())
}

/// The host keys in `ssh-keyscan`'s output (`host type blob` lines; comments and junk left out).
#[must_use]
pub fn parse_scan(text: &str) -> Vec<HostKey> {
    let mut out: Vec<HostKey> = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut words = line.split_whitespace();
        let (Some(_), Some(kind), Some(blob)) = (words.next(), words.next(), words.next()) else {
            continue;
        };
        let key = HostKey {
            kind: kind.to_owned(),
            blob: blob.to_owned(),
        };
        if key.fingerprint().is_some() && !out.contains(&key) {
            out.push(key);
        }
    }
    out
}

/// The last test of a server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tested {
    /// It answered.
    pub ok: bool,
    /// Why not, one short line.
    pub reason: Option<String>,
    /// When (RFC 3339).
    pub at: String,
}

/// A server bots may work on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Server {
    /// `server-<slug>`.
    pub id: String,
    /// The name the person gave it.
    pub name: String,
    /// Its host name or address.
    pub host: String,
    /// Its SSH port.
    pub port: u16,
    /// The user bots log in as.
    pub user: String,
    /// How they log in.
    pub key: Key,
    /// The folder bots work in there (`~` by default).
    pub folder: String,
    /// The host keys the person trusted.
    #[serde(default)]
    pub trusted: Vec<HostKey>,
    /// The host keys seen when it was added, waiting for the person's yes.
    #[serde(default)]
    pub seen: Vec<HostKey>,
    /// The last test.
    #[serde(default)]
    pub tested: Option<Tested>,
}

impl Server {
    /// `untrusted` (its key waits for a yes), `untested`, `ok` or `failed`.
    #[must_use]
    pub fn state(&self) -> &'static str {
        if self.trusted.is_empty() {
            "untrusted"
        } else {
            match &self.tested {
                None => "untested",
                Some(t) if t.ok => "ok",
                Some(_) => "failed",
            }
        }
    }

    /// Its line in a `known_hosts` file (`[host]:port` off port 22), one per trusted key.
    #[must_use]
    pub fn known_hosts(&self) -> String {
        let name = if self.port == 22 {
            self.host.clone()
        } else {
            format!("[{}]:{}", self.host, self.port)
        };
        self.trusted
            .iter()
            .map(|k| format!("{name} {} {}\n", k.kind, k.blob))
            .collect()
    }
}

/// Where one bot works, and its own project folder on this computer while it works elsewhere.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Assignment {
    /// The place's id.
    pub place: String,
    /// Its `terminal.cwd` on this computer before it moved to a server; given back when it comes home.
    pub local_cwd: Option<String>,
}

/// The record, `<root>/boopis/places.json`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Record {
    /// The schema version (1).
    pub version: u32,
    /// Where a new bot works (the onboarding's answer); this computer when none.
    pub default: Option<String>,
    /// The servers.
    pub servers: Vec<Server>,
    /// Where each bot works, by name; a bot not listed works on this computer.
    pub bots: BTreeMap<String, Assignment>,
}

static WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// `<root>/boopis/places.json`.
#[must_use]
pub fn file(root: &Path) -> PathBuf {
    root.join("boopis").join("places.json")
}

/// Where boopis keeps the key files it made, `<root>/boopis/places/keys`.
#[must_use]
pub fn keys_dir(root: &Path) -> PathBuf {
    root.join("boopis").join("places").join("keys")
}

/// The `known_hosts` file boopis's own checks use: the trusted keys of every server.
#[must_use]
pub fn known_hosts(root: &Path) -> PathBuf {
    root.join("boopis").join("places").join("known_hosts")
}

impl Record {
    /// What is kept; missing or unreadable is an empty record (every bot works here).
    #[must_use]
    pub fn load(root: &Path) -> Self {
        std::fs::read_to_string(file(root))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    /// Read, change and write back as one step in this process; the `known_hosts` file follows.
    ///
    /// # Errors
    /// `Io` when it cannot be written; `change`'s own error, with nothing written.
    pub fn update<T>(root: &Path, change: impl FnOnce(&mut Self) -> Result<T>) -> Result<T> {
        let _one = WRITE
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut record = Self::load(root);
        let before = record.clone();
        let out = change(&mut record)?;
        if record != before {
            record.version = 1;
            let text = serde_json::to_vec_pretty(&record).map_err(|e| Error::Io(e.to_string()))?;
            boopis_hostops::write_private(&file(root), &text).map_err(|r| Error::Io(r.message))?;
            let hosts: String = record.servers.iter().map(Server::known_hosts).collect();
            boopis_hostops::write_private(&known_hosts(root), hosts.as_bytes())
                .map_err(|r| Error::Io(r.message))?;
        }
        Ok(out)
    }

    /// The server `id`.
    #[must_use]
    pub fn server(&self, id: &str) -> Option<&Server> {
        self.servers.iter().find(|s| s.id == id)
    }

    /// The bots that work on `place`, by name.
    #[must_use]
    pub fn bots_on(&self, place: &str) -> Vec<String> {
        self.bots
            .iter()
            .filter(|(_, a)| a.place == place)
            .map(|(n, _)| n.clone())
            .collect()
    }

    /// Where a new bot works.
    #[must_use]
    pub fn default_place(&self) -> &str {
        self.default.as_deref().unwrap_or(HERE)
    }
}

/// A place changed: added, trusted, tested, removed, a bot moved, or the container's download moved on.
#[derive(Debug, Clone, Serialize, Type, tauri_specta::Event)]
pub struct PlaceChangedEvent {
    /// The place's id.
    pub id: String,
    /// Its state now (`ready`, `download`, `downloading`, `untrusted`, `untested`, `ok`, `failed`, `removed`).
    pub state: String,
}

fn refused(message: &str) -> Error {
    Error::Bots("hx.places.refused", message.to_owned())
}

fn not_found() -> Error {
    Error::Bots(
        "hx.places.not_found",
        "That place is not here any more.".to_owned(),
    )
}

/// What a new server needs: the person's form.
#[derive(Debug, Clone, Default, Deserialize, Type)]
pub struct NewServer {
    /// Its name.
    pub name: String,
    /// Its host name or address.
    pub host: String,
    /// Its SSH port (22 when none).
    pub port: Option<u16>,
    /// The user bots log in as.
    pub user: String,
    /// A key file the person points to; none: boopis makes one.
    pub key_path: Option<String>,
    /// The folder bots work in there (`~` when none).
    pub folder: Option<String>,
}

fn plain(s: &str, max: usize, ok: impl Fn(char) -> bool) -> bool {
    !s.is_empty() && s.len() <= max && !s.starts_with('-') && s.chars().all(ok)
}

/// Check the form: a name, a host and a user that cannot become an option of `ssh`, a port, an absolute key path, a folder.
///
/// # Errors
/// `hx.invalid_params`, in one short line.
pub fn check_new(new: &NewServer) -> Result<()> {
    let bad = |m: &str| Err(Error::InvalidInput(m.to_owned()));
    let name = new.name.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
        return bad("A name is a short line.");
    }
    if !plain(new.host.trim(), 253, |c| {
        c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '_')
    }) {
        return bad("That host is not a name or an address.");
    }
    if !plain(new.user.trim(), 32, |c| {
        c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')
    }) {
        return bad("That user name cannot log in.");
    }
    if new.port == Some(0) {
        return bad("A port is 1 to 65535.");
    }
    if let Some(p) = &new.key_path {
        let path = Path::new(p.trim());
        if !path.is_absolute() || p.chars().any(char::is_control) || !path.is_file() {
            return bad("That key file is not on this computer.");
        }
    }
    if let Some(f) = &new.folder {
        let f = f.trim();
        if !(f.starts_with('~') || f.starts_with('/'))
            || f.len() > 1024
            || f.chars().any(char::is_control)
        {
            return bad("A folder there starts with / or ~.");
        }
    }
    Ok(())
}

/// The id a name gets: `server-<slug>`, made unique against `taken`.
#[must_use]
pub fn id_for(name: &str, taken: &[Server]) -> String {
    let mut slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    slug = slug
        .split('-')
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if slug.is_empty() {
        slug = "server".into();
    }
    slug.truncate(24);
    let base = format!("server-{slug}");
    let mut id = base.clone();
    let mut n = 2;
    while taken.iter().any(|s| s.id == id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}

/// What the container place is on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ContainerState {
    /// No container runtime answers: no container is offered.
    Absent,
    /// The runtime (`Docker`, `Podman`) answers; `image` says whether the image is here.
    Present {
        /// `Docker` or `Podman`.
        runtime: String,
        /// The image is here already.
        image: bool,
        /// It is being fetched now.
        downloading: bool,
    },
}

/// The places, this computer first: `[{id, kind, label, hint, recommended?, state, reason?, bots, ...}]`.
#[must_use]
pub fn view(record: &Record, container: &ContainerState) -> Vec<Value> {
    let mut out = vec![json!({
        "id": HERE, "kind": "here", "label": "This computer", "hint": "Works right away. Nothing to download.",
        "recommended": true, "state": "ready", "bots": record.bots_on(HERE),
    })];
    if let ContainerState::Present {
        runtime,
        image,
        downloading,
    } = container
    {
        let state = if *downloading {
            "downloading"
        } else if *image {
            "ready"
        } else {
            "download"
        };
        let hint = if *image {
            "Apart from your files."
        } else {
            "Apart from your files. Downloads once."
        };
        out.push(json!({
            "id": CONTAINER, "kind": "container", "label": "A container here", "hint": hint, "state": state,
            "runtime": runtime, "image": IMAGE, "bots": record.bots_on(CONTAINER),
        }));
    }
    for s in &record.servers {
        let mut v = json!({
            "id": s.id, "kind": "server", "label": s.name, "hint": format!("{}@{}", s.user, s.host),
            "host": s.host, "port": s.port, "user": s.user, "folder": s.folder, "state": s.state(),
            "reason": s.tested.as_ref().and_then(|t| t.reason.clone()),
            "fingerprint": preferred(if s.trusted.is_empty() { &s.seen } else { &s.trusted }).and_then(HostKey::fingerprint),
            "tested_at": s.tested.as_ref().map(|t| t.at.clone()),
            "bots": record.bots_on(&s.id),
        });
        if let Key::Made { public, .. } = &s.key {
            v["public_key"] = json!(public);
        }
        out.push(v);
    }
    out
}

/// Whether a bot may be sent to the place with this view's `state` now.
#[must_use]
pub fn usable(state: &str) -> bool {
    matches!(state, "ready" | "download" | "downloading" | "ok")
}

fn text(v: &Value) -> Option<String> {
    v.as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !matches!(*s, "." | "auto" | "cwd"))
        .map(str::to_owned)
}

async fn unset_present(engine: &dyn Engine, home: &Path, keys: &[&str]) -> Result<()> {
    for key in keys {
        if engine.config_get(home, key).await?.is_some() {
            engine.config_unset(home, key).await?;
        }
    }
    Ok(())
}

/// Write the place `target` into the bot `name`'s own configuration (the keys of [`KEYS`], through the engine's
/// `config set`/`unset` in its home) and record it. Leaving a server gives the bot back its project folder; going to one keeps
/// it. Checks of the place (a trusted, tested server; a fetched image) are the caller's; this only refuses what is unknown.
/// The change applies from the bot's next new conversation.
///
/// # Errors
/// `hx.places.not_found` for a place that is not there; the engine's, when a key cannot be written (the record is then
/// left as it was).
pub async fn assign(engine: &dyn Engine, layout: &Layout, name: &str, target: &str) -> Result<()> {
    let home = layout.home(name)?;
    let record = Record::load(&layout.root);
    let server = if target == HERE || target == CONTAINER {
        None
    } else {
        Some(record.server(target).cloned().ok_or_else(not_found)?)
    };
    let was = record.bots.get(name).cloned().unwrap_or_default();
    let was_server = record.server(&was.place).is_some();
    let mut local_cwd = was.local_cwd.clone();
    match &server {
        Some(s) => {
            if !was_server {
                local_cwd = engine
                    .config_get(&home, "terminal.cwd")
                    .await?
                    .as_ref()
                    .and_then(text);
            }
            engine.config_set(&home, "terminal.backend", "ssh").await?;
            engine
                .config_set(&home, "terminal.ssh_host", &s.host)
                .await?;
            engine
                .config_set(&home, "terminal.ssh_user", &s.user)
                .await?;
            engine
                .config_set(&home, "terminal.ssh_port", &s.port.to_string())
                .await?;
            engine
                .config_set(&home, "terminal.ssh_key", s.key.path())
                .await?;
            engine.config_set(&home, "terminal.cwd", &s.folder).await?;
            unset_present(engine, &home, &["terminal.docker_image"]).await?;
        }
        None => {
            if was_server {
                match &local_cwd {
                    Some(c) => engine.config_set(&home, "terminal.cwd", c).await?,
                    None => unset_present(engine, &home, &["terminal.cwd"]).await?,
                }
                local_cwd = None;
            }
            unset_present(engine, &home, SSH_KEYS).await?;
            if target == CONTAINER {
                engine
                    .config_set(&home, "terminal.backend", "docker")
                    .await?;
                engine
                    .config_set(&home, "terminal.docker_image", IMAGE)
                    .await?;
            } else {
                engine
                    .config_set(&home, "terminal.backend", "local")
                    .await?;
                unset_present(engine, &home, &["terminal.docker_image"]).await?;
            }
        }
    }
    Record::update(&layout.root, |r| {
        r.bots.insert(
            name.to_owned(),
            Assignment {
                place: target.to_owned(),
                local_cwd,
            },
        );
        Ok(())
    })
}

/// A bot made just now works where new bots work (the onboarding's answer): its place is written once, when it has none
/// yet. The main bot keeps its own setting. A default that cannot be used now (a server not trusted or not tested) leaves
/// it on this computer, which is logged. Returns a problem line only when its place could not be written.
pub async fn adopt_default(engine: &dyn Engine, layout: &Layout, name: &str) -> Option<String> {
    if name == crate::bots::main::NAME {
        return None;
    }
    let record = Record::load(&layout.root);
    if record.bots.contains_key(name) {
        return None;
    }
    let want = record.default_place().to_owned();
    let ready = match want.as_str() {
        HERE | CONTAINER => true,
        id => record.server(id).is_some_and(|s| s.state() == "ok"),
    };
    if !ready {
        tracing::info!(bot = %name, place = %want, "a new bot works on this computer: its place was not ready");
    }
    let target = if ready { want.as_str() } else { HERE };
    let done = if target == HERE {
        Record::update(&layout.root, |r| {
            r.bots.entry(name.to_owned()).or_insert_with(|| Assignment {
                place: HERE.to_owned(),
                local_cwd: None,
            });
            Ok(())
        })
    } else {
        assign(engine, layout, name, target).await
    };
    done.err()
        .map(|e| format!("where it works could not be kept: {e}"))
}

/// The host's places: the record under the engine's root, the secret store for the keys boopis makes, the SSH client and
/// the container runtime, and what is being fetched.
pub struct Places {
    secrets: Arc<dyn SecretStore>,
    ssh: Arc<dyn ssh::Ssh>,
    containers: Arc<dyn container::Containers>,
    watch: Arc<std::sync::Mutex<Option<container::Watch>>>,
    sink: Option<Arc<dyn Fn(PlaceChangedEvent) + Send + Sync>>,
}

impl std::fmt::Debug for Places {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Places").finish_non_exhaustive()
    }
}

/// Make `dir` (and its parents), only the owner's on Unix.
fn private_dir(dir: &Path) -> Result<()> {
    std::fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

fn now() -> String {
    boopis_hostops::rfc3339(boopis_hostops::now_ms())
}

impl Places {
    /// Over the secret store, an SSH client and a container runtime.
    #[must_use]
    pub fn new(
        secrets: Arc<dyn SecretStore>,
        ssh: Arc<dyn ssh::Ssh>,
        containers: Arc<dyn container::Containers>,
    ) -> Self {
        Self {
            secrets,
            ssh,
            containers,
            watch: Arc::default(),
            sink: None,
        }
    }

    /// The same, telling `sink` when a place changes.
    #[must_use]
    pub fn with_sink(mut self, sink: Arc<dyn Fn(PlaceChangedEvent) + Send + Sync>) -> Self {
        self.sink = Some(sink);
        self
    }

    fn tell(&self, id: &str, state: &str) {
        if let Some(sink) = &self.sink {
            sink(PlaceChangedEvent {
                id: id.to_owned(),
                state: state.to_owned(),
            });
        }
    }

    /// What the container place is now.
    pub async fn container(&self) -> ContainerState {
        let Some(rt) = self.containers.runtime().await else {
            return ContainerState::Absent;
        };
        let downloading = self
            .watch
            .lock()
            .map(|w| {
                w.as_ref()
                    .is_some_and(|w| w.failed.is_none() && !w.finished)
            })
            .unwrap_or(false);
        let image = !downloading && self.containers.has_image(&rt, IMAGE).await;
        ContainerState::Present {
            runtime: rt.name,
            image,
            downloading,
        }
    }

    /// Every place with its state ([`view`]). Key files boopis made that went missing are written again from the store.
    pub async fn list(&self, root: &Path) -> Vec<Value> {
        self.restore_keys(root).await;
        view(&Record::load(root), &self.container().await)
    }

    /// The setup watch: `{label, done, total}` while the container's image is being fetched, null otherwise.
    #[must_use]
    pub fn setup(&self) -> Value {
        self.watch
            .lock()
            .ok()
            .and_then(|w| {
                w.as_ref()
                    .filter(|w| !w.finished)
                    .map(container::Watch::view)
            })
            .unwrap_or(Value::Null)
    }

    /// Fetch the container's image unless it is here or being fetched; the watch follows it, and the place's event says
    /// when it is ready or failed.
    pub async fn prepare_container(self: &Arc<Self>) -> Result<()> {
        let Some(rt) = self.containers.runtime().await else {
            return Err(refused("No container runtime answers here."));
        };
        if self.containers.has_image(&rt, IMAGE).await {
            return Ok(());
        }
        {
            let mut w = self
                .watch
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if w.as_ref()
                .is_some_and(|w| !w.finished && w.failed.is_none())
            {
                return Ok(());
            }
            *w = Some(container::Watch::start());
        }
        self.tell(CONTAINER, "downloading");
        let me = self.clone();
        tauri::async_runtime::spawn(async move {
            let watch = me.watch.clone();
            let teller = me.clone();
            let progress = move |done: u64, total: Option<u64>| {
                if let Ok(mut w) = watch.lock()
                    && let Some(w) = w.as_mut()
                {
                    w.done = done;
                    w.total = total;
                }
                teller.tell(CONTAINER, "downloading");
            };
            let done = me.containers.pull(&rt, IMAGE, &progress).await;
            if let Ok(mut w) = me.watch.lock()
                && let Some(w) = w.as_mut()
            {
                w.finished = done.is_ok();
                w.failed = done
                    .as_ref()
                    .err()
                    .map(|_| "The download stopped. Try again.".to_owned());
            }
            match done {
                Ok(()) => me.tell(CONTAINER, "ready"),
                Err(e) => {
                    tracing::warn!(error = %e, "the container image could not be fetched");
                    me.tell(CONTAINER, "download");
                }
            }
        });
        Ok(())
    }

    /// Add a server: checked, its host keys read (shown for the person's yes, not yet trusted), and a key made when the
    /// person named none (its public half in the answer, to copy into the server's `authorized_keys`). Returns its view.
    ///
    /// # Errors
    /// `hx.invalid_params` for the form; `hx.places.unreachable` when its keys cannot be read; `hx.places.refused` when a
    /// key cannot be made or kept.
    pub async fn add_server(&self, root: &Path, new: &NewServer) -> Result<Value> {
        check_new(new)?;
        let host = new.host.trim().to_owned();
        let port = new.port.unwrap_or(22);
        let seen = parse_scan(&self.ssh.scan(&host, port).await.map_err(|_| {
            Error::Bots(
                "hx.places.unreachable",
                "The server did not answer.".to_owned(),
            )
        })?);
        if seen.is_empty() {
            return Err(Error::Bots(
                "hx.places.unreachable",
                "The server sent no key.".to_owned(),
            ));
        }
        let record = Record::load(root);
        if record.servers.len() >= MAX_SERVERS {
            return Err(refused("That is as many servers as boopis keeps."));
        }
        let id = id_for(&new.name, &record.servers);
        let key = match &new.key_path {
            Some(p) => Key::File {
                path: p.trim().to_owned(),
            },
            None => self.make_key(root, &id).await?,
        };
        let server = Server {
            id: id.clone(),
            name: new.name.trim().to_owned(),
            host,
            port,
            user: new.user.trim().to_owned(),
            key,
            folder: new
                .folder
                .as_deref()
                .map_or_else(|| "~".to_owned(), |f| f.trim().to_owned()),
            trusted: Vec::new(),
            seen,
            tested: None,
        };
        Record::update(root, |r| {
            r.servers.push(server);
            Ok(())
        })?;
        self.tell(&id, "untrusted");
        Self::view_of(root, &id)
    }

    async fn make_key(&self, root: &Path, id: &str) -> Result<Key> {
        let dir = keys_dir(root);
        private_dir(&dir)?;
        let path = dir.join(id);
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("pub"));
        let public = self
            .ssh
            .keygen(&path, "boopis")
            .await
            .map_err(|_| refused("boopis could not make a key."))?;
        let private = std::fs::read_to_string(&path).map_err(|e| Error::Io(e.to_string()))?;
        let _ = std::fs::remove_file(path.with_extension("pub"));
        let (store, account) = (self.secrets.clone(), id.to_owned());
        let kept =
            tokio::task::spawn_blocking(move || store.set(SECRET_SERVICE, &account, &private))
                .await
                .map_err(|e| crate::error::joined(&e))?;
        if let Err(e) = kept {
            let _ = std::fs::remove_file(&path);
            return Err(e);
        }
        Ok(Key::Made {
            path: path.to_string_lossy().into_owned(),
            public: public.trim().to_owned(),
        })
    }

    /// Write again, from the secret store, every key file boopis made that is not there (deleted, or a new computer).
    pub async fn restore_keys(&self, root: &Path) {
        for s in Record::load(root).servers {
            let Key::Made { path, .. } = &s.key else {
                continue;
            };
            if Path::new(path).is_file() {
                continue;
            }
            let (store, id) = (self.secrets.clone(), s.id.clone());
            let got = tokio::task::spawn_blocking(move || store.get(SECRET_SERVICE, &id)).await;
            match got {
                Ok(Ok(Some(private))) => {
                    if let Err(e) =
                        boopis_hostops::write_private(Path::new(path), private.as_bytes())
                    {
                        tracing::warn!(server = %s.id, error = %e.message, "a server's key file could not be written");
                    }
                }
                _ => tracing::warn!(server = %s.id, "a server's key is not in the secret store"),
            }
        }
    }

    fn view_of(root: &Path, id: &str) -> Result<Value> {
        view(&Record::load(root), &ContainerState::Absent)
            .into_iter()
            .find(|p| p["id"] == id)
            .ok_or_else(not_found)
    }

    /// Trust the server's host key the person was shown: `fingerprint` must be the one it showed.
    ///
    /// # Errors
    /// `hx.places.not_found`; `hx.places.refused` when the fingerprint is not the one shown.
    pub fn trust(&self, root: &Path, id: &str, fingerprint: &str) -> Result<Value> {
        Record::update(root, |r| {
            let s = r
                .servers
                .iter_mut()
                .find(|s| s.id == id)
                .ok_or_else(not_found)?;
            let shown = preferred(&s.seen).and_then(HostKey::fingerprint);
            if shown.as_deref() != Some(fingerprint.trim()) {
                return Err(refused("That is not the key boopis showed."));
            }
            s.trusted = std::mem::take(&mut s.seen);
            s.tested = None;
            Ok(())
        })?;
        self.tell(id, "untested");
        Self::view_of(root, id)
    }

    /// Test the server: its host key read again (another key than the one trusted is refused), then a harmless command
    /// over SSH the way the engine connects (`BatchMode`, the key, the port), checked against the trusted key only. Returns
    /// its view, `ok` or `failed` with one short reason.
    ///
    /// # Errors
    /// `hx.places.not_found`; `hx.places.refused` when its key was never trusted.
    pub async fn test(&self, root: &Path, id: &str) -> Result<Value> {
        self.restore_keys(root).await;
        let s = Record::load(root)
            .server(id)
            .cloned()
            .ok_or_else(not_found)?;
        if s.trusted.is_empty() {
            return Err(refused("Trust the server's key first."));
        }
        let reason = match self.ssh.scan(&s.host, s.port).await {
            Err(_) => Some("The server did not answer.".to_owned()),
            Ok(text) => {
                let now_keys = parse_scan(&text);
                let trusted = preferred(&s.trusted);
                let same = trusted
                    .is_some_and(|t| now_keys.iter().filter(|k| k.kind == t.kind).all(|k| k == t));
                if same {
                    self.ssh.check(&s, &known_hosts(root)).await.err()
                } else {
                    Some(ssh::CHANGED.to_owned())
                }
            }
        };
        let tested = Tested {
            ok: reason.is_none(),
            reason,
            at: now(),
        };
        Record::update(root, |r| {
            if let Some(s) = r.servers.iter_mut().find(|s| s.id == id) {
                s.tested = Some(tested);
            }
            Ok(())
        })?;
        let v = Self::view_of(root, id)?;
        self.tell(id, v["state"].as_str().unwrap_or("failed"));
        Ok(v)
    }

    /// Forget the server `id`: its record, the key boopis made (file and secret). The caller has moved its bots home.
    ///
    /// # Errors
    /// `hx.places.not_found`; `hx.places.in_use` while a bot works there.
    pub async fn forget(&self, root: &Path, id: &str) -> Result<()> {
        let record = Record::load(root);
        let s = record.server(id).cloned().ok_or_else(not_found)?;
        if !record.bots_on(id).is_empty() {
            return Err(Error::Bots(
                "hx.places.in_use",
                "Bots work there. Move them first.".to_owned(),
            ));
        }
        Record::update(root, |r| {
            r.servers.retain(|x| x.id != id);
            if r.default.as_deref() == Some(id) {
                r.default = None;
            }
            Ok(())
        })?;
        if let Key::Made { path, .. } = &s.key {
            let _ = std::fs::remove_file(path);
            let (store, account) = (self.secrets.clone(), id.to_owned());
            let gone =
                tokio::task::spawn_blocking(move || store.delete(SECRET_SERVICE, &account)).await;
            if !matches!(gone, Ok(Ok(()))) {
                tracing::warn!(server = %id, "a removed server's key stayed in the secret store");
            }
        }
        self.tell(id, "removed");
        Ok(())
    }

    /// Whether a bot may go to `target` now: this computer always; the container when a runtime answers; a server that is
    /// trusted and passes a test now.
    ///
    /// # Errors
    /// `hx.places.not_found`; `hx.places.refused` with the reason in one short line.
    pub async fn ready_for(self: &Arc<Self>, root: &Path, target: &str) -> Result<()> {
        match target {
            HERE => Ok(()),
            CONTAINER => self.prepare_container().await,
            id => {
                let v = self.test(root, id).await?;
                if v["state"] == "ok" {
                    Ok(())
                } else {
                    Err(refused(
                        v["reason"]
                            .as_str()
                            .unwrap_or("The server could not be reached."),
                    ))
                }
            }
        }
    }

    /// Keep `target` as where new bots work (the onboarding's answer), after the checks of [`Self::ready_for`] for a
    /// container (its image starts downloading); a server must be there.
    ///
    /// # Errors
    /// As [`Self::ready_for`] for the container; `hx.places.not_found`.
    pub async fn set_default(self: &Arc<Self>, root: &Path, target: &str) -> Result<()> {
        match target {
            HERE => {}
            CONTAINER => self.prepare_container().await?,
            id => {
                if Record::load(root).server(id).is_none() {
                    return Err(not_found());
                }
            }
        }
        Record::update(root, |r| {
            r.default = Some(target.to_owned());
            Ok(())
        })
    }
}
