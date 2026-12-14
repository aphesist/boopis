//! A set-up server's gateway over the tunnel, with a fake `ssh` that answers as `tickets --serve` does and a fake gateway
//! where the forward would lead.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};

use super::setup::{Bare, FakeRemote, bare};
use super::*;
use crate::places::setup::run::{Exit, OnLine};
use crate::places::setup::{Remote, args};
use crate::places::tunnel::{Forwarder, Open, Tunnels};

const TICKET: &str = "Tkt-secret-9XrhLALJeN7OF6mOhizI";

/// What the fake gateway saw: each handshake's subprotocols and Origin, and each request's method and profile, by socket.
#[derive(Default)]
struct Seen {
    sockets: AtomicU32,
    shakes: Mutex<Vec<(Vec<String>, bool)>>,
    asks: Mutex<Vec<(u32, String, Option<String>)>>,
}

/// A forward that binds the local port itself and serves the fake gateway on it.
struct Serving {
    seen: Arc<Seen>,
    opened: AtomicU32,
    closed: Arc<AtomicU32>,
}

struct Task(tokio::task::JoinHandle<()>, Arc<AtomicU32>);

#[async_trait]
impl Open for Task {
    fn alive(&mut self) -> bool {
        !self.0.is_finished()
    }
    async fn close(self: Box<Self>, _: Duration) {
        self.0.abort();
        self.1.fetch_add(1, Ordering::SeqCst);
    }
}

#[async_trait]
impl Forwarder for Serving {
    async fn open(&self, _: &[String], local: u16) -> std::result::Result<Box<dyn Open>, String> {
        self.opened.fetch_add(1, Ordering::SeqCst);
        let listener = TcpListener::bind(("127.0.0.1", local))
            .await
            .map_err(|e| e.to_string())?;
        let seen = self.seen.clone();
        let task = tokio::spawn(async move {
            while let Ok((tcp, _)) = listener.accept().await {
                tokio::spawn(socket(tcp, seen.clone()));
            }
        });
        Ok(Box::new(Task(task, self.closed.clone())))
    }
}

async fn socket(tcp: tokio::net::TcpStream, seen: Arc<Seen>) {
    let n = seen.sockets.fetch_add(1, Ordering::SeqCst);
    #[allow(clippy::result_large_err)]
    let record = |req: &Request, mut resp: Response| {
        let offered: Vec<String> = req
            .headers()
            .get("Sec-WebSocket-Protocol")
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(", ").map(str::to_owned).collect())
            .unwrap_or_default();
        seen.shakes
            .lock()
            .unwrap()
            .push((offered, req.headers().contains_key("Origin")));
        resp.headers_mut().insert(
            "Sec-WebSocket-Protocol",
            "hermes-gateway-v1".parse().unwrap(),
        );
        Ok(resp)
    };
    let Ok(mut ws) = tokio_tungstenite::accept_hdr_async(tcp, record).await else {
        return;
    };
    let ready = json!({"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready","payload":{"skin":{}},"replay_epoch":"e1","seq":1}});
    let _ = ws.send(Message::text(ready.to_string())).await;
    while let Some(Ok(Message::Text(t))) = ws.next().await {
        let v: Value = serde_json::from_str(&t).unwrap();
        let method = v["method"].as_str().unwrap_or_default().to_owned();
        let profile = v["params"]["profile"].as_str().map(str::to_owned);
        seen.asks.lock().unwrap().push((n, method.clone(), profile));
        let result = match method.as_str() {
            "profiles.list" => json!({"profiles": [{"name": "iris"}, {"name": "moss"}]}),
            "plugin.boopis.bots.read" => json!({"bots": [{"name": "iris"}]}),
            "client.capabilities" => json!({"server_requests": ["approval"]}),
            "runtime.describe" => json!({"instance_id": "i", "capabilities": ["event-replay-v1"]}),
            _ => json!({}),
        };
        let _ = ws
            .send(Message::text(
                json!({"jsonrpc":"2.0","id":v["id"],"result":result}).to_string(),
            ))
            .await;
    }
}

/// `ssh` as the service user answers: a ticket for every request, the plugin's put, and the engine's settings.
struct Ssh {
    calls: Mutex<Vec<Vec<String>>>,
    tickets: AtomicU32,
    hello: Mutex<String>,
    stderr: Mutex<(String, i32)>,
    mode: Mutex<(String, i32)>,
}

impl Ssh {
    fn new() -> Arc<Self> {
        let hello =
            r#"{"endpoint":{"api_origin":"http://127.0.0.1:41234"},"protocol":1,"type":"hello"}"#;
        Arc::new(Self {
            calls: Mutex::default(),
            tickets: AtomicU32::new(0),
            hello: Mutex::new(hello.to_owned()),
            stderr: Mutex::new((String::new(), 0)),
            mode: Mutex::new((r#""manual""#.to_owned(), 0)),
        })
    }
    fn count(&self, word: &str) -> usize {
        self.calls
            .lock()
            .unwrap()
            .iter()
            .filter(|a| a.last().is_some_and(|l| l.contains(word)))
            .count()
    }
}

#[async_trait]
impl Remote for Ssh {
    async fn run(
        &self,
        a: &[String],
        _: &[u8],
        _: Duration,
        on_line: OnLine<'_>,
    ) -> std::result::Result<Exit, String> {
        self.calls.lock().unwrap().push(a.to_vec());
        let last = a.last().cloned().unwrap_or_default();
        if last.contains("gateway tickets --serve") {
            let (stderr, code) = self.stderr.lock().unwrap().clone();
            if code == 0 {
                on_line(&self.hello.lock().unwrap());
                let n = self.tickets.fetch_add(1, Ordering::SeqCst);
                on_line(&format!(
                    r#"{{"expires_in":30,"id":1,"ok":true,"ticket":"{TICKET}-{n}"}}"#
                ));
            }
            return Ok(Exit {
                code: Some(code),
                stderr,
            });
        }
        if last.contains("config get") {
            let (out, code) = self.mode.lock().unwrap().clone();
            on_line(&out);
            return Ok(Exit {
                code: Some(code),
                stderr: String::new(),
            });
        }
        Ok(Exit {
            code: Some(0),
            stderr: String::new(),
        })
    }
}

struct Rig {
    b: Bare,
    ssh: Arc<Ssh>,
    gw: Arc<Seen>,
    places: Arc<Places>,
    opened: Arc<Serving>,
    id: &'static str,
}

/// A server that was set up (its login is the service user, its plugin is `0.8.0`, the app's `0.9.0`), over a fake `ssh` and gateway.
async fn rig() -> Rig {
    let b = bare(FakeRemote::under_way(&[])).await;
    let id = "server-build-box";
    Record::update(&b.root, |r| {
        let s = r.servers.iter_mut().find(|s| s.id == id).unwrap();
        s.user = args::SERVICE_USER.to_owned();
        s.set_up = Some(SetUp {
            engine: "v0.23.2".into(),
            plugin: Some("0.8.0".into()),
            at: now(),
        });
        Ok(())
    })
    .unwrap();
    let (ssh, gw) = (Ssh::new(), Arc::new(Seen::default()));
    let fwd = Arc::new(Serving {
        seen: gw.clone(),
        opened: AtomicU32::new(0),
        closed: Arc::default(),
    });
    let tunnels = Arc::new(Tunnels::new(
        Arc::new(Forward(fwd.clone())),
        crate::config::Limits::default(),
    ));
    let places = Arc::new(
        Places::new(
            Arc::new(MemoryStore::default()),
            b.ssh.clone(),
            FakeContainers::new(Detected::None),
        )
        .with_remote(ssh.clone())
        .with_tunnels(tunnels),
    );
    places.set_plugin_dir(Some(b.plugin.clone()));
    Rig {
        b,
        ssh,
        gw,
        places,
        opened: fwd,
        id,
    }
}

/// A window that shows nothing.
struct Quiet;

impl crate::gateway::FrameSink for Quiet {
    fn send(&self, _: &str) -> Result<()> {
        Ok(())
    }
}

/// The same forward, shared so the test can count it.
struct Forward(Arc<Serving>);

#[async_trait]
impl Forwarder for Forward {
    async fn open(&self, a: &[String], local: u16) -> std::result::Result<Box<dyn Open>, String> {
        self.0.open(a, local).await
    }
}

#[tokio::test]
async fn every_dial_has_a_ticket_of_its_own_and_all_of_them_share_one_forward() {
    let r = rig().await;
    for _ in 0..2 {
        r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
    }
    assert_eq!(
        r.ssh.count("gateway tickets --serve"),
        2,
        "a ticket per connect"
    );
    assert_eq!(r.opened.opened.load(Ordering::SeqCst), 1, "one forward");
    let shakes = r.gw.shakes.lock().unwrap().clone();
    let tickets: Vec<_> = shakes.iter().map(|(p, _)| p[1].clone()).collect();
    assert_eq!(shakes.len(), 2);
    assert_ne!(tickets[0], tickets[1], "never the same ticket twice");
    assert!(shakes.iter().all(|(p, origin)| p[0] == "hermes-gateway-v1"
        && p[1].starts_with("hermes-gateway-ticket.")
        && !origin));
    // the ticket is in the handshake and nowhere else this side holds
    let every = format!(
        "{:?}{:?}",
        r.b.events.lock().unwrap(),
        r.ssh.calls.lock().unwrap()
    );
    assert!(!every.contains(TICKET));
}

#[tokio::test]
async fn the_logins_are_the_pinned_service_user_and_the_forward_is_this_computers_loopback() {
    let r = rig().await;
    r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
    for a in r.ssh.calls.lock().unwrap().iter() {
        assert!(a.iter().any(|w| w == "StrictHostKeyChecking=yes"));
        assert_eq!(
            a.last().map(String::as_str).map(|l| l.contains("gateway")),
            Some(true)
        );
        assert!(a.iter().any(|w| w == "boopis@vps.example.org"));
    }
}

#[tokio::test]
async fn a_roster_names_the_servers_bots_and_is_reused_while_fresh() {
    let r = rig().await;
    let got = r.places.tunnel_roster(&r.b.root, r.id).await.unwrap();
    assert_eq!(got["profiles"].as_array().unwrap().len(), 2);
    assert_eq!(got["bots"][0]["name"], "iris");
    r.places.tunnel_roster(&r.b.root, r.id).await.unwrap();
    assert_eq!(
        r.ssh.count("gateway tickets --serve"),
        1,
        "the second read opened nothing"
    );
    assert!(!got.to_string().contains(TICKET));
    assert!(
        r.places
            .tunnel_roster(&r.b.root, "server-nowhere")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn a_bot_of_the_server_has_a_socket_that_names_its_profile_and_only_its_own() {
    let r = rig().await;
    let places = r.places.clone();
    let env = crate::hermes::Environment {
        hermes_home: Some("/nonexistent".into()),
        ..Default::default()
    };
    let limits = crate::config::Limits::default();
    let hubs = crate::state::Hubs::new(
        Arc::new(crate::hermes::Supervisor::new(env, limits.clone())),
        limits,
        Arc::new(|_, _| {}),
    )
    .with_engines({
        let root = r.b.root.clone();
        Arc::new(move |id| places.tunnel_endpoint(&root, id))
    });
    let mut ids = Vec::new();
    for bot in ["iris", "moss"] {
        let key = format!("{}/{bot}", r.id);
        let (k, hub) = hubs.hub_for(Some(&key)).unwrap();
        let id = hubs.next_id();
        hubs.register(id, k);
        hub.open(id, Arc::new(Quiet), Duration::from_secs(10))
            .await
            .unwrap();
        hubs.send(
            id,
            json!({"jsonrpc":"2.0","id":7,"method":"session.list","params":{}}),
        )
        .await
        .unwrap();
        ids.push(id);
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(
        r.opened.opened.load(Ordering::SeqCst),
        1,
        "two sockets, one forward"
    );
    let asks = r.gw.asks.lock().unwrap().clone();
    let sockets: std::collections::BTreeSet<u32> = asks.iter().map(|a| a.0).collect();
    assert_eq!(sockets.len(), 2);
    for (bot, _) in [("iris", 0), ("moss", 1)] {
        let mine: Vec<_> = asks.iter().filter(|a| a.1 == "session.list").collect();
        assert!(mine.iter().any(|a| a.2.as_deref() == Some(bot)), "{bot}");
    }
    let by_socket = |s: u32| {
        asks.iter()
            .filter(|a| a.0 == s && a.1 == "session.list")
            .map(|a| a.2.clone())
            .collect::<Vec<_>>()
    };
    let all: Vec<_> = sockets.iter().map(|s| by_socket(*s)).collect();
    assert!(
        all.iter().all(|p| p.len() == 1),
        "each socket carries one bot's request: {all:?}"
    );
    assert_ne!(all[0], all[1]);
    hubs.evict_server(r.id);
}

#[tokio::test]
async fn a_server_that_was_not_set_up_has_no_endpoint_and_a_set_up_one_does() {
    let r = rig().await;
    assert!(r.places.tunnel_endpoint(&r.b.root, r.id).is_some());
    assert!(
        r.places
            .tunnel_endpoint(&r.b.root, "server-nowhere")
            .is_none()
    );
    assert!(r.places.tunnel_endpoint(&r.b.root, "kai").is_none());
    Record::update(&r.b.root, |rec| {
        rec.servers[0].set_up = None;
        Ok(())
    })
    .unwrap();
    assert!(r.places.tunnel_endpoint(&r.b.root, r.id).is_none());
}

#[tokio::test]
async fn why_a_ticket_was_not_given_decides_whether_the_link_parks() {
    let r = rig().await;
    let cases = [
        ("REMOTE HOST IDENTIFICATION HAS CHANGED", 255, true),
        ("Permission denied (publickey).", 255, true),
        ("Connection refused", 255, false),
        ("", 7, false),
    ];
    for (stderr, code, parks) in cases {
        *r.ssh.stderr.lock().unwrap() = (stderr.to_owned(), code);
        let e = r.places.tunnel_dial(&r.b.root, r.id).await.err().unwrap();
        assert_eq!(e.parks_the_link(), parks, "{stderr}");
    }
    assert_eq!(
        r.opened.opened.load(Ordering::SeqCst),
        0,
        "no forward without a ticket"
    );
    *r.ssh.stderr.lock().unwrap() = (String::new(), 0);
    *r.ssh.hello.lock().unwrap() =
        r#"{"type":"hello","endpoint":{"api_origin":"http://10.0.0.5:9"}}"#.to_owned();
    assert!(r.places.tunnel_dial(&r.b.root, r.id).await.is_err());
    assert_eq!(
        r.opened.opened.load(Ordering::SeqCst),
        0,
        "a far address is never forwarded to"
    );
}

#[tokio::test]
async fn removing_the_server_lets_go_of_its_forward() {
    let r = rig().await;
    r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
    r.places.forget(&r.b.root, r.id).await.unwrap();
    assert_eq!(r.opened.closed.load(Ordering::SeqCst), 1);
    assert!(r.places.tunnel_dial(&r.b.root, r.id).await.is_err());
}

#[tokio::test]
async fn setting_up_again_lets_go_of_the_old_forward_first() {
    let r = rig().await;
    r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
    let password = super::setup::password();
    r.places
        .set_up_server(&r.b.root, r.id, password, Some(r.b.plugin.clone()))
        .await
        .unwrap();
    assert_eq!(r.opened.closed.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn approvals_off_or_unreadable_refuse_and_manual_passes() {
    let r = rig().await;
    r.places.engine_guard(&r.b.root, r.id).await.unwrap();
    for (out, code) in [("\"off\"", 0), ("false", 0), ("", 1), ("not json", 0)] {
        *r.ssh.mode.lock().unwrap() = (out.to_owned(), code);
        let e = r.places.engine_guard(&r.b.root, r.id).await.err().unwrap();
        assert_eq!(e.code(), "hx.places.unreachable", "{out}");
    }
}

#[tokio::test]
async fn the_places_say_what_the_plugin_there_needs_and_install_puts_the_apps_own() {
    let r = rig().await;
    let place = |v: Vec<Value>| v.into_iter().find(|p| p["id"] == r.id).unwrap();
    let v = place(r.places.list(&r.b.root).await);
    assert_eq!(
        (v["engine"].clone(), v["needs"].clone(), v["plugin"].clone()),
        (json!(true), json!("update"), json!("0.8.0"))
    );
    assert_eq!(v["hint"], "Always on");
    // the app carries 0.9.0 in this fixture
    let put = r
        .places
        .install_plugin(&r.b.root, r.id, Some(&r.b.plugin))
        .await
        .unwrap();
    assert_eq!(put["needs"], "current");
    assert_eq!(
        Record::load(&r.b.root).servers[0]
            .set_up
            .as_ref()
            .unwrap()
            .plugin
            .as_deref(),
        Some("0.9.0")
    );
    assert_eq!(r.ssh.count("plugins enable boopis"), 1);
    let calls = r.ssh.calls.lock().unwrap().clone();
    assert!(
        calls.iter().all(|a| !a.last().unwrap().contains("sudo")),
        "nothing runs as an administrator"
    );
    assert!(
        r.places
            .install_plugin(&r.b.root, r.id, None)
            .await
            .is_err(),
        "no bundled plugin, nothing put"
    );
}

#[tokio::test]
async fn a_server_that_is_not_set_up_shows_no_engine_and_takes_no_plugin() {
    let r = rig().await;
    Record::update(&r.b.root, |rec| {
        rec.servers[0].set_up = None;
        Ok(())
    })
    .unwrap();
    let v = r
        .places
        .list(&r.b.root)
        .await
        .into_iter()
        .find(|p| p["id"] == r.id)
        .unwrap();
    assert!(v.get("engine").is_none() && v.get("needs").is_none());
    assert!(
        r.places
            .install_plugin(&r.b.root, r.id, Some(&r.b.plugin))
            .await
            .is_err()
    );
    let _ = &r.places;
    let _ = &r.b.dir;
}
