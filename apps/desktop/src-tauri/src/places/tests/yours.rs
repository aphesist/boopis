//! Pairing between two host instances over loopback in one test: this computer and a lent one, each with its own record, the
//! lent one's SSH and the system's prompts replaced, so nothing here touches the real system or a real `~/.ssh`.

use std::time::Duration;
use tokio::io::AsyncWriteExt;

use super::*;
use crate::places::install::{Os, plan_for};
use crate::places::lend::adapter::Adapter;
use crate::places::lend::{Env, keys};
use crate::places::pair::discover::{Advert, Discovery, Found};
use crate::places::pair::tls;
use crate::places::setup::run::{Exit, OnLine, Remote};

struct Quiet;
impl Advert for Quiet {}

struct NoNetwork;

#[async_trait]
impl Discovery for NoNetwork {
    fn advertise(&self, _: &str, _: u16) -> std::result::Result<Box<dyn Advert>, String> {
        Ok(Box::new(Quiet))
    }
    async fn browse(&self, _: Duration) -> Vec<Found> {
        Vec::new()
    }
}

/// An SSH with nothing listening: its host keys cannot be read.
struct Down;

#[async_trait]
impl Ssh for Down {
    async fn scan(&self, _: &str, _: u16) -> std::result::Result<String, String> {
        Err("Connection refused".into())
    }
    async fn keygen(&self, _: &Path, _: &str) -> std::result::Result<String, String> {
        Err("no".into())
    }
    async fn check(&self, _: &Server, _: &Path) -> std::result::Result<(), String> {
        Ok(())
    }
}

#[derive(Default)]
struct Calls(Mutex<Vec<Vec<String>>>, Mutex<Option<(i32, String)>>);

#[async_trait]
impl Remote for Calls {
    async fn run(
        &self,
        args: &[String],
        _: &[u8],
        _: Duration,
        _: OnLine<'_>,
    ) -> std::result::Result<Exit, String> {
        self.0.lock().unwrap().push(args.to_vec());
        let (code, stderr) = self.1.lock().unwrap().clone().unwrap_or_default();
        Ok(Exit {
            code: Some(code),
            stderr,
        })
    }
}

struct Machine {
    _tmp: tempfile::TempDir,
    root: PathBuf,
    authorized: PathBuf,
    places: Places,
    ran: Arc<FakeInstaller>,
    calls: Arc<Calls>,
}

fn machine(ssh: Arc<dyn Ssh>, installs: std::result::Result<(), String>) -> Machine {
    machine_as(
        ssh,
        installs,
        ("aa:bb:cc:00:11:22", "192.168.1.255"),
        ("Mac mini", 22),
    )
}

/// A computer with this adapter (MAC, broadcast) and this name and SSH port; its relay listens on loopback and sends nowhere.
fn machine_as(
    ssh: Arc<dyn Ssh>,
    installs: std::result::Result<(), String>,
    (mac, broadcast): (&str, &str),
    (name, ssh_port): (&str, u16),
) -> Machine {
    machine_on(ssh, installs, (mac, broadcast, None), (name, ssh_port))
}

/// [`machine_as`] with the MAC of its network's gateway, too (`None`: not read).
fn machine_on(
    ssh: Arc<dyn Ssh>,
    installs: std::result::Result<(), String>,
    (mac, broadcast, gateway): (&str, &str, Option<&str>),
    (name, ssh_port): (&str, u16),
) -> Machine {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("engine");
    std::fs::create_dir_all(root.join("profiles")).unwrap();
    let authorized = tmp.path().join("home").join(".ssh").join("authorized_keys");
    let ran = Arc::new(FakeInstaller {
        plan: plan_for(Os::Linux, &|_| false),
        ran: Mutex::default(),
        ends: installs,
        then: None,
    });
    let env = Env {
        authorized: authorized.clone(),
        ssh_port,
        bind: "127.0.0.1:0".parse().unwrap(),
        os: Os::Linux,
        installer: ran.clone(),
        discovery: Arc::new(NoNetwork),
        ifname: Some(None),
        adapter: Some(Some(Adapter {
            mac: mac.into(),
            broadcast: Some(broadcast.parse().unwrap()),
            gateway: gateway.map(str::to_owned),
        })),
        who: Some((name.into(), "kai".into())),
        admin: None,
    };
    let calls = Arc::new(Calls::default());
    let places = Places::new(
        Arc::new(MemoryStore::default()),
        ssh,
        FakeContainers::new(Detected::None),
    )
    .with_lend(env)
    .with_remote(calls.clone());
    places.lend().relay().set_env(wake::loopback(None));
    Machine {
        _tmp: tmp,
        root,
        authorized,
        places,
        ran,
        calls,
    }
}

fn pair_of() -> (Machine, Machine) {
    (
        machine(Arc::new(FakeSsh::new()), Ok(())),
        machine(Arc::new(FakeSsh::new()), Ok(())),
    )
}

async fn open(lent: &Machine) -> String {
    let st = lent.places.lend().open(&lent.root, false).await.unwrap();
    assert_eq!(st["code"], Value::Null, "no code before someone asks");
    format!("127.0.0.1:{}", st["port"])
}

async fn code_on(s: impl Fn() -> Value) -> String {
    for _ in 0..400 {
        if let Some(c) = s()["code"].as_str() {
            return c.to_owned();
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("no code was shown: {}", s());
}

/// Pair `this` with the lent computer at `at`, the two people answering as told once both screens show a code. Returns the
/// result and the two codes as they were shown.
async fn drive(
    lent: &Machine,
    this: &Machine,
    at: &str,
    says: (bool, bool),
) -> (Result<Value>, (String, String)) {
    let pairing = this.places.pair(&this.root, Some(at), None);
    let people = async {
        let here = code_on(|| this.places.pairing().state()).await;
        let there = code_on(|| lent.places.lend().state(&lent.root)).await;
        this.places.pairing().answer(says.0);
        lent.places.lend().answer(&there, says.1);
        (here, there)
    };
    let (out, codes) = tokio::join!(pairing, people);
    (out, codes)
}

async fn settled(lent: &Machine, done: impl Fn(&Value) -> bool) -> Value {
    for _ in 0..200 {
        let s = lent.places.lend().state(&lent.root);
        if done(&s) {
            return s;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!(
        "the lend screen never got there: {}",
        lent.places.lend().state(&lent.root)
    );
}

mod guard;
mod net;
mod parts;
mod relay;
mod unpair;
mod wake;

#[tokio::test]
async fn two_hosts_pair_over_loopback_and_revoke_from_either_side() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    assert!(
        lent.ran.ran.lock().unwrap().is_empty(),
        "SSH was on already: no prompt"
    );
    let (out, (here, there)) = drive(&lent, &this, &at, (true, true)).await;
    assert_eq!(here, there, "both screens show the same six digits");
    assert!(
        here.len() == 6 && here.bytes().all(|b| b.is_ascii_digit()),
        "{here}"
    );
    let place = out.unwrap();
    assert_eq!(
        (
            place["id"].as_str(),
            place["kind"].as_str(),
            place["yours"].as_bool()
        ),
        (Some("server-mac-mini"), Some("server"), Some(true))
    );
    assert_eq!(
        (place["user"].as_str(), place["state"].as_str()),
        (Some("kai"), Some("ok"))
    );
    assert_eq!(
        place["fingerprint"],
        HostKey {
            kind: "ssh-ed25519".into(),
            blob: ED.into()
        }
        .fingerprint()
        .unwrap()
    );
    let r = Record::load(&this.root);
    let s = r.server("server-mac-mini").unwrap();
    let p = s.paired.clone().unwrap();
    assert_eq!(
        (p.mac.as_deref(), p.broadcast.as_deref(), p.os.as_str()),
        (Some("aa:bb:cc:00:11:22"), Some("192.168.1.255"), "linux")
    );
    assert_eq!(
        (s.host.as_str(), s.trusted.len(), s.folder.as_str()),
        ("127.0.0.1", 1, "~"),
        "its host key is pinned here"
    );
    // the lent computer authorized this computer's key, restricted, and nothing else came with it
    let text = std::fs::read_to_string(&lent.authorized).unwrap();
    assert_eq!(
        text,
        format!("restrict ssh-ed25519 {ED} boopis:{}\n", keys::tag_of(ED))
    );
    let st = settled(&lent, |s| s["paired"].is_string()).await;
    assert_eq!(st["open"], false, "the window closed with the pair");
    assert_eq!(st["code"], Value::Null, "and shows no code");
    assert_eq!(this.places.pairing().state()["step"], "idle");
    assert_eq!(lent.places.lend().peers(&lent.root), vec![keys::tag_of(ED)]);
    // removing the place here takes the key out of the lent computer, over the pinned, hardened ssh
    this.places
        .forget(&this.root, "server-mac-mini")
        .await
        .unwrap();
    let call = this.calls.0.lock().unwrap().last().cloned().unwrap();
    let cmd = call.last().unwrap();
    assert!(
        call.contains(&"StrictHostKeyChecking=yes".to_owned())
            && call.contains(&"BatchMode=yes".to_owned()),
        "{call:?}"
    );
    assert!(
        cmd.contains(&format!("boopis:{}", keys::tag_of(ED))) && cmd.contains("authorized_keys"),
        "{cmd}"
    );
    assert!(Record::load(&this.root).servers.is_empty());
    // and from the lent computer's side
    lent.places
        .lend()
        .revoke(&lent.root, &keys::tag_of(ED))
        .await
        .unwrap();
    assert_eq!(std::fs::read_to_string(&lent.authorized).unwrap(), "");
    assert!(lent.places.lend().peers(&lent.root).is_empty());
    let _ = lent.calls;
}

#[tokio::test]
async fn turning_lending_off_takes_every_key_out_and_leaves_the_person_s_own() {
    let (lent, this) = pair_of();
    std::fs::create_dir_all(lent.authorized.parent().unwrap()).unwrap();
    std::fs::write(&lent.authorized, "ssh-rsa AAAA person@home\n").unwrap();
    let at = open(&lent).await;
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
    assert_eq!(
        std::fs::read_to_string(&lent.authorized)
            .unwrap()
            .lines()
            .count(),
        2
    );
    let st = lent.places.lend().close(&lent.root, true).await.unwrap();
    assert_eq!(
        (st["on"].clone(), st["paired"].clone()),
        (false.into(), Value::Null)
    );
    assert_eq!(
        std::fs::read_to_string(&lent.authorized).unwrap(),
        "ssh-rsa AAAA person@home\n"
    );
}

#[tokio::test]
async fn three_ended_attempts_close_the_window_and_nothing_is_kept() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    for n in 1..=3u8 {
        let (out, (here, there)) = drive(&lent, &this, &at, (false, true)).await;
        assert_eq!(here, there);
        let e = out.unwrap_err();
        assert!(e.to_string().contains("The other computer said no."), "{e}");
        let st = settled(&lent, |s| s["ended"] == n && s["code"].is_null()).await;
        assert_eq!(st["open"], n < 3, "a mismatch ends only that attempt");
    }
    assert!(
        this.places.pair(&this.root, Some(&at), None).await.is_err(),
        "the window is closed: a fourth attempt cannot start"
    );
    assert!(
        Record::load(&this.root).servers.is_empty() && !lent.authorized.exists(),
        "nothing was paired or authorized"
    );
}

#[tokio::test]
async fn a_no_on_the_lent_computer_ends_the_attempt() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    let (out, _) = drive(&lent, &this, &at, (true, false)).await;
    let e = out.unwrap_err();
    assert!(e.to_string().contains("The other computer said no."), "{e}");
    let st = settled(&lent, |s| s["ended"] == 1 && s["code"].is_null()).await;
    assert_eq!(st["open"], true, "the window stays for another attempt");
    assert!(!lent.authorized.exists());
    let (out, _) = drive(&lent, &this, &at, (true, true)).await;
    assert!(out.is_ok(), "the next attempt has its own code");
}

#[tokio::test]
async fn a_relay_with_certificates_of_its_own_shows_the_two_people_different_codes() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    let relay = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let relay_at = relay.local_addr().unwrap().to_string();
    tokio::spawn(async move {
        let (client, _) = relay.accept().await.unwrap();
        let (to_client, to_lent) = (
            tls::Identity::make().unwrap(),
            tls::Identity::make().unwrap(),
        );
        let mut facing_client =
            tokio_rustls::TlsAcceptor::from(tls::server_config(&to_client).unwrap())
                .accept(client)
                .await
                .unwrap();
        let tcp = tokio::net::TcpStream::connect(at).await.unwrap();
        let name = rustls::pki_types::ServerName::try_from(tls::NAME).unwrap();
        let mut facing_lent =
            tokio_rustls::TlsConnector::from(tls::client_config(&to_lent).unwrap())
                .connect(name, tcp)
                .await
                .unwrap();
        let _ = tokio::io::copy_bidirectional(&mut facing_client, &mut facing_lent).await;
    });
    let (out, (here, there)) = drive(&lent, &this, &relay_at, (false, false)).await;
    assert_ne!(here, there, "the people see that the codes differ");
    assert!(out.is_err());
    settled(&lent, |s| s["ended"] == 1).await;
    assert!(!lent.authorized.exists() && Record::load(&this.root).servers.is_empty());
}

#[tokio::test]
async fn a_peer_that_sends_a_huge_frame_is_let_go_not_obeyed() {
    let this = machine(Arc::new(FakeSsh::new()), Ok(()));
    let evil = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = evil.local_addr().unwrap().to_string();
    tokio::spawn(async move {
        let (tcp, _) = evil.accept().await.unwrap();
        let id = tls::Identity::make().unwrap();
        let mut s = tokio_rustls::TlsAcceptor::from(tls::server_config(&id).unwrap())
            .accept(tcp)
            .await
            .unwrap();
        let _ = s.write_all(&[0xFF, 0xFF]).await;
        let _ = s.write_all(&vec![7u8; 70_000]).await;
        tokio::time::sleep(Duration::from_secs(2)).await;
    });
    let e = this
        .places
        .pair(&this.root, Some(&at), None)
        .await
        .unwrap_err();
    assert!(!e.to_string().is_empty());
    assert!(Record::load(&this.root).servers.is_empty());
}

#[tokio::test]
async fn a_refused_prompt_leaves_the_rest_of_the_lend_working() {
    let lent = machine(Arc::new(Down), Err("The password was not given.".into()));
    let st = lent.places.lend().open(&lent.root, false).await.unwrap();
    assert_eq!(st["ssh"], "refused");
    assert_eq!(
        lent.ran.ran.lock().unwrap().len(),
        1,
        "the system's prompt was asked for once"
    );
    assert_eq!(st["open"], true, "the window opened all the same");
}

#[tokio::test]
async fn a_lent_computer_with_no_ssh_key_to_show_is_not_added() {
    let lent = machine(Arc::new(Down), Ok(()));
    let this = machine(Arc::new(FakeSsh::new()), Ok(()));
    let at = open(&lent).await;
    let (out, _) = drive(&lent, &this, &at, (true, true)).await;
    let e = out.unwrap_err();
    assert!(e.to_string().contains("The server sent no key."), "{e}");
    assert!(Record::load(&this.root).servers.is_empty());
    assert!(
        !lent.authorized.exists(),
        "no key was authorized for a computer that could not be reached"
    );
}
