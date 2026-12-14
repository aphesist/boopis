//! A set-up server's gateway over the tunnel, with a fake `ssh` that answers as `tickets --serve` does and a fake gateway
//! where the forward would lead.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::net::UnixListener;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};

use super::setup::{Bare, FakeRemote, bare};
use super::*;
use crate::places::setup::run::{Exit, OnLine};
use crate::places::setup::{Remote, args};
use crate::places::tunnel::{Forwarder, Open, Tunnels};

pub(super) const TICKET: &str = "Tkt-secret-9XrhLALJeN7OF6mOhizI";

/// What the fake gateway saw: each handshake's subprotocols and Origin, and each request's method and profile, by socket.
#[derive(Default)]
pub(super) struct Seen {
    pub(super) sockets: AtomicU32,
    pub(super) shakes: Mutex<Vec<(Vec<String>, bool)>>,
    pub(super) asks: Mutex<Vec<(u32, String, Option<String>)>>,
    /// Do not take handshakes.
    pub(super) refuse: std::sync::atomic::AtomicBool,
}

/// A forward that binds the socket itself and serves the fake gateway on it, saying it is the process `pid`.
pub(super) struct Serving {
    pub(super) seen: Arc<Seen>,
    pub(super) opened: AtomicU32,
    pub(super) closed: Arc<AtomicU32>,
    pub(super) forwards: Mutex<Vec<Vec<String>>>,
    pub(super) order: Order,
    /// The process the forward claims to be: this one, unless a test makes it another.
    pub(super) pid: u32,
}

/// What happened in what order: the forward, then the ticket.
pub(super) type Order = Arc<Mutex<Vec<&'static str>>>;

struct Task(tokio::task::JoinHandle<()>, Arc<AtomicU32>, u32);

#[async_trait]
impl Open for Task {
    fn alive(&mut self) -> bool {
        !self.0.is_finished()
    }
    fn pid(&self) -> Option<u32> {
        Some(self.2)
    }
    async fn close(self: Box<Self>, _: Duration) {
        self.0.abort();
        self.1.fetch_add(1, Ordering::SeqCst);
    }
}

#[async_trait]
impl Forwarder for Serving {
    async fn open(&self, a: &[String], sock: &Path) -> std::result::Result<Box<dyn Open>, String> {
        self.opened.fetch_add(1, Ordering::SeqCst);
        self.forwards.lock().unwrap().push(a.to_vec());
        self.order.lock().unwrap().push("forward");
        let listener = UnixListener::bind(sock).map_err(|e| e.to_string())?;
        let seen = self.seen.clone();
        let task = tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                tokio::spawn(socket(stream, seen.clone()));
            }
        });
        Ok(Box::new(Task(task, self.closed.clone(), self.pid)))
    }
}

async fn socket(tcp: tokio::net::UnixStream, seen: Arc<Seen>) {
    let n = seen.sockets.fetch_add(1, Ordering::SeqCst);
    if seen.refuse.load(Ordering::SeqCst) {
        return;
    }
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
        seen.asks
            .lock()
            .unwrap()
            .push((n, method.clone(), profile.clone()));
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
        // the gateway tells the bot a request named about it, on this bot's own socket
        if let Some(bot) = profile {
            let event = json!({"jsonrpc":"2.0","method":"event","params":{"type":"message.delta","payload":{"text":format!("said-to-{bot}")},"replay_epoch":"e1","seq":2}});
            let _ = ws.send(Message::text(event.to_string())).await;
        }
    }
}

/// `ssh` as the service user answers: a ticket for every request, the plugin's put, and the engine's settings.
pub(super) struct Ssh {
    pub(super) calls: Mutex<Vec<Vec<String>>>,
    pub(super) tickets: AtomicU32,
    pub(super) hello: Mutex<String>,
    pub(super) stderr: Mutex<(String, i32)>,
    pub(super) mode: Mutex<(String, i32)>,
    /// What a login prints before anything the command says.
    pub(super) banner: Mutex<String>,
    pub(super) order: Order,
}

impl Ssh {
    pub(super) fn new(order: Order) -> Arc<Self> {
        let hello =
            r#"{"endpoint":{"api_origin":"http://127.0.0.1:41234"},"protocol":1,"type":"hello"}"#;
        Arc::new(Self {
            calls: Mutex::default(),
            tickets: AtomicU32::new(0),
            hello: Mutex::new(hello.to_owned()),
            stderr: Mutex::new((String::new(), 0)),
            mode: Mutex::new((r#""manual""#.to_owned(), 0)),
            banner: Mutex::default(),
            order,
        })
    }
    pub(super) fn count(&self, word: &str) -> usize {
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
        input: &[u8],
        _: Duration,
        on_line: OnLine<'_>,
    ) -> std::result::Result<Exit, String> {
        self.calls.lock().unwrap().push(a.to_vec());
        let last = a.last().cloned().unwrap_or_default();
        if last.contains("gateway tickets --serve") {
            let (stderr, code) = self.stderr.lock().unwrap().clone();
            if code == 0 {
                on_line(&self.hello.lock().unwrap());
                if input.is_empty() {
                    self.order.lock().unwrap().push("probe");
                } else {
                    self.order.lock().unwrap().push("mint");
                    let n = self.tickets.fetch_add(1, Ordering::SeqCst);
                    on_line(&format!(
                        r#"{{"expires_in":30,"id":1,"ok":true,"ticket":"{TICKET}-{n}"}}"#
                    ));
                }
            }
            return Ok(Exit {
                code: Some(code),
                stderr,
            });
        }
        if last.contains("config get") {
            let (out, code) = self.mode.lock().unwrap().clone();
            let mark = last
                .split("echo ")
                .nth(1)
                .and_then(|r| r.split(';').next())
                .unwrap_or_default();
            for l in self.banner.lock().unwrap().lines() {
                on_line(l);
            }
            on_line(mark);
            on_line(&out);
            if code == 0 {
                on_line(mark);
            }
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

pub(super) struct Rig {
    pub(super) b: Bare,
    pub(super) ssh: Arc<Ssh>,
    pub(super) gw: Arc<Seen>,
    pub(super) places: Arc<Places>,
    pub(super) opened: Arc<Serving>,
    pub(super) order: Order,
    pub(super) id: &'static str,
}

/// A server that was set up (its login is the service user, its plugin is `0.8.0`, the app's `0.9.0`), over a fake `ssh` and gateway.
pub(super) async fn rig() -> Rig {
    let b = bare(FakeRemote::under_way(&[])).await;
    let id = "server-build-box";
    Record::update(&b.root, |r| {
        let s = r.servers.iter_mut().find(|s| s.id == id).unwrap();
        s.user = args::SERVICE_USER.to_owned();
        s.set_up = Some(SetUp {
            engine: "v0.23.2".into(),
            plugin: Some("0.8.0".into()),
            at: now(),
            own: true,
            login_user: Some("root".into()),
            held_before: None,
        });
        Ok(())
    })
    .unwrap();
    let order = Order::default();
    let (ssh, gw) = (Ssh::new(order.clone()), Arc::new(Seen::default()));
    let fwd = Arc::new(Serving {
        seen: gw.clone(),
        opened: AtomicU32::new(0),
        closed: Arc::default(),
        forwards: Mutex::default(),
        order: order.clone(),
        pid: std::process::id(),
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
        order,
        id,
    }
}

/// A window that keeps what it is sent.
#[derive(Default)]
pub(super) struct Quiet(pub(super) Mutex<Vec<String>>);

impl crate::gateway::FrameSink for Quiet {
    fn send(&self, text: &str) -> Result<()> {
        self.0.lock().unwrap().push(text.to_owned());
        Ok(())
    }
}

/// The same forward, shared so the test can count it.
pub(super) struct Forward(pub(super) Arc<Serving>);

#[async_trait]
impl Forwarder for Forward {
    async fn open(&self, a: &[String], sock: &Path) -> std::result::Result<Box<dyn Open>, String> {
        self.0.open(a, sock).await
    }
}

#[tokio::test]
async fn every_dial_has_a_ticket_of_its_own_and_all_of_them_share_one_forward() {
    let r = rig().await;
    for _ in 0..2 {
        r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
    }
    assert_eq!(
        r.ssh.tickets.load(Ordering::SeqCst),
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
async fn the_forward_is_a_socket_to_the_gateways_loopback_as_the_pinned_service_user_and_is_up_before_a_ticket()
 {
    let r = rig().await;
    r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
    let forward = r.opened.forwards.lock().unwrap().clone();
    assert_eq!(forward.len(), 1);
    let f = &forward[0];
    let l = f.iter().position(|w| w == "-L").unwrap();
    let (sock, target) = f[l + 1].split_once(":127.0.0.1:").unwrap();
    assert!(
        sock.ends_with("/gw.sock") && target == "41234",
        "{}",
        f[l + 1]
    );
    assert!(
        sock.contains("/boopis-"),
        "a folder of its own, not a port: {sock}"
    );
    for want in [
        "StrictHostKeyChecking=yes",
        "ExitOnForwardFailure=yes",
        "StreamLocalBindUnlink=yes",
        "StreamLocalBindMask=0177",
        "IdentitiesOnly=yes",
        "boopis@vps.example.org",
        "-N",
        "-a",
        "-x",
    ] {
        assert!(f.iter().any(|w| w == want), "{want} in {f:?}");
    }
    assert!(!f.iter().any(|w| w.contains("ClearAllForwardings")));
    assert_eq!(f.iter().filter(|w| *w == "-L").count(), 1);
    // every other login is the pinned one too
    for a in r.ssh.calls.lock().unwrap().iter() {
        assert!(a.iter().any(|w| w == "StrictHostKeyChecking=yes"));
        assert!(a.iter().any(|w| w == "boopis@vps.example.org"));
    }
    // the gateway is found first, the forward comes up, and only then is a ticket asked for
    assert_eq!(*r.order.lock().unwrap(), ["probe", "forward", "mint"]);
}

#[tokio::test]
async fn a_roster_names_the_servers_bots_and_is_reused_while_fresh() {
    let r = rig().await;
    let got = r.places.tunnel_roster(&r.b.root, r.id).await.unwrap();
    assert_eq!(got["profiles"].as_array().unwrap().len(), 2);
    assert_eq!(got["bots"][0]["name"], "iris");
    r.places.tunnel_roster(&r.b.root, r.id).await.unwrap();
    assert_eq!(
        r.ssh.tickets.load(Ordering::SeqCst),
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
    let mut sinks = Vec::new();
    for bot in ["iris", "moss"] {
        let key = format!("{}/{bot}", r.id);
        let (k, hub) = hubs.hub_for(Some(&key)).unwrap();
        let id = hubs.next_id();
        hubs.register(id, k);
        let sink = Arc::new(Quiet::default());
        hub.open(id, sink.clone(), Duration::from_secs(10))
            .await
            .unwrap();
        sinks.push((bot, sink));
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
    // each bot's window got the event said to it and never the one said to the other
    for (bot, sink) in &sinks {
        let got = sink.0.lock().unwrap().join("\n");
        let other = if *bot == "iris" { "moss" } else { "iris" };
        assert!(got.contains(&format!("said-to-{bot}")), "{bot}: {got}");
        assert!(!got.contains(&format!("said-to-{other}")), "{bot}: {got}");
    }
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
        .set_up_server(
            &r.b.root,
            r.id,
            crate::places::connect::Plan::Own,
            Some(password),
            Some(r.b.plugin.clone()),
        )
        .await
        .unwrap();
    assert_eq!(r.opened.closed.load(Ordering::SeqCst), 1);
}
