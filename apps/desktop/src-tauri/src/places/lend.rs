//! Lending this computer (ADR-0067, spec 2d): on the person's yes, SSH is turned on where it can be (the system asks for the
//! password), the code window opens, and a computer that proved the code gets a restricted key. Each step stands alone.

pub mod adapter;
pub mod docker;
mod door;
pub mod gateway;
pub mod keys;
pub mod os;
pub mod wol;

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::{Notify, Semaphore};
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

use super::install::{Installer, Os};
use super::pair::discover::{Advert, Discovery};
use super::pair::window::Window;
use super::pair::{self, tls};
use super::ssh::Ssh;
use super::yours::relay::serve::{Env as RelayEnv, Relay};
use super::yours::relay::table::Table;
use crate::error::{Error, Result};

const SAVED: &str = "lend.json";
const MAX_PEERS: usize = 32;
const AT_ONCE: usize = 8;
/// How long `serve` rests after the system refuses a connection, so that a failing socket is not asked in a loop.
const REST: Duration = Duration::from_millis(250);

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
    /// The Linux adapter whose wake-on-LAN is turned on (`ip -j addr`'s first Ethernet one that is up); `None`: read it from the system.
    pub ifname: Option<Option<String>>,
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
            ifname: None,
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
    /// The `open` that is turning SSH on and has the slot, by its number: a second `open` waits for the first's outcome.
    opening: Option<u64>,
    epoch: u64,
    peer: Option<String>,
    code: Option<String>,
    answer: Option<bool>,
    paired: Option<String>,
    ssh: &'static str,
    wake: &'static str,
    docker: &'static str,
    port: u16,
}

struct Inner {
    env: Env,
    ssh: Arc<dyn Ssh>,
    relay: Arc<Relay>,
    root: Mutex<PathBuf>,
    shared: Mutex<Shared>,
    changed: Notify,
    /// Held while a key goes in or out of the file, so that a key is not added after the revoke that was meant to remove it.
    keys: tokio::sync::Mutex<()>,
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
        crate::hermes::children::person(&mut std::process::Command::new("hostname"))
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
            relay: Arc::new(Relay::new(RelayEnv::system())),
            root: Mutex::default(),
            shared: Mutex::default(),
            changed: Notify::new(),
            keys: tokio::sync::Mutex::new(()),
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
        json!({ "on": load(root).on, "open": open, "code": code, "port": s.port, "peer": s.peer, "ended": ended, "paired": s.paired, "ssh": s.ssh, "wake": s.wake, "docker": s.docker })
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
    pub async fn open(&self, root: &Path, docker: bool) -> Result<Value> {
        let ticket = {
            let mut s = lock(&self.0.shared);
            if s.live.is_some() || s.opening.is_some() {
                drop(s);
                return Ok(self.state(root));
            }
            s.epoch += 1;
            s.opening = Some(s.epoch);
            s.epoch
        };
        let out = self.start(root, ticket, docker).await;
        let mut s = lock(&self.0.shared);
        if s.opening == Some(ticket) {
            s.opening = None;
        }
        drop(s);
        out
    }

    async fn start(&self, root: &Path, ticket: u64, docker: bool) -> Result<Value> {
        *lock(&self.0.root) = root.to_path_buf();
        let ssh = self.turn_on_ssh().await;
        let (wake, docker) = (self.turn_on_wake().await, self.install_docker(docker).await);
        if lock(&self.0.shared).opening != Some(ticket) {
            // closed while the system was asking: nothing opens, and the relay is not started again
            return Ok(self.state(root));
        }
        self.relay_up(root).await;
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
            if s.opening != Some(ticket) {
                drop(s);
                return Ok(self.state(root));
            }
            s.opening = None;
            s.live = Some(Live {
                win: win.clone(),
                cancel: cancel.clone(),
                _advert: advert,
            });
            (s.ssh, s.wake, s.docker) = (ssh, wake, docker);
            s.port = port;
            (s.peer, s.code, s.answer, s.paired) = (None, None, None, None);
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
        let mut tasks = JoinSet::new();
        while !lock(&win).closed(now_ms()) {
            while tasks.try_join_next().is_some() {}
            let got = tokio::select! {
                () = cancel.cancelled() => break,
                r = tokio::time::timeout(Duration::from_secs(1), listener.accept()) => r,
            };
            let tcp = match got {
                Ok(Ok((tcp, _))) => tcp,
                Ok(Err(_)) => {
                    tokio::time::sleep(REST).await;
                    continue;
                }
                Err(_) => continue,
            };
            let Ok(permit) = room.clone().try_acquire_owned() else {
                continue;
            };
            let (me, cfg, win, cancel) = (self.clone(), cfg.clone(), win.clone(), cancel.clone());
            tasks.spawn(async move {
                let host = door::Door::new(me.clone(), cancel.clone());
                let out = pair::accept(tcp, cfg, mine, &win, &host, &now_ms, &cancel).await;
                {
                    let mut s = lock(&me.0.shared);
                    // only the attempt on show clears the screen: a connection that never got a code leaves it as it is
                    if host.showed() {
                        (s.peer, s.code, s.answer) = (None, None, None);
                    }
                    if let Ok(name) = out {
                        s.paired = Some(name);
                    }
                }
                me.0.changed.notify_waiters();
                drop(permit);
            });
        }
        // turned off: what is in flight stops with it; closed on its own (a pair, the lockout, the clock): it finishes
        if cancel.is_cancelled() {
            tasks.abort_all();
        } else {
            tasks.detach_all();
        }
        let mut s = lock(&self.0.shared);
        if s.live.as_ref().is_some_and(|l| Arc::ptr_eq(&l.win, &win)) {
            s.live = None;
            s.peer = None;
        }
    }

    /// The person's answer on the lend screen, to the attempt that shows `code`: the codes match and lend it, or they do not. An
    /// answer to a code that is not on show (an attempt that is over, or none yet) is not taken; whether it was is returned.
    #[allow(clippy::must_use_candidate)] // the screen has nothing to say to a stale click
    pub fn answer(&self, code: &str, yes: bool) -> bool {
        {
            let mut s = lock(&self.0.shared);
            if s.code.as_deref() != Some(code) {
                return false;
            }
            s.answer = Some(yes);
        }
        self.0.changed.notify_waiters();
        true
    }

    /// Close the window; with `revoke`, every key boopis authorized is taken out and lending is off.
    #[allow(clippy::missing_errors_doc)] // `Io` when a file cannot be written.
    pub async fn close(&self, root: &Path, revoke: bool) -> Result<Value> {
        {
            let mut s = lock(&self.0.shared);
            s.opening = None;
            if let Some(l) = s.live.take() {
                l.cancel.cancel();
                lock(&l.win).close();
            }
            (s.peer, s.code, s.answer) = (None, None, None);
        }
        if revoke {
            self.take(None).await?;
            self.0.relay.stop();
            Table::at(root).unpin_all();
            save(root, &Saved::default())?;
            lock(&self.0.shared).paired = None;
        }
        Ok(self.state(root))
    }

    /// Take out one computer's key, from this side.
    #[allow(clippy::missing_errors_doc)] // `Io` when a file cannot be written.
    pub async fn revoke(&self, root: &Path, tag: &str) -> Result<()> {
        self.take(Some(tag)).await?;
        Table::at(root).unpin(tag);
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
        let _held = self.0.keys.lock().await;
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

    /// This computer's relay, which wakes the computers paired with the ones that ask it.
    #[must_use]
    pub fn relay(&self) -> &Arc<Relay> {
        &self.0.relay
    }

    /// At start: a computer that was lent listens for its relay again, so the computers paired with it can ask it to wake others. That
    /// is all boopis does here: without boopis running there is no relay.
    pub async fn resume(&self, root: &Path) {
        if load(root).on {
            *lock(&self.0.root) = root.to_path_buf();
            self.relay_up(root).await;
        }
    }

    /// The relay listens, after the pins of keys that are no longer in the authorized keys are dropped. Where the keys cannot be
    /// read (or are in the administrators' file on Windows) the pins stay as they are.
    async fn relay_up(&self, root: &Path) {
        if !self.is_admin().await
            && let Some(text) = keys::read(&self.0.env.authorized)
        {
            Table::at(root).prune(|tag| keys::has(&text, tag));
        }
        self.0.relay.ensure(root).await;
    }

    /// The system this computer runs.
    #[must_use]
    pub fn os(&self) -> Os {
        self.0.env.os
    }

    /// What the installer can do for a container program here.
    #[must_use]
    pub fn plan(&self) -> super::install::Plan {
        self.0.env.installer.plan()
    }

    /// The adapter's name that waking is turned on for: Linux only, the environment's when it gave one.
    pub async fn ifname(&self) -> Option<String> {
        if self.0.env.os != Os::Linux {
            return None;
        }
        match &self.0.env.ifname {
            Some(n) => n.clone(),
            None => wol::ifname_here().await,
        }
    }

    /// This computer's adapter, as far as it can be read.
    pub async fn adapter(&self) -> Option<adapter::Adapter> {
        match &self.0.env.adapter {
            Some(a) => a.clone(),
            None => adapter::read(self.0.env.os).await,
        }
    }

    /// [`Self::adapter`] with its default gateway's MAC read from the neighbour table, unless the environment gave the adapter.
    pub async fn adapter_with_gateway(&self) -> Option<adapter::Adapter> {
        if let Some(a) = &self.0.env.adapter {
            return a.clone();
        }
        let mut a = adapter::read(self.0.env.os).await?;
        a.gateway = gateway::read(self.0.env.os).await;
        Some(a)
    }

    /// Turn waking over the network on where the system allows it: `done`, `refused` (the prompt was dismissed) or `none`.
    async fn turn_on_wake(&self) -> &'static str {
        let e = &self.0.env;
        let name = self.ifname().await;
        match wol::steps(e.os, name.as_deref()) {
            None => "none",
            Some(steps) => match e.installer.run(&steps).await {
                Ok(()) => "done",
                Err(_) => "refused",
            },
        }
    }

    /// Put a container program on this computer when the person chose it: `done`, `refused`, `manual` or `skipped`.
    async fn install_docker(&self, chosen: bool) -> &'static str {
        if !chosen {
            return "skipped";
        }
        match docker::steps(&self.0.env.installer.plan()) {
            None => "manual",
            Some(steps) => match self.0.env.installer.run(&steps).await {
                Ok(()) => "done",
                Err(_) => "refused",
            },
        }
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
