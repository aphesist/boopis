use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use serde_json::{Value, json};

use super::container::{Containers, Detected, Layers, Runtime, pick, runtime_name};
use super::install::{Installer, MAC_TERMINAL, Os, Plan, Setup, Step, plan_for};
use super::ssh::{CHANGED, Ssh, check_args, reason};
use super::*;
use crate::bots::{Engine, Layout};
use crate::secrets::store::{MemoryStore, SecretStore};

/// The engine's `config get/set/unset` over a map per home.
#[derive(Default)]
struct FakeEngine {
    config: Mutex<BTreeMap<(PathBuf, String), Value>>,
    /// Every `config set` fails while this is true.
    fails: Mutex<bool>,
}

impl FakeEngine {
    /// The home's `config.yaml` as the engine would leave it: what was set, nested (presence is read from the file).
    fn write_file(&self, home: &Path) {
        let mut tree = json!({});
        for ((h, key), v) in self.config.lock().unwrap().iter() {
            if h == home {
                let mut at = &mut tree;
                for part in key.split('.') {
                    at = at.as_object_mut().unwrap().entry(part).or_insert(json!({}));
                }
                *at = v.clone();
            }
        }
        if home.is_dir() {
            std::fs::write(
                home.join("config.yaml"),
                serde_norway::to_string(&tree).unwrap(),
            )
            .unwrap();
        }
    }
    fn get(&self, home: &Path, key: &str) -> Option<Value> {
        self.config
            .lock()
            .unwrap()
            .get(&(home.to_path_buf(), key.to_owned()))
            .cloned()
    }
}

#[async_trait]
impl Engine for FakeEngine {
    async fn config_get(&self, home: &Path, key: &str) -> crate::error::Result<Option<Value>> {
        Ok(self.get(home, key))
    }
    async fn config_set(&self, home: &Path, key: &str, value: &str) -> crate::error::Result<()> {
        if *self.fails.lock().unwrap() {
            return Err(crate::error::Error::Io("the engine would not".into()));
        }
        self.config
            .lock()
            .unwrap()
            .insert((home.to_path_buf(), key.to_owned()), json!(value));
        self.write_file(home);
        Ok(())
    }
    async fn config_unset(&self, home: &Path, key: &str) -> crate::error::Result<()> {
        self.config
            .lock()
            .unwrap()
            .remove(&(home.to_path_buf(), key.to_owned()));
        self.write_file(home);
        Ok(())
    }
    async fn enable_plugin(&self, _: &Path, _: &str) -> crate::error::Result<()> {
        Ok(())
    }
    async fn call(&self, _: &Path, _: &str, _: Value) -> crate::error::Result<Value> {
        Ok(json!({}))
    }
    async fn reload_plugins(&self, _: &Path, _: &Path) -> crate::error::Result<()> {
        Ok(())
    }
    async fn restart_when_idle(&self, _: &Path) -> crate::error::Result<bool> {
        Ok(true)
    }
}

const ED: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";
const OTHER: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIBBBqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";

/// OpenSSH scripted: the keys a scan gives, and what a login says.
struct FakeSsh {
    blob: Mutex<String>,
    login: Mutex<std::result::Result<(), String>>,
}

impl FakeSsh {
    fn new() -> Self {
        Self {
            blob: Mutex::new(ED.to_owned()),
            login: Mutex::new(Ok(())),
        }
    }
}

#[async_trait]
impl Ssh for FakeSsh {
    async fn scan(&self, host: &str, _port: u16) -> std::result::Result<String, String> {
        Ok(format!(
            "# {host}:22 SSH-2.0-OpenSSH\n{host} ssh-ed25519 {}\n",
            self.blob.lock().unwrap()
        ))
    }
    async fn keygen(&self, path: &Path, comment: &str) -> std::result::Result<String, String> {
        std::fs::write(
            path,
            "-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n-----END OPENSSH PRIVATE KEY-----\n",
        )
        .unwrap();
        let public = format!("ssh-ed25519 {ED} {comment}\n");
        std::fs::write(path.with_extension("pub"), &public).unwrap();
        Ok(public)
    }
    async fn check(&self, _: &Server, _: &Path) -> std::result::Result<(), String> {
        self.login.lock().unwrap().clone()
    }
}

/// A container runtime scripted: what is found, and whether the image is there.
struct FakeContainers {
    found: Mutex<Detected>,
    image: Mutex<bool>,
}

impl FakeContainers {
    fn new(found: Detected) -> Arc<Self> {
        Arc::new(Self {
            found: Mutex::new(found),
            image: Mutex::new(false),
        })
    }
}

fn docker() -> Runtime {
    Runtime {
        name: "Docker".into(),
        program: "docker".into(),
    }
}

#[async_trait]
impl Containers for FakeContainers {
    async fn runtime(&self) -> Detected {
        self.found.lock().unwrap().clone()
    }
    async fn has_image(&self, _: &Runtime, _: &str) -> bool {
        *self.image.lock().unwrap()
    }
    async fn pull(
        &self,
        _: &Runtime,
        _: &str,
        _: &(dyn Fn(u64, Option<u64>) + Send + Sync),
    ) -> std::result::Result<(), String> {
        *self.image.lock().unwrap() = true;
        Ok(())
    }
}

/// An installer scripted: its plan, what its steps were, and how they end. It makes the runtime appear when `then` is set.
struct FakeInstaller {
    plan: Plan,
    ran: Mutex<Vec<Vec<Step>>>,
    ends: std::result::Result<(), String>,
    then: Option<(Arc<FakeContainers>, Detected)>,
}

#[async_trait]
impl Installer for FakeInstaller {
    fn plan(&self) -> Plan {
        self.plan.clone()
    }
    async fn run(&self, steps: &[Step]) -> std::result::Result<(), String> {
        self.ran.lock().unwrap().push(steps.to_vec());
        assert!(
            self.ends != Err("panic".to_owned()),
            "an install that panics"
        );
        if self.ends.is_ok()
            && let Some((c, d)) = &self.then
        {
            *c.found.lock().unwrap() = d.clone();
        }
        self.ends.clone()
    }
}

pub(in crate::places) struct Fixture {
    _tmp: tempfile::TempDir,
    pub(in crate::places) root: PathBuf,
    layout: Layout,
    engine: FakeEngine,
    ssh: Arc<FakeSsh>,
    pub(in crate::places) secrets: Arc<MemoryStore>,
    containers: Arc<FakeContainers>,
    pub(in crate::places) places: Arc<Places>,
}

pub(in crate::places) fn fixture() -> Fixture {
    fixture_with(FakeContainers::new(Detected::None))
}

fn fixture_with(containers: Arc<FakeContainers>) -> Fixture {
    fixture_installing(containers, None)
}

fn fixture_installing(
    containers: Arc<FakeContainers>,
    installer: Option<Arc<FakeInstaller>>,
) -> Fixture {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("engine");
    for bot in ["kai", "lia", "boopis"] {
        std::fs::create_dir_all(root.join("profiles").join(bot)).unwrap();
    }
    let ssh = Arc::new(FakeSsh::new());
    let secrets = Arc::new(MemoryStore::default());
    let mut places = Places::new(secrets.clone(), ssh.clone(), containers.clone());
    if let Some(i) = installer {
        places = places.with_installer(i);
    }
    let places = Arc::new(places);
    Fixture {
        layout: Layout::new(root.clone(), &[]),
        root,
        _tmp: tmp,
        engine: FakeEngine::default(),
        ssh,
        secrets,
        containers,
        places,
    }
}

fn form(name: &str) -> NewServer {
    NewServer {
        name: name.into(),
        host: "vps.example.org".into(),
        port: Some(2222),
        user: "deploy".into(),
        key_path: None,
        folder: None,
    }
}

#[test]
fn a_fingerprint_is_openssh_s_sha256_line() {
    let k = HostKey {
        kind: "ssh-ed25519".into(),
        blob: ED.into(),
    };
    let f = k.fingerprint().unwrap();
    assert!(
        f.starts_with("SHA256:") && !f.ends_with('=') && f.len() == 50,
        "{f}"
    );
    assert!(!f.contains('-') && !f.contains('_'), "standard base64: {f}");
    assert_eq!(
        HostKey {
            kind: "x".into(),
            blob: "not base64!".into()
        }
        .fingerprint(),
        None
    );
}

#[test]
fn a_scan_keeps_keys_and_shows_the_strongest() {
    let keys = parse_scan(&format!(
        "# comment\nh ssh-rsa {ED}\nh ssh-ed25519 {OTHER}\njunk\nh ssh-ed25519 {OTHER}\n"
    ));
    assert_eq!(keys.len(), 2);
    assert_eq!(preferred(&keys).unwrap().kind, "ssh-ed25519");
}

#[test]
fn the_form_cannot_become_an_option_of_ssh() {
    let mut f = form("vps");
    assert!(check_new(&f).is_ok());
    for (host, user) in [
        ("-oProxyCommand=x", "deploy"),
        ("vps.example.org", "-l"),
        ("vps example", "deploy"),
        ("", "a"),
    ] {
        f.host = host.into();
        f.user = user.into();
        let e = check_new(&f).unwrap_err();
        assert_eq!(e.code(), "hx.invalid_params");
        assert!(e.to_string().split_whitespace().count() <= 12, "{e}");
    }
    let mut f = form("vps");
    f.key_path = Some("relative/key".into());
    assert!(check_new(&f).is_err());
    f.key_path = None;
    f.folder = Some("work".into());
    assert!(check_new(&f).is_err());
}

#[test]
fn ids_are_slugs_and_unique() {
    let taken = vec![];
    assert_eq!(id_for("My VPS!", &taken), "server-my-vps");
    assert_eq!(id_for("!!!", &taken), "server-server");
}

#[test]
fn ssh_s_words_become_one_short_line() {
    for (stderr, status, want) in [
        (
            "@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@",
            Some(255),
            CHANGED,
        ),
        (
            "deploy@h: Permission denied (publickey).",
            Some(255),
            "The server refused the key.",
        ),
        (
            "ssh: connect to host h port 22: Connection refused",
            Some(255),
            "Nothing answers on that port.",
        ),
        (
            "ssh: Could not resolve hostname h: Name or service not known",
            Some(255),
            "That host name is not known.",
        ),
        (
            "ssh: connect to host h port 22: Connection timed out",
            Some(255),
            "The server did not answer.",
        ),
        ("", Some(97), "The server has no bash."),
        (
            "something else",
            Some(255),
            "The server could not be reached.",
        ),
    ] {
        assert_eq!(reason(stderr, status), want);
        assert!(want.split_whitespace().count() <= 10);
    }
}

#[test]
fn the_test_logs_in_like_the_engine_against_the_trusted_keys_only() {
    let s = Server {
        id: "server-vps".into(),
        name: "vps".into(),
        host: "h".into(),
        port: 2222,
        user: "deploy".into(),
        key: Key::File { path: "/k".into() },
        folder: "~".into(),
        trusted: vec![],
        seen: vec![],
        tested: None,
        set_up: None,
        paired: None,
        unfinished: false,
    };
    let args = check_args(&s, Path::new("/kh")).join(" ");
    for want in [
        "BatchMode=yes",
        "StrictHostKeyChecking=yes",
        "UserKnownHostsFile=/kh",
        "-p 2222",
        "-i /k",
        "deploy@h",
    ] {
        assert!(args.contains(want), "{args}");
    }
    assert!(!args.contains("accept-new"));
}

#[test]
fn layers_are_counted_from_docker_s_lines() {
    let mut l = Layers::default();
    l.line("desktop: Pulling from nousresearch/hermes-sandbox");
    l.line("a1: Pulling fs layer");
    l.line("b2: Pulling fs layer");
    assert_eq!(l.line("a1: Pull complete"), (1, Some(2)));
    assert_eq!(l.line("b2: Already exists"), (2, Some(2)));
}

#[tokio::test]
async fn a_made_key_goes_to_the_secret_store_and_its_public_half_is_shown() {
    let f = fixture();
    let v = f.places.add_server(&f.root, &form("vps")).await.unwrap();
    assert_eq!(v["state"], "untested");
    assert!(
        v["public_key"]
            .as_str()
            .unwrap()
            .starts_with("ssh-ed25519 ")
    );
    assert!(v["fingerprint"].as_str().unwrap().starts_with("SHA256:"));
    let id = v["id"].as_str().unwrap();
    assert!(
        f.secrets
            .get(SECRET_SERVICE, id)
            .unwrap()
            .unwrap()
            .contains("PRIVATE KEY")
    );
    let path = keys_dir(&f.root).join(id);
    assert!(path.is_file() && !path.with_extension("pub").exists());
    // a key file that went missing is written again from the store
    std::fs::remove_file(&path).unwrap();
    f.places.restore_keys(&f.root).await;
    assert!(path.is_file());
}

#[tokio::test]
async fn trust_on_first_use_then_a_changed_key_is_refused() {
    let f = fixture();
    let v = f.places.add_server(&f.root, &form("vps")).await.unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    // pinned at the first connection, with nothing asked
    assert_eq!(v["state"], "untested");
    assert!(
        std::fs::read_to_string(known_hosts(&f.root))
            .unwrap()
            .starts_with("[vps.example.org]:2222 ssh-ed25519 ")
    );
    assert_eq!(f.places.test(&f.root, &id).await.unwrap()["state"], "ok");
    *f.ssh.blob.lock().unwrap() = OTHER.to_owned();
    let v = f.places.test(&f.root, &id).await.unwrap();
    assert_eq!(
        (v["state"].as_str(), v["reason"].as_str()),
        (Some("failed"), Some(CHANGED))
    );
}

#[tokio::test]
async fn a_bot_on_a_server_gets_the_engine_s_keys_and_its_folder_back_at_home() {
    let f = fixture();
    let v = f.places.add_server(&f.root, &form("vps")).await.unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    let home = f.layout.home("kai").unwrap();
    f.engine
        .config_set(&home, "terminal.cwd", "/home/me/proj")
        .await
        .unwrap();
    assign(&f.engine, &f.layout, "kai", &id).await.unwrap();
    for (k, want) in [
        ("terminal.backend", "ssh"),
        ("terminal.ssh_host", "vps.example.org"),
        ("terminal.ssh_user", "deploy"),
        ("terminal.ssh_port", "2222"),
        ("terminal.cwd", "~"),
    ] {
        assert_eq!(f.engine.get(&home, k), Some(json!(want)), "{k}");
    }
    assert!(
        f.engine
            .get(&home, "terminal.ssh_key")
            .unwrap()
            .as_str()
            .unwrap()
            .ends_with(&id)
    );
    assert_eq!(Record::load(&f.root).bots_on(&id), ["kai"]);
    // removing it is refused while kai works there
    assert_eq!(
        f.places.forget(&f.root, &id).await.unwrap_err().code(),
        "hx.places.in_use"
    );
    assign(&f.engine, &f.layout, "kai", HERE).await.unwrap();
    assert_eq!(
        f.engine.get(&home, "terminal.backend"),
        Some(json!("local"))
    );
    assert_eq!(
        f.engine.get(&home, "terminal.cwd"),
        Some(json!("/home/me/proj"))
    );
    assert_eq!(f.engine.get(&home, "terminal.ssh_host"), None);
    f.places.forget(&f.root, &id).await.unwrap();
    assert!(Record::load(&f.root).servers.is_empty());
    assert_eq!(f.secrets.get(SECRET_SERVICE, &id).unwrap(), None);
    // every key boopis writes is on the named list
    let written: Vec<String> = f
        .engine
        .config
        .lock()
        .unwrap()
        .keys()
        .map(|(_, k)| k.clone())
        .collect();
    assert!(
        written.iter().all(|k| KEYS.contains(&k.as_str())),
        "{written:?}"
    );
}

#[tokio::test]
async fn the_container_place_pins_the_engine_s_default_image() {
    let f = fixture();
    assign(&f.engine, &f.layout, "kai", CONTAINER)
        .await
        .unwrap();
    let home = f.layout.home("kai").unwrap();
    assert_eq!(
        f.engine.get(&home, "terminal.backend"),
        Some(json!("docker"))
    );
    assert_eq!(
        f.engine.get(&home, "terminal.docker_image"),
        Some(json!(IMAGE))
    );
    assign(&f.engine, &f.layout, "kai", HERE).await.unwrap();
    assert_eq!(f.engine.get(&home, "terminal.docker_image"), None);
}

#[tokio::test]
async fn a_new_bot_takes_the_default_once_and_the_main_bot_keeps_its_own() {
    let f = fixture();
    let v = f.places.add_server(&f.root, &form("vps")).await.unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    f.places.set_default(&f.root, &id).await.unwrap();
    // not tested yet: the new bot stays here
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    assert_eq!(Record::load(&f.root).bots["kai"].place, HERE);
    // it is not new any more: a later default does not move it
    f.places.test(&f.root, &id).await.unwrap();
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    assert_eq!(Record::load(&f.root).bots["kai"].place, HERE);
    // a bot made now goes to the tested server
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "lia").await,
        None
    );
    assert_eq!(Record::load(&f.root).bots["lia"].place, id);
    let lia = f.layout.home("lia").unwrap();
    assert_eq!(f.engine.get(&lia, "terminal.backend"), Some(json!("ssh")));
    assert_eq!(
        adopt_default(
            &f.engine,
            &f.layout,
            &*f.containers,
            crate::bots::main::NAME
        )
        .await,
        None
    );
    assert!(
        !Record::load(&f.root)
            .bots
            .contains_key(crate::bots::main::NAME)
    );
}

mod carry;
mod connect;
mod guard;
mod lend;
mod oshosts;
mod pair;
mod powershell;
#[cfg(unix)]
mod put;
mod runtime;
mod russh_login;
mod setup;
mod setup_args;
mod setup_cancel;
#[cfg(unix)]
mod tunnel;
#[cfg(unix)]
mod tunnel_guard;
mod waiting;
mod yours;
