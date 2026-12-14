//! Lending this computer (ADR-0067, spec 2d): on the person's yes, SSH is turned on where it can be (the system asks for the
//! password), the code window opens, and a computer that proved the code gets a restricted key. Each step stands alone.

pub mod adapter;
pub mod keys;
pub mod os;

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::{Notify, Semaphore};
use tokio_util::sync::CancellationToken;

use super::install::{Installer, Os};
use super::pair::discover::{Advert, Discovery};
use super::pair::window::Window;
use super::pair::{self, Host, Offer, tls};
use super::ssh::Ssh;
use crate::error::{Error, Result};

const SAVED: &str = "lend.json";
const MAX_PEERS: usize = 32;
const AT_ONCE: usize = 8;

/// What a lend needs of this computer; the tests' are not the system's.
pub struct Env {
    /// The file the key goes into.
    pub authorized: PathBuf,
    /// This computer's SSH port.
    pub ssh_port: u16,
    /// Where the pairing window listens.
    pub bind: SocketAddr,
    /// The system.
    pub os: Os,
    /// Runs the commands that turn SSH on.
    pub installer: Arc<dyn Installer>,
    /// Advertises and finds.
    pub discovery: Arc<dyn Discovery>,
    /// The adapter to report; `None`: read it from the system.
    pub adapter: Option<Option<adapter::Adapter>>,
    /// This computer's name and login user; `None`: read them from the system.
    pub who: Option<(String, String)>,
    /// Windows only: whether the login user is an administrator (its keys go in the administrators' file); `None`: ask the system.
    pub admin: Option<bool>,
}

impl Env {
    /// This computer, as it is.
    #[must_use]
    pub fn system() -> Self {
        Self {
            authorized: dirs::home_dir()
                .unwrap_or_default()
                .join(".ssh")
                .join("authorized_keys"),
            ssh_port: 22,
            bind: SocketAddr::from(([0, 0, 0, 0], pair::PORT)),
            os: Os::here(),
            installer: Arc::new(super::install::System),
            discovery: Arc::new(pair::discover::Mdns),
            adapter: None,
            who: None,
            admin: None,
        }
    }
}

/// One computer that was sent bots here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Peer {
    tag: String,
    name: String,
    at: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    on: bool,
    peers: Vec<Peer>,
}

fn file(root: &Path) -> PathBuf {
    root.join("boopis").join(SAVED)
}

fn load(root: &Path) -> Saved {
    std::fs::read_to_string(file(root))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn save(root: &Path, s: &Saved) -> Result<()> {
    let text = serde_json::to_vec_pretty(s).map_err(|e| Error::Io(e.to_string()))?;
    boopis_hostops::write_private(&file(root), &text).map_err(|r| Error::Io(r.message))
}

struct Live {
    win: Arc<Mutex<Window>>,
    cancel: CancellationToken,
    _advert: Option<Box<dyn Advert>>,
}

#[derive(Default)]
struct Shared {
    live: Option<Live>,
    peer: Option<String>,
    code: Option<String>,
    answer: Option<bool>,
    paired: Option<String>,
    ssh: &'static str,
    port: u16,
}

struct Inner {
    env: Env,
    ssh: Arc<dyn Ssh>,
    root: Mutex<PathBuf>,
    shared: Mutex<Shared>,
    changed: Notify,
}

/// The lend screen's state and what it does.
#[derive(Clone)]
pub struct Lend(Arc<Inner>);

impl std::fmt::Debug for Lend {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Lend").finish_non_exhaustive()
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn now_ms() -> u64 {
    boopis_hostops::now_ms()
}

/// This computer's name, for the other one's screen and the list.
#[must_use]
pub fn computer_name() -> String {
    let named = ["COMPUTERNAME", "HOSTNAME"]
        .iter()
        .find_map(|k| std::env::var(k).ok())
        .filter(|s| !s.trim().is_empty());
    let asked = || {
        std::process::Command::new("hostname")
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
    };
    let name = named.or_else(asked).unwrap_or_default();
    let name: String = name.chars().filter(|c| !c.is_control()).take(40).collect();
    if name.trim().is_empty() {
        "A computer".to_owned()
    } else {
        name.trim().to_owned()
    }
}

fn user_name() -> String {
    ["USER", "USERNAME", "LOGNAME"]
        .iter()
        .find_map(|k| std::env::var(k).ok())
        .unwrap_or_default()
}

impl Lend {
    /// A lend over `env`, reading host keys through `ssh`.
    #[must_use]
    pub fn new(env: Env, ssh: Arc<dyn Ssh>) -> Self {
        Self(Arc::new(Inner {
            env,
            ssh,
            root: Mutex::default(),
            shared: Mutex::default(),
            changed: Notify::new(),
        }))
    }

    /// Where it stands: `{on, open, code, peer, ended, paired, ssh}`; `code` is the one on show for the attempt that is going.
    #[must_use]
    pub fn state(&self, root: &Path) -> Value {
        let s = lock(&self.0.shared);
        let now = now_ms();
        let (ended, open) = s.live.as_ref().map_or((0, false), |l| {
            let w = lock(&l.win);
            (w.ended(), !w.closed(now))
        });
        let code = s.code.as_ref().filter(|_| open);
        json!({ "on": load(root).on, "open": open, "code": code, "port": s.port, "peer": s.peer, "ended": ended, "paired": s.paired, "ssh": s.ssh })
    }

    fn who(&self) -> (String, String) {
        self.0
            .env
            .who
            .clone()
            .unwrap_or_else(|| (computer_name(), user_name()))
    }

    /// The person said yes: SSH is turned on where it can be, the window opens and is advertised.
    #[allow(clippy::missing_errors_doc)] // `Io` when the window cannot listen or the record cannot be written.
    pub async fn open(&self, root: &Path) -> Result<Value> {
        if lock(&self.0.shared).live.is_some() {
            return Ok(self.state(root));
        }
        *lock(&self.0.root) = root.to_path_buf();
        let ssh = self.turn_on_ssh().await;
        let id = tls::Identity::make().map_err(Error::Io)?;
        let cfg = tls::server_config(&id).map_err(Error::Io)?;
        let listener = match TcpListener::bind(self.0.env.bind).await {
            Ok(l) => l,
            Err(_) => TcpListener::bind(SocketAddr::new(self.0.env.bind.ip(), 0)).await?,
        };
        let port = listener.local_addr()?.port();
        let advert = self.0.env.discovery.advertise(&self.who().0, port).ok();
        let win = Arc::new(Mutex::new(Window::open(now_ms())));
        let cancel = CancellationToken::new();
        {
            let mut s = lock(&self.0.shared);
            *s = Shared {
                live: Some(Live {
                    win: win.clone(),
                    cancel: cancel.clone(),
                    _advert: advert,
                }),
                ssh,
                port,
                ..Shared::default()
            };
        }
        let mut saved = load(root);
        saved.on = true;
        save(root, &saved)?;
        tokio::spawn(
            self.clone()
                .serve(listener, cfg, id.fingerprint(), win, cancel),
        );
        Ok(self.state(root))
    }

    async fn turn_on_ssh(&self) -> &'static str {
        let e = &self.0.env;
        if self.0.ssh.scan("127.0.0.1", e.ssh_port).await.is_ok() {
            return "already";
        }
        match e.installer.run(&os::ssh_on(e.os)).await {
            Ok(()) => "done",
            Err(_) => "refused",
        }
    }

    async fn serve(
        self,
        listener: TcpListener,
        cfg: Arc<rustls::ServerConfig>,
        mine: [u8; 32],
        win: Arc<Mutex<Window>>,
        cancel: CancellationToken,
    ) {
        let room = Arc::new(Semaphore::new(AT_ONCE));
        while !lock(&win).closed(now_ms()) {
            let got = tokio::select! {
                () = cancel.cancelled() => break,
                r = tokio::time::timeout(Duration::from_secs(1), listener.accept()) => r,
            };
            let Ok(Ok((tcp, _))) = got else { continue };
            let Ok(permit) = room.clone().try_acquire_owned() else {
                continue;
            };
            let (me, cfg, win) = (self.clone(), cfg.clone(), win.clone());
            tokio::spawn(async move {
                let host = Door(me.clone());
                let out = pair::accept(tcp, cfg, mine, &win, &host, &now_ms).await;
                {
                    let mut s = lock(&me.0.shared);
                    (s.peer, s.code, s.answer) = (None, None, None);
                    if let Ok(name) = out {
                        s.paired = Some(name);
                    }
                }
                me.0.changed.notify_waiters();
                drop(permit);
            });
        }
        let mut s = lock(&self.0.shared);
        s.live = None;
        s.peer = None;
    }

    /// The person's answer on the lend screen: the codes match and lend it, or they do not.
    pub fn answer(&self, yes: bool) {
        lock(&self.0.shared).answer = Some(yes);
        self.0.changed.notify_waiters();
    }

    /// Close the window; with `revoke`, every key boopis authorized is taken out and lending is off.
    #[allow(clippy::missing_errors_doc)] // `Io` when a file cannot be written.
    pub async fn close(&self, root: &Path, revoke: bool) -> Result<Value> {
        if let Some(l) = lock(&self.0.shared).live.take() {
            l.cancel.cancel();
            lock(&l.win).close();
        }
        {
            let mut s = lock(&self.0.shared);
            (s.peer, s.code, s.answer) = (None, None, None);
        }
        if revoke {
            self.take(None).await?;
            save(root, &Saved::default())?;
            lock(&self.0.shared).paired = None;
        }
        Ok(self.state(root))
    }

    /// Take out one computer's key, from this side.
    #[allow(clippy::missing_errors_doc)] // `Io` when a file cannot be written.
    pub async fn revoke(&self, root: &Path, tag: &str) -> Result<()> {
        self.take(Some(tag)).await?;
        let mut saved = load(root);
        saved.peers.retain(|p| p.tag != tag);
        save(root, &saved)
    }

    async fn is_admin(&self) -> bool {
        let e = &self.0.env;
        match (e.os, e.admin) {
            (Os::Windows, Some(a)) => a,
            (Os::Windows, None) => os::in_admins(&os::whoami().await),
            _ => false,
        }
    }

    /// Put the key in: in the user's own file, or on Windows for an administrator, in the administrators' file through UAC.
    async fn put(&self, kind: &str, blob: &str) -> std::result::Result<(), String> {
        if self.is_admin().await {
            let steps = os::admin_add(kind, blob).ok_or("The key is not valid.")?;
            return self.0.env.installer.run(&steps).await;
        }
        keys::edit(&self.0.env.authorized, |t| keys::add(t, kind, blob)).map_err(|e| e.to_string())
    }

    /// Take out the key `tag`, or every one boopis wrote.
    async fn take(&self, tag: Option<&str>) -> Result<()> {
        if self.is_admin().await {
            let steps = os::admin_remove(tag)
                .ok_or_else(|| Error::Io("The key is not valid.".to_owned()))?;
            return self.0.env.installer.run(&steps).await.map_err(Error::Io);
        }
        Ok(keys::edit(&self.0.env.authorized, |t| match tag {
            Some(g) => keys::remove(t, g),
            None => keys::remove_all(t),
        })?)
    }

    /// How this computer is advertised and found.
    #[must_use]
    pub fn discovery(&self) -> &dyn Discovery {
        self.0.env.discovery.as_ref()
    }

    /// The tags of the computers that were sent bots here.
    #[must_use]
    pub fn peers(&self, root: &Path) -> Vec<String> {
        load(root).peers.into_iter().map(|p| p.tag).collect()
    }
}

/// The pairing's hooks into the lend screen.
struct Door(Lend);

#[async_trait]
impl Host for Door {
    async fn shown(&self, peer: &str, code: &str) {
        let mut s = lock(&self.0.0.shared);
        s.peer = Some(peer.to_owned());
        s.code = Some(code.to_owned());
        s.answer = None;
    }

    async fn approved(&self, peer: &str, within: Duration) -> bool {
        let end = tokio::time::Instant::now() + within;
        lock(&self.0.0.shared).peer = Some(peer.to_owned());
        loop {
            let waiting = self.0.0.changed.notified();
            tokio::pin!(waiting);
            waiting.as_mut().enable();
            let said = lock(&self.0.0.shared).answer.take();
            if let Some(a) = said {
                lock(&self.0.0.shared).peer = None;
                return a;
            }
            if tokio::time::timeout_at(end, waiting).await.is_err() {
                lock(&self.0.0.shared).peer = None;
                return false;
            }
        }
    }

    async fn offer(&self, local: std::net::IpAddr) -> std::result::Result<Offer, String> {
        let e = &self.0.0.env;
        let keys = self
            .0
            .0
            .ssh
            .scan("127.0.0.1", e.ssh_port)
            .await
            .map(|t| super::parse_scan(&t))
            .unwrap_or_default();
        let adapter = match &e.adapter {
            Some(a) => a.clone(),
            None => adapter::read(e.os).await,
        };
        Ok(Offer {
            name: self.0.who().0,
            user: self.0.who().1,
            os: os::word(e.os).to_owned(),
            port: e.ssh_port,
            addresses: vec![local.to_string()],
            host_keys: keys
                .iter()
                .map(|k| format!("{} {}", k.kind, k.blob))
                .collect(),
            mac: adapter.as_ref().map(|a| a.mac.clone()),
            broadcast: adapter.and_then(|a| a.broadcast).map(|b| b.to_string()),
        })
    }

    async fn authorize(
        &self,
        peer: &str,
        key: &(String, String),
    ) -> std::result::Result<(), String> {
        let root = lock(&self.0.0.root).clone();
        let mut saved = load(&root);
        if saved.peers.len() >= MAX_PEERS {
            return Err("That is as many computers as boopis keeps.".to_owned());
        }
        self.0.put(&key.0, &key.1).await?;
        let tag = keys::tag_of(&key.1);
        saved.peers.retain(|p| p.tag != tag);
        saved.peers.push(Peer {
            tag,
            name: peer.to_owned(),
            at: super::now(),
        });
        save(&root, &saved).map_err(|e| e.to_string())
    }
}
