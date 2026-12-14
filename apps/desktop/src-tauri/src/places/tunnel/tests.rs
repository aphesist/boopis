use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};

use super::*;
use crate::places::{Key, Server};

fn server() -> Server {
    Server {
        id: "server-build-box".into(),
        name: "build-box".into(),
        host: "vps.example.org".into(),
        port: 2222,
        user: "boopis".into(),
        key: Key::File {
            path: "/keys/build-box".into(),
        },
        folder: "~".into(),
        trusted: Vec::new(),
        seen: Vec::new(),
        tested: None,
        set_up: None,
    }
}

fn has(args: &[String], pair: [&str; 2]) -> bool {
    args.windows(2).any(|w| w[0] == pair[0] && w[1] == pair[1])
}

#[test]
fn the_forward_keeps_the_hardening_and_leaves_clear_all_forwardings_out() {
    let gw = Gateway {
        v6: false,
        port: 41_234,
    };
    let args = forward_args(&server(), Path::new("/kh"), 50_000, &gw);
    for pair in [
        ["-o", "StrictHostKeyChecking=yes"],
        ["-o", "IdentitiesOnly=yes"],
        ["-o", "ExitOnForwardFailure=yes"],
        ["-o", "ServerAliveInterval=15"],
        ["-o", "BatchMode=yes"],
        ["-F", "/dev/null"],
        ["-i", "/keys/build-box"],
        ["-p", "2222"],
        ["-L", "127.0.0.1:50000:127.0.0.1:41234"],
    ] {
        assert!(has(&args, pair), "{pair:?} in {args:?}");
    }
    for flag in ["-a", "-x", "-N"] {
        assert!(args.iter().any(|a| a == flag), "{flag}");
    }
    assert!(
        !args.iter().any(|a| a.contains("ClearAllForwardings")),
        "it would clear the -L of the command line too"
    );
    assert_eq!(args.last().unwrap(), "boopis@vps.example.org");
    // bound on this computer's loopback only: nothing names another interface
    let l = args.iter().position(|a| a == "-L").unwrap();
    assert!(args[l + 1].starts_with("127.0.0.1:"));
    assert!(!args.iter().any(|a| a.contains("0.0.0.0") || a == "*"));
}

#[test]
fn every_other_ssh_still_clears_forwardings_and_a_v6_gateway_is_named_in_brackets() {
    let args = tickets_args(&server(), Path::new("/kh"));
    assert!(has(&args, ["-o", "ClearAllForwardings=yes"]));
    assert!(
        args.last()
            .unwrap()
            .contains("gateway tickets --serve --json")
    );
    let v6 = Gateway { v6: true, port: 9 };
    let fwd = forward_args(&server(), Path::new("/kh"), 50_001, &v6);
    assert!(has(&fwd, ["-L", "127.0.0.1:50001:[::1]:9"]));
}

#[test]
fn only_a_loopback_http_origin_is_a_gateway() {
    let ok = |o: &str| Gateway::from_origin(o);
    assert_eq!(
        ok("http://127.0.0.1:56079"),
        Some(Gateway {
            v6: false,
            port: 56_079
        })
    );
    assert_eq!(ok("http://[::1]:7").map(|g| g.v6), Some(true));
    for bad in [
        "https://127.0.0.1:1",
        "http://10.0.0.5:1",
        "http://example.org:1",
        "http://localhost:1",
        "http://127.0.0.1",
        "http://127.0.0.1:0",
        "nonsense",
    ] {
        assert_eq!(ok(bad), None, "{bad}");
    }
}

const HELLO: &str =
    r#"{"endpoint":{"api_origin":"http://127.0.0.1:41234"},"protocol":1,"type":"hello"}"#;
const TICKET: &str = "T1cket-never_printed-9XrhLALJ";

fn reply(ticket: &str) -> String {
    format!(r#"{{"expires_in":30,"id":1,"ok":true,"ticket":"{ticket}"}}"#)
}

#[test]
fn a_hello_and_a_reply_give_the_gateway_and_one_ticket_that_never_prints() {
    let mut r = Reading::default();
    for line in ["noise", HELLO, &reply(TICKET)] {
        r.line(line);
    }
    let (gw, ticket) = r.done().unwrap();
    assert_eq!(gw.port, 41_234);
    assert!(!format!("{ticket:?}").contains(TICKET));
    assert!(ticket.subprotocols()[1].ends_with(TICKET));
}

#[test]
fn a_gateway_that_is_not_usable_gives_nothing() {
    let mut down = Reading::default();
    down.line(r#"{"type":"error","error":{"code":"absent"}}"#);
    assert!(down.unusable && down.done().is_none());
    let mut far = Reading::default();
    far.line(r#"{"type":"hello","endpoint":{"api_origin":"http://10.1.1.1:9"}}"#);
    far.line(&reply(TICKET));
    assert!(
        far.unusable && far.done().is_none(),
        "a far address is never forwarded to"
    );
    let mut refused = Reading::default();
    refused.line(HELLO);
    refused.line(r#"{"id":1,"ok":false,"error":{"code":"ticket_unavailable"}}"#);
    assert!(refused.done().is_none());
}

/// A forward that counts how it is opened and closed, and can be made to die.
#[derive(Default)]
struct Counting {
    opened: AtomicU32,
    closed: AtomicU32,
    dead: std::sync::atomic::AtomicBool,
}

struct Handle(Arc<Counting>);

#[async_trait::async_trait]
impl Open for Handle {
    fn alive(&mut self) -> bool {
        !self.0.dead.load(Ordering::SeqCst)
    }
    async fn close(self: Box<Self>, _: Duration) {
        self.0.closed.fetch_add(1, Ordering::SeqCst);
    }
}

/// The forward of a test: one shared state, so a death and the counts can be seen.
struct Shared(Arc<Counting>);

#[async_trait::async_trait]
impl Forwarder for Shared {
    async fn open(&self, _: &[String], _: u16) -> std::result::Result<Box<dyn Open>, String> {
        self.0.opened.fetch_add(1, Ordering::SeqCst);
        self.0.dead.store(false, Ordering::SeqCst);
        Ok(Box::new(Handle(self.0.clone())))
    }
}

fn tunnels() -> (Tunnels, Arc<Counting>) {
    let c = Arc::new(Counting::default());
    (
        Tunnels::new(Arc::new(Shared(c.clone())), Limits::default()),
        c,
    )
}

const GW: Gateway = Gateway { v6: false, port: 9 };

#[tokio::test]
async fn a_live_forward_is_reused_a_dead_or_moved_one_is_opened_again() {
    let (t, c) = tunnels();
    let a = t.ensure("s", GW, |_| Vec::new()).await.unwrap();
    assert_eq!(t.ensure("s", GW, |_| Vec::new()).await.unwrap(), a);
    assert_eq!(c.opened.load(Ordering::SeqCst), 1);
    c.dead.store(true, Ordering::SeqCst);
    t.ensure("s", GW, |_| Vec::new()).await.unwrap();
    assert_eq!(
        c.opened.load(Ordering::SeqCst),
        2,
        "a dead forward is opened again"
    );
    let moved = Gateway {
        v6: false,
        port: 10,
    };
    t.ensure("s", moved, |_| Vec::new()).await.unwrap();
    assert_eq!(
        c.opened.load(Ordering::SeqCst),
        3,
        "a gateway on another port gets its own"
    );
    assert_eq!(
        c.closed.load(Ordering::SeqCst),
        2,
        "the stale ones were let go"
    );
}

#[tokio::test]
#[allow(clippy::items_after_statements)]
async fn stop_and_stop_all_let_go_and_a_failed_open_is_unreachable() {
    let (t, c) = tunnels();
    t.ensure("a", GW, |_| Vec::new()).await.unwrap();
    t.ensure("b", GW, |_| Vec::new()).await.unwrap();
    assert!(t.is_open("a").await);
    t.stop("a").await;
    assert!(!t.is_open("a").await);
    assert_eq!(c.closed.load(Ordering::SeqCst), 1);
    t.stop_all(Duration::from_secs(1)).await;
    assert_eq!(c.closed.load(Ordering::SeqCst), 2);
    struct Fails;
    #[async_trait::async_trait]
    impl Forwarder for Fails {
        async fn open(&self, _: &[String], _: u16) -> std::result::Result<Box<dyn Open>, String> {
            Err("Nothing answers on that port.".into())
        }
    }
    let bad = Tunnels::new(Arc::new(Fails), Limits::default());
    let e = bad.ensure("a", GW, |_| Vec::new()).await.err().unwrap();
    assert_eq!(e.code(), "hx.places.unreachable");
    assert!(
        !e.to_string().contains("port"),
        "the sentence is the 6c one"
    );
}

#[test]
fn a_changed_host_key_or_a_refused_key_parks_the_link_and_the_rest_retries() {
    assert!(gone(crate::places::ssh::CHANGED).parks_the_link());
    assert!(gone("The server refused the key.").parks_the_link());
    assert!(!gone("The server did not answer.").parks_the_link());
}
