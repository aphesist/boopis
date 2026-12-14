//! The server you rent: the address, the access key, the handshake over a fake wire, and the whole connection over real TLS
//! against a test certificate authority (certificates are checked in every one of them).

use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::protocol::Role;

use super::*;
use crate::chatgpt::oauth::{Https, Reply, Transport};
use crate::config::Limits;
use crate::endpoint::{Endpoint, Remote};
use crate::gateway::link::{Inbound, Outbound};

const KEY: &str = "k7Qm2vTn4Lw8pXe3-SECRET-ACCESS-KEY";

fn origin(text: &str) -> Origin {
    Origin::parse(text).unwrap()
}

// ───────── the address ─────────

#[test]
fn an_address_is_https_a_host_a_port_and_maybe_a_prefix() {
    let o = origin("Build-Box.Example.org");
    assert_eq!(
        o.status_url(),
        "https://build-box.example.org:443/api/status"
    );
    assert_eq!(o.to_string(), "build-box.example.org");
    let o = origin("https://203.0.113.24:8443/hermes/");
    assert_eq!(
        o.ticket_url(),
        "https://203.0.113.24:8443/hermes/api/auth/ws-ticket"
    );
    assert_eq!(
        o.ws_url().unwrap().as_str(),
        "wss://203.0.113.24:8443/hermes/api/ws"
    );
    assert_eq!(o.to_string(), "203.0.113.24:8443/hermes");
    assert_eq!(origin("[2001:db8::7]:9443").host(), "[2001:db8::7]");
}

#[test]
fn an_address_a_key_may_not_travel_to_is_refused() {
    for bad in [
        "",
        "   ",
        "http://build-box.example.org",
        "ws://build-box.example.org",
        "wss://build-box.example.org",
        "ftp://x.example",
        "https://user:pw@build-box.example.org",
        "https://user@build-box.example.org",
        "https://build-box.example.org/?a=1",
        "https://build-box.example.org/#x",
        "https://build-box.example.org/a/../b",
        "https://",
        "build box.example.org",
        "https://build-box.example.org:99999",
    ] {
        assert!(Origin::parse(bad).is_err(), "{bad:?} must be refused");
    }
}

#[test]
fn an_access_key_is_one_visible_header_value() {
    assert_eq!(
        AccessKey::new("  abc-DEF_123  ").unwrap().expose(),
        "abc-DEF_123"
    );
    for bad in ["", "   ", "a b", "a\nb", "a\u{e9}b", &"k".repeat(513)] {
        assert!(AccessKey::new(bad).is_err(), "{bad:?}");
    }
    let key = AccessKey::new(KEY).unwrap();
    assert!(!format!("{key:?}").contains("SECRET"));
}

// ───────── the handshake over a fake wire ─────────

/// A request a double saw: its URL and its headers.
type Request = (String, Vec<(String, String)>);

#[derive(Default)]
struct Wire {
    seen: Mutex<Vec<Request>>,
    status: Mutex<Option<std::result::Result<Reply, String>>>,
    ticket: Mutex<Vec<std::result::Result<Reply, String>>>,
}

impl Wire {
    #[allow(clippy::unnecessary_wraps)] // the shape of what a transport answers
    fn says(status: u16, body: &str) -> std::result::Result<Reply, String> {
        Ok(Reply {
            status,
            body: body.to_owned(),
        })
    }
}

impl Transport for Wire {
    fn post(&self, _: &str, _: &str, _: &str) -> std::result::Result<Reply, String> {
        Err("no".into())
    }
    fn get(&self, url: &str, headers: &[(&str, &str)]) -> std::result::Result<Reply, String> {
        self.note(url, headers);
        self.status.lock().unwrap().clone().unwrap()
    }
    fn post_headers(
        &self,
        url: &str,
        headers: &[(&str, &str)],
    ) -> std::result::Result<Reply, String> {
        self.note(url, headers);
        self.ticket.lock().unwrap().remove(0)
    }
}

impl Wire {
    fn note(&self, url: &str, headers: &[(&str, &str)]) {
        self.seen.lock().unwrap().push((
            url.to_owned(),
            headers
                .iter()
                .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
                .collect(),
        ));
    }
}

#[test]
fn the_probe_wants_an_engine_with_its_gate_on() {
    let o = origin("build-box.example.org");
    let wire = Wire::default();
    *wire.status.lock().unwrap() = Some(Wire::says(
        200,
        r#"{"version":"0.23.2","auth_required":true,"x":1}"#,
    ));
    assert_eq!(probe(&wire, &o).unwrap().version, "0.23.2");
    assert_eq!(
        wire.seen.lock().unwrap()[0].0,
        "https://build-box.example.org:443/api/status"
    );
    assert!(
        wire.seen.lock().unwrap()[0].1.is_empty(),
        "the probe carries no key"
    );
    for (reply, why) in [
        (
            Wire::says(200, r#"{"version":"0.23.2","auth_required":false}"#),
            "no gate",
        ),
        (Wire::says(200, "<html>"), "not json"),
        (Wire::says(404, ""), "not an engine"),
        (Err("connection refused".into()), "no answer"),
    ] {
        *wire.status.lock().unwrap() = Some(reply);
        let e = probe(&wire, &o).unwrap_err();
        assert_eq!(e.code(), "hx.places.unreachable", "{why}");
        assert_eq!(e.to_string(), UNREACHABLE, "{why}");
    }
}

#[test]
fn a_ticket_is_asked_with_the_key_as_a_bearer_and_a_refusal_says_so() {
    let o = origin("build-box.example.org");
    let key = AccessKey::new(KEY).unwrap();
    let wire = Wire::default();
    wire.ticket.lock().unwrap().extend([
        Wire::says(200, r#"{"ticket":"AbCd-1_x","ttl_seconds":30}"#),
        Wire::says(401, r#"{"error":"unauthenticated"}"#),
        Wire::says(403, ""),
        Wire::says(500, ""),
        Wire::says(200, r#"{"ticket":"has space"}"#),
        Wire::says(200, r#"{"nope":1}"#),
        Err("timed out".into()),
    ]);
    let t = mint_ticket(&wire, &o, &key).unwrap();
    assert_eq!(
        t.subprotocols(),
        ["hermes-gateway-v1", "hermes-gateway-ticket.AbCd-1_x"]
    );
    let seen = wire.seen.lock().unwrap();
    assert_eq!(
        seen[0].0,
        "https://build-box.example.org:443/api/auth/ws-ticket"
    );
    assert_eq!(
        seen[0].1,
        [("Authorization".to_owned(), format!("Bearer {KEY}"))]
    );
    drop(seen);
    for _ in 0..2 {
        let e = mint_ticket(&wire, &o, &key).unwrap_err();
        assert_eq!(
            (e.code(), e.to_string().as_str()),
            ("hx.places.refused", KEY_REFUSED)
        );
    }
    for _ in 0..4 {
        let e = mint_ticket(&wire, &o, &key).unwrap_err();
        assert_eq!(
            (e.code(), e.to_string().as_str()),
            ("hx.places.unreachable", UNREACHABLE)
        );
    }
}

/// The access key reaches one place, the request's header. No error, no `Debug`, no record kept for Diagnostics, no log line
/// carries it, on any path of the handshake.
#[test]
fn the_access_key_is_in_no_error_no_debug_no_diagnostic_and_no_log() {
    use std::io::Write;
    #[derive(Clone, Default)]
    struct Sink(Arc<Mutex<Vec<u8>>>);
    impl Write for Sink {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(b);
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for Sink {
        type Writer = Sink;
        fn make_writer(&'a self) -> Sink {
            self.clone()
        }
    }
    let sink = Sink::default();
    let _log = tracing::subscriber::set_default(
        tracing_subscriber::fmt()
            .with_writer(sink.clone())
            .with_max_level(tracing::Level::TRACE)
            .finish(),
    );
    let o = origin("build-box.example.org");
    let key = AccessKey::new(KEY).unwrap();
    let wire = Wire::default();
    *wire.status.lock().unwrap() = Some(Err("connection refused".into()));
    // a transport that echoes the key back in its failure is the worst case: the words that reach a person and Diagnostics are the
    // host's own, and what the transport said is kept for Diagnostics only after the key is taken out of it
    let mut said = Vec::new();
    wire.ticket.lock().unwrap().extend([
        Wire::says(200, &format!(r#"{{"ticket":"{KEY}"}}"#)),
        Wire::says(401, &format!("bad {KEY}")),
        Wire::says(500, &format!("oops {KEY}")),
        Err(format!("tls {KEY}")),
    ]);
    for _ in 0..4 {
        let e = mint_ticket(&wire, &o, &key)
            .map_or_else(|e| format!("{e} {e:?}"), |t| format!("{t:?}"));
        said.push(e);
    }
    let e = probe(&wire, &o).unwrap_err();
    said.push(format!("{e} {e:?}"));
    said.push(format!("{key:?} {o:?}"));
    said.push(format!("{:?}", crate::error::recent()));
    tracing::info!("handshake finished");
    let logged = String::from_utf8(sink.0.lock().unwrap().clone()).unwrap();
    for text in said.iter().chain(std::iter::once(&logged)) {
        assert!(!text.contains("SECRET"), "the key leaked: {text}");
    }
}

// ───────── the whole connection over TLS, against a test certificate authority ─────────

struct Pki {
    ca: Vec<u8>,
    server: Arc<rustls::ServerConfig>,
}

/// A certificate authority, and a server certificate it signed for the address `127.0.0.1` (or for `other`, to be wrong).
fn pki(for_ip: &str) -> Pki {
    use rcgen::{BasicConstraints, CertificateParams, DnType, IsCa, Issuer, KeyPair, SanType};
    let ca_key = KeyPair::generate().unwrap();
    let mut ca = CertificateParams::new(Vec::<String>::new()).unwrap();
    ca.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    ca.distinguished_name
        .push(DnType::CommonName, "boopis test authority");
    let ca_cert = ca.self_signed(&ca_key).unwrap();
    let issuer = Issuer::new(ca, ca_key);
    let key = KeyPair::generate().unwrap();
    let mut leaf = CertificateParams::new(Vec::<String>::new()).unwrap();
    leaf.subject_alt_names = vec![SanType::IpAddress(for_ip.parse().unwrap())];
    let cert = leaf.signed_by(&key, &issuer).unwrap();
    let server = rustls::ServerConfig::builder_with_provider(crate::tls::provider())
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![cert.der().clone()],
            rustls::pki_types::PrivateKeyDer::try_from(key.serialize_der()).unwrap(),
        )
        .unwrap();
    Pki {
        ca: ca_cert.der().to_vec(),
        server: Arc::new(server),
    }
}

/// What a test server saw: each request's first line and its headers (lower-cased names).
type Seen = Arc<Mutex<Vec<(String, Vec<(String, String)>)>>>;

/// An engine behind TLS, as a server you rent presents one: `GET /api/status`, `POST /api/auth/ws-ticket` (a bearer of [`KEY`]
/// gets a ticket, any other a 401) and `GET /api/ws` (an upgrade whose subprotocol carries an unspent ticket gets the gateway's
/// protocol; a ticket is spent by the upgrade). Returns the port, what it saw and how many upgrades it accepted.
#[allow(clippy::too_many_lines)] // one small server, read top to bottom
async fn engine(pki: &Pki) -> (u16, Seen, Arc<Mutex<u32>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let acceptor = tokio_rustls::TlsAcceptor::from(pki.server.clone());
    let seen: Seen = Seen::default();
    let upgrades = Arc::new(Mutex::new(0u32));
    let (log, count) = (seen.clone(), upgrades.clone());
    tokio::spawn(async move {
        let minted = Arc::new(Mutex::new(HashSet::<String>::new()));
        let mut next = 0u32;
        loop {
            let Ok((tcp, _)) = listener.accept().await else {
                return;
            };
            let Ok(mut tls) = acceptor.accept(tcp).await else {
                continue;
            };
            let mut head = Vec::new();
            let mut byte = [0u8; 1];
            while !head.ends_with(b"\r\n\r\n") {
                if tls.read_exact(&mut byte).await.is_err() {
                    break;
                }
                head.push(byte[0]);
            }
            let text = String::from_utf8_lossy(&head).to_string();
            let mut lines = text.split("\r\n");
            let first = lines.next().unwrap_or_default().to_owned();
            let headers: Vec<(String, String)> = lines
                .filter_map(|l| l.split_once(':'))
                .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_owned()))
                .collect();
            log.lock().unwrap().push((first.clone(), headers.clone()));
            let header = |name: &str| {
                headers
                    .iter()
                    .find(|(k, _)| k == name)
                    .map(|(_, v)| v.clone())
            };
            let reply = |status: &str, body: &str| {
                format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                )
            };
            if first.starts_with("GET /api/status") {
                let _ = tls
                    .write_all(
                        reply("200 OK", r#"{"version":"0.23.2","auth_required":true}"#).as_bytes(),
                    )
                    .await;
            } else if first.starts_with("POST /api/auth/ws-ticket") {
                if header("authorization").as_deref() == Some(&format!("Bearer {KEY}")) {
                    next += 1;
                    let ticket = format!("tkt-{next}-abc");
                    minted.lock().unwrap().insert(ticket.clone());
                    let _ = tls
                        .write_all(
                            reply(
                                "200 OK",
                                &format!(r#"{{"ticket":"{ticket}","ttl_seconds":30}}"#),
                            )
                            .as_bytes(),
                        )
                        .await;
                } else {
                    let _ = tls
                        .write_all(
                            reply("401 Unauthorized", r#"{"error":"unauthenticated"}"#).as_bytes(),
                        )
                        .await;
                }
            } else if first.starts_with("GET /api/ws") {
                let offered = header("sec-websocket-protocol").unwrap_or_default();
                let ticket = offered
                    .split(',')
                    .map(str::trim)
                    .find_map(|p| p.strip_prefix("hermes-gateway-ticket."))
                    .map(str::to_owned);
                let spent = ticket.is_some_and(|t| minted.lock().unwrap().remove(&t));
                let key = header("sec-websocket-key").unwrap_or_default();
                if !spent || !offered.split(',').any(|p| p.trim() == "hermes-gateway-v1") {
                    let _ = tls
                        .write_all(reply("401 Unauthorized", "{}").as_bytes())
                        .await;
                    continue;
                }
                *count.lock().unwrap() += 1;
                let accept =
                    tokio_tungstenite::tungstenite::handshake::derive_accept_key(key.as_bytes());
                let answer = format!(
                    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\nSec-WebSocket-Protocol: hermes-gateway-v1\r\n\r\n"
                );
                if tls.write_all(answer.as_bytes()).await.is_err() {
                    continue;
                }
                let mut ws =
                    tokio_tungstenite::WebSocketStream::from_raw_socket(tls, Role::Server, None)
                        .await;
                let _ = ws
                    .send(Message::text(
                        r#"{"jsonrpc":"2.0","method":"event","params":{"type":"gateway.ready"}}"#,
                    ))
                    .await;
                if let Some(Ok(Message::Text(t))) = ws.next().await {
                    let _ = ws.send(Message::text(t.as_str())).await;
                }
                let _ = ws.close(None).await;
            }
        }
    });
    (port, seen, upgrades)
}

fn remote_of(port: u16, ca: &Pki, key: &str) -> Remote {
    let trust = Trust::only(vec![ca.ca.clone()]).unwrap();
    let wire = Arc::new(Https::with_tls(
        std::time::Duration::from_secs(5),
        trust.http_config(),
    ));
    Remote::with(
        origin(&format!("https://127.0.0.1:{port}")),
        AccessKey::new(key).unwrap(),
        trust,
        wire,
        Limits::default(),
    )
}

#[tokio::test]
async fn a_server_is_reached_over_wss_with_a_ticket_for_each_dial_and_no_origin() {
    let pki = pki("127.0.0.1");
    let (port, seen, upgrades) = engine(&pki).await;
    let remote = remote_of(port, &pki, KEY);
    for round in 1..=2 {
        let mut conn = remote.connect().await.unwrap();
        assert!(
            matches!(conn.rx.next().await, Some(Ok(Inbound::Text(t))) if t.contains("gateway.ready"))
        );
        conn.tx
            .send(Outbound::Text(r#"{"id":1}"#.into()))
            .await
            .unwrap();
        assert!(
            matches!(conn.rx.next().await, Some(Ok(Inbound::Text(t))) if t.contains(r#""id":1"#)),
            "round {round}"
        );
        assert!(matches!(conn.rx.next().await, Some(Ok(Inbound::Closed))));
    }
    assert_eq!(*upgrades.lock().unwrap(), 2, "each dial was admitted");
    let seen = seen.lock().unwrap();
    let posts: Vec<_> = seen
        .iter()
        .filter(|(l, _)| l.starts_with("POST "))
        .collect();
    assert_eq!(
        posts.len(),
        2,
        "a ticket was asked for on each dial, never kept for the next"
    );
    assert!(
        posts
            .iter()
            .all(|(_, h)| h.contains(&("authorization".to_owned(), format!("Bearer {KEY}"))))
    );
    let ws: Vec<_> = seen
        .iter()
        .filter(|(l, _)| l.starts_with("GET /api/ws"))
        .collect();
    let tickets: Vec<_> = ws
        .iter()
        .map(|(_, h)| {
            h.iter()
                .find(|(k, _)| k == "sec-websocket-protocol")
                .unwrap()
                .1
                .clone()
        })
        .collect();
    assert_ne!(tickets[0], tickets[1], "two dials, two tickets");
    for (line, headers) in &ws {
        assert!(
            !line.contains(KEY)
                && headers
                    .iter()
                    .all(|(k, v)| k != "origin" && k != "authorization" && !v.contains(KEY)),
            "the upgrade has no Origin and no key"
        );
    }
}

#[tokio::test]
async fn a_ticket_is_spent_by_its_upgrade() {
    // the fake engine, like the real one, pops a ticket the first time it is presented: a second dial with the same subprotocols fails
    let pki = pki("127.0.0.1");
    let (port, _seen, upgrades) = engine(&pki).await;
    let remote = remote_of(port, &pki, KEY);
    let o = origin(&format!("https://127.0.0.1:{port}"));
    let trust = Trust::only(vec![pki.ca.clone()]).unwrap();
    let wire = Https::with_tls(std::time::Duration::from_secs(5), trust.http_config());
    let ticket = tokio::task::spawn_blocking({
        let (o, key) = (o.clone(), AccessKey::new(KEY).unwrap());
        move || mint_ticket(&wire, &o, &key).unwrap()
    })
    .await
    .unwrap();
    let dial = Dial::remote(&o, &ticket, trust).unwrap();
    let again = crate::gateway::ws::dial(&dial, 1 << 20, std::time::Duration::from_secs(5)).await;
    assert!(again.is_ok());
    let reused = crate::gateway::ws::dial(&dial, 1 << 20, std::time::Duration::from_secs(5)).await;
    assert!(
        reused.is_err(),
        "a spent ticket does not open a second link"
    );
    assert_eq!(*upgrades.lock().unwrap(), 1);
    drop(remote);
}

#[tokio::test]
async fn a_wrong_access_key_is_refused_with_the_designs_words() {
    let pki = pki("127.0.0.1");
    let (port, seen, upgrades) = engine(&pki).await;
    let remote = remote_of(port, &pki, "not-the-key");
    let e = remote.connect().await.err().unwrap();
    assert_eq!(
        (e.code(), e.to_string().as_str()),
        ("hx.places.refused", KEY_REFUSED)
    );
    assert_eq!(*upgrades.lock().unwrap(), 0);
    assert!(
        seen.lock()
            .unwrap()
            .iter()
            .all(|(l, _)| !l.starts_with("GET /api/ws"))
    );
}

#[tokio::test]
async fn a_certificate_from_an_authority_nobody_trusts_is_refused_before_the_key_is_sent() {
    let server = pki("127.0.0.1");
    let other = pki("127.0.0.1");
    let (port, seen, _) = engine(&server).await;
    let remote = remote_of(port, &other, KEY);
    let e = remote.connect().await.err().unwrap();
    assert_eq!(e.code(), "hx.places.unreachable");
    assert!(
        seen.lock().unwrap().is_empty(),
        "no request, and so no key, reached a server whose certificate was not trusted"
    );
}

#[tokio::test]
async fn a_certificate_for_another_address_is_refused() {
    let pki = pki("127.0.0.2");
    let (port, seen, _) = engine(&pki).await;
    let remote = remote_of(port, &pki, KEY);
    assert!(remote.connect().await.is_err());
    assert!(seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn the_probe_reads_a_server_over_tls() {
    let pki = pki("127.0.0.1");
    let (port, _, _) = engine(&pki).await;
    let o = origin(&format!("https://127.0.0.1:{port}"));
    let trust = Trust::only(vec![pki.ca.clone()]).unwrap();
    let status = tokio::task::spawn_blocking(move || {
        probe(
            &Https::with_tls(std::time::Duration::from_secs(5), trust.http_config()),
            &o,
        )
    })
    .await
    .unwrap()
    .unwrap();
    assert_eq!(status.version, "0.23.2");
}

// ───────── the loopback rule, relaxed for one thing only ─────────

#[tokio::test]
async fn only_wss_to_the_named_host_and_port_leaves_loopback() {
    let o = origin("https://build-box.example.org:8443");
    let t = RemoteTarget::new(&o, Trust::only(vec![]).unwrap());
    let url = |s: &str| Url::parse(s).unwrap();
    assert!(
        t.allows(&url("wss://build-box.example.org:8443/api/ws"))
            .is_ok()
    );
    assert!(
        t.allows(&url("wss://BUILD-BOX.example.org:8443/hermes/api/ws"))
            .is_ok()
    );
    for no in [
        "ws://build-box.example.org:8443/api/ws",
        "wss://build-box.example.org:443/api/ws",
        "wss://other.example.org:8443/api/ws",
        "wss://203.0.113.5:8443/api/ws",
        "ws://127.0.0.1:8443/api/ws",
    ] {
        assert!(t.allows(&url(no)).is_err(), "{no}");
    }
    // a dial with no remote target is still held to loopback, wss or not
    let ticket = crate::hermes::attach::Ticket::new("t").unwrap();
    let mut dial = Dial::remote(&o, &ticket, Trust::only(vec![]).unwrap()).unwrap();
    dial.remote = None;
    assert!(
        crate::gateway::ws::dial(&dial, 1024, std::time::Duration::from_millis(100))
            .await
            .is_err()
    );
}
