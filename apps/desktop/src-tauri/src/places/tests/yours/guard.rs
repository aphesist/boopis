//! The lend screen under pressure: answers meant for another attempt, opens that overlap, connections that never get a code, a
//! revoke while an approved attempt waits, and a pair that is not kept on the other computer.

use std::sync::atomic::{AtomicUsize, Ordering};

use tokio::net::TcpStream;
use tokio_rustls::client::TlsStream;

use super::*;
use crate::places::install::{Plan, Step};
use crate::places::pair::proto::{self, Role, Sas};
use crate::places::pair::wire::{self, Grant, Hello, Offer};

/// What a client does up to the point where it has TLS to `at`: its own identity and the lent computer's fingerprint.
async fn tls_in(at: &str) -> (TlsStream<TcpStream>, tls::Identity, [u8; 32]) {
    let id = tls::Identity::make().unwrap();
    let tcp = TcpStream::connect(at).await.unwrap();
    let name = rustls::pki_types::ServerName::try_from(tls::NAME).unwrap();
    let s = tokio_rustls::TlsConnector::from(tls::client_config(&id).unwrap())
        .connect(name, tcp)
        .await
        .unwrap();
    let theirs = tls::fingerprint(s.get_ref().1.peer_certificates().unwrap()[0].as_ref());
    (s, id, theirs)
}

/// What this computer does up to the code, by hand: the stream and the code it computed.
async fn to_code(at: &str, name: &str) -> (TlsStream<TcpStream>, String) {
    let (mut s, id, theirs) = tls_in(at).await;
    let mut sas = Sas::new(Role::This, id.fingerprint(), theirs).unwrap();
    let hello = Hello { name: name.into() };
    wire::write_json(&mut s, &hello).await.unwrap();
    wire::write_frame(&mut s, &sas.commit()).await.unwrap();
    let lent = wire::read_frame(&mut s, proto::REVEAL).await.unwrap();
    sas.take_reveal(&lent).unwrap();
    wire::write_frame(&mut s, &sas.reveal().unwrap())
        .await
        .unwrap();
    (s, sas.code().unwrap())
}

/// By hand to the point where the lent computer has offered itself: both people said yes.
async fn to_offer(at: &str, lent: &Machine) -> TlsStream<TcpStream> {
    let (mut s, code) = to_code(at, "Laptop").await;
    let there = code_on(|| lent.places.lend().state(&lent.root)).await;
    assert_eq!(code, there, "both show the same code");
    wire::write_frame(&mut s, b"y").await.unwrap();
    assert!(lent.places.lend().answer(&there, true));
    let _: Offer = wire::read_json_for(&mut s, Duration::from_secs(5))
        .await
        .unwrap();
    s
}

async fn grant(s: &mut TlsStream<TcpStream>) {
    let public = format!("ssh-ed25519 {ED}");
    wire::write_json(
        s,
        &Grant {
            public,
            relay: None,
        },
    )
    .await
    .unwrap();
}

fn keys_text(m: &Machine) -> String {
    std::fs::read_to_string(&m.authorized).unwrap_or_default()
}

#[tokio::test]
async fn a_yes_to_an_attempt_that_is_over_is_not_taken_by_the_next() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    let (out, (_, old)) = drive(&lent, &this, &at, (false, false)).await;
    assert!(out.is_err());
    settled(&lent, |s| s["ended"] == 1 && s["code"].is_null()).await;
    assert!(
        !lent.places.lend().answer(&old, true),
        "no attempt shows that code"
    );
    let pairing = this.places.pair(&this.root, Some(&at), None);
    let people = async {
        code_on(|| this.places.pairing().state()).await;
        let there = code_on(|| lent.places.lend().state(&lent.root)).await;
        this.places.pairing().answer(true);
        if there != old {
            assert!(
                !lent.places.lend().answer(&old, true),
                "the old attempt's yes is not this one's"
            );
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        let st = lent.places.lend().state(&lent.root);
        assert!(
            st["paired"].is_null() && !lent.authorized.exists(),
            "nothing was lent on a stale yes: {st}"
        );
        assert!(lent.places.lend().answer(&there, true));
    };
    let (out, ()) = tokio::join!(pairing, people);
    out.unwrap();
}

/// An installer that takes its time (the system's prompt) and counts how often it was asked.
pub(super) struct Slow(AtomicUsize);

#[async_trait]
impl Installer for Slow {
    fn plan(&self) -> Plan {
        plan_for(Os::Linux, &|_| false)
    }
    async fn run(&self, _: &[Step]) -> std::result::Result<(), String> {
        self.0.fetch_add(1, Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(300)).await;
        Ok(())
    }
}

pub(super) struct Counting(AtomicUsize);

#[async_trait]
impl Discovery for Counting {
    fn advertise(&self, _: &str, _: u16) -> std::result::Result<Box<dyn Advert>, String> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(Box::new(Quiet))
    }
    async fn browse(&self, _: Duration) -> Vec<Found> {
        Vec::new()
    }
}

pub(super) fn slow_lent() -> (Machine, Arc<Slow>, Arc<Counting>) {
    let mut m = machine(Arc::new(Down), Ok(()));
    let (slow, adverts) = (
        Arc::new(Slow(AtomicUsize::new(0))),
        Arc::new(Counting(AtomicUsize::new(0))),
    );
    let env = Env {
        authorized: m.authorized.clone(),
        ssh_port: 22,
        bind: "127.0.0.1:0".parse().unwrap(),
        os: Os::Linux,
        installer: slow.clone(),
        discovery: adverts.clone(),
        adapter: Some(None),
        ifname: Some(None),
        who: Some(("Mac mini".into(), "kai".into())),
        admin: None,
    };
    m.places = Places::new(
        Arc::new(MemoryStore::default()),
        Arc::new(Down),
        FakeContainers::new(Detected::None),
    )
    .with_lend(env);
    (m, slow, adverts)
}

#[tokio::test]
async fn two_opens_during_the_system_s_prompt_are_one_window() {
    let (lent, prompts, adverts) = slow_lent();
    let (a, b) = tokio::join!(
        lent.places.lend().open(&lent.root, false),
        lent.places.lend().open(&lent.root, false)
    );
    let (a, b) = (a.unwrap(), b.unwrap());
    assert_eq!(
        (
            prompts.0.load(Ordering::SeqCst),
            adverts.0.load(Ordering::SeqCst)
        ),
        (1, 1),
        "one prompt and one listener"
    );
    assert!(a["open"] == true || b["open"] == true);
    let port = lent.places.lend().state(&lent.root)["port"]
        .as_u64()
        .unwrap();
    let at = format!("127.0.0.1:{port}");
    lent.places.lend().close(&lent.root, false).await.unwrap();
    for _ in 0..80 {
        if TcpStream::connect(&at).await.is_err() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("a listener is still there after the close: {at}");
}

#[tokio::test]
async fn a_close_while_the_system_asks_leaves_nothing_open() {
    let (lent, _, adverts) = slow_lent();
    let opening = lent.places.lend().open(&lent.root, false);
    let closing = async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        lent.places.lend().close(&lent.root, false).await.unwrap();
    };
    let (out, ()) = tokio::join!(opening, closing);
    assert_eq!(out.unwrap()["open"], false);
    assert_eq!(
        adverts.0.load(Ordering::SeqCst),
        0,
        "nothing was advertised"
    );
    let again = lent.places.lend().open(&lent.root, false).await.unwrap();
    assert_eq!(again["open"], true, "and a new open works");
}

#[tokio::test]
async fn connections_that_never_get_a_code_do_not_count_toward_the_lockout() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    for _ in 0..4 {
        drop(TcpStream::connect(&at).await.unwrap());
        drop(tls_in(&at).await);
        let (mut s, ..) = tls_in(&at).await;
        let _ = wire::write_json(
            &mut s,
            &Hello {
                name: "Laptop".into(),
            },
        )
        .await;
        drop(s);
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    let st = lent.places.lend().state(&lent.root);
    assert_eq!(
        (st["ended"].clone(), st["open"].clone()),
        (0.into(), true.into()),
        "{st}"
    );
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
}

#[tokio::test]
async fn a_connection_that_holds_the_slot_blocks_the_next_without_counting() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    let held = tls_in(&at).await;
    for _ in 0..4 {
        let e = this.places.pair(&this.root, Some(&at), None).await;
        assert!(e.is_err(), "one attempt at a time");
    }
    let st = lent.places.lend().state(&lent.root);
    assert_eq!(
        (st["ended"].clone(), st["open"].clone()),
        (0.into(), true.into()),
        "{st}"
    );
    drop(held);
    tokio::time::sleep(Duration::from_millis(300)).await;
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
}

#[tokio::test]
async fn a_connection_that_is_turned_away_leaves_the_attempt_on_show_alone() {
    let (lent, _) = pair_of();
    let at = open(&lent).await;
    let (_s, code) = to_code(&at, "Laptop").await;
    let there = code_on(|| lent.places.lend().state(&lent.root)).await;
    assert_eq!(code, there);
    for _ in 0..3 {
        drop(tls_in(&at).await);
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    let st = lent.places.lend().state(&lent.root);
    assert_eq!(
        (st["code"].as_str(), st["peer"].as_str()),
        (Some(code.as_str()), Some("Laptop")),
        "{st}"
    );
}

#[tokio::test]
async fn a_name_with_a_control_or_a_bidi_character_is_not_taken() {
    let (lent, _) = pair_of();
    let at = open(&lent).await;
    for name in ["Laptop\u{202e}gpj.exe", "a\u{7}b", "  ", "\u{2066}x"] {
        let (mut s, ..) = tls_in(&at).await;
        wire::write_json(&mut s, &Hello { name: name.into() })
            .await
            .unwrap();
        assert!(
            wire::read_frame(&mut s, 64).await.is_err(),
            "{name:?} is let go"
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let st = lent.places.lend().state(&lent.root);
    assert_eq!(
        (st["code"].clone(), st["ended"].clone()),
        (Value::Null, 0.into()),
        "{st}"
    );
}

#[tokio::test]
async fn a_revoke_while_an_approved_attempt_waits_leaves_no_key_behind() {
    let (lent, _) = pair_of();
    let at = open(&lent).await;
    let mut s = to_offer(&at, &lent).await;
    lent.places.lend().close(&lent.root, true).await.unwrap();
    let _ = wire::write_json(
        &mut s,
        &Grant {
            public: format!("ssh-ed25519 {ED}"),
            relay: None,
        },
    )
    .await;
    assert!(
        wire::read_frame(&mut s, 16).await.is_err(),
        "the lent computer does not answer ok after it was turned off"
    );
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(keys_text(&lent), "", "no key went in after the revoke");
    assert!(lent.places.lend().peers(&lent.root).is_empty());
}

#[tokio::test]
async fn a_pair_that_is_not_kept_is_taken_out_again_and_one_that_is_stays() {
    let (lent, _) = pair_of();
    let at = open(&lent).await;
    let mut s = to_offer(&at, &lent).await;
    grant(&mut s).await;
    assert_eq!(wire::read_frame(&mut s, 16).await.unwrap(), b"ok");
    assert!(
        keys_text(&lent).contains(&keys::tag_of(ED)),
        "authorized first"
    );
    drop(s);
    for _ in 0..80 {
        if keys_text(&lent).is_empty() && lent.places.lend().peers(&lent.root).is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(
        keys_text(&lent),
        "",
        "the other computer never said it kept the pair"
    );
    assert!(lent.places.lend().peers(&lent.root).is_empty());
    settled(&lent, |s| s["ended"] == 1).await;
    let mut s = to_offer(&at, &lent).await;
    grant(&mut s).await;
    assert_eq!(wire::read_frame(&mut s, 16).await.unwrap(), b"ok");
    wire::write_frame(&mut s, b"k").await.unwrap();
    settled(&lent, |s| s["paired"].is_string()).await;
    assert!(keys_text(&lent).contains(&keys::tag_of(ED)), "kept");
    assert_eq!(lent.places.lend().peers(&lent.root), vec![keys::tag_of(ED)]);
}
