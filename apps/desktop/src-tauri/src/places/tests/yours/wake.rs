//! Waking: the magic packet's bytes, what the relay refuses, and one host asking another to relay a wake over loopback while a
//! fake UDP listener reads the packet that goes out.

use std::net::SocketAddr;
use std::time::Duration;

use tokio::net::UdpSocket;

use super::*;
use crate::places::yours::relay::ask::{Answer, ask};
use crate::places::yours::relay::id::{Id, hex, unhex};
use crate::places::yours::relay::serve::{Env as RelayEnv, Relay, Request, To, Wake, identity};
use crate::places::yours::relay::table::{PER_ASKER, SAME_MAC_MS, Table};
use crate::places::yours::wake::{colon, mac_bytes, magic, send_to};

/// A relay environment on loopback: it listens there and sends its packet to `to` (nowhere that matters when `None`).
pub(super) fn loopback(to: Option<SocketAddr>) -> RelayEnv {
    RelayEnv {
        bind: "127.0.0.1:0".parse().unwrap(),
        waker: Arc::new(To(to.unwrap_or_else(|| "127.0.0.1:9".parse().unwrap()))),
        poll: (Duration::from_millis(400), Duration::from_millis(50)),
    }
}

pub(super) const MAC: &str = "aa:bb:cc:00:11:33";

#[test]
fn the_magic_packet_is_six_ff_and_the_mac_sixteen_times() {
    let mac = mac_bytes("AA:bb:cc:00:11:22").unwrap();
    assert_eq!(mac, [0xaa, 0xbb, 0xcc, 0x00, 0x11, 0x22]);
    let p = magic(mac);
    assert_eq!(p.len(), 102);
    assert_eq!(&p[..6], &[0xff; 6]);
    assert!(p[6..].chunks(6).all(|c| c == mac) && p[6..].len() == 96);
    assert_eq!(colon(mac), "aa:bb:cc:00:11:22");
    for bad in [
        "",
        "aa:bb",
        "aa:bb:cc:00:11:2g",
        "aa-bb-cc-00-11-22",
        "aa:bb:cc:00:11:22:33",
    ] {
        assert_eq!(mac_bytes(bad), None, "{bad}");
    }
}

#[tokio::test]
async fn the_packet_goes_out_as_one_udp_datagram_to_the_target() {
    let listener = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let mac = mac_bytes(MAC).unwrap();
    send_to(&mac, listener.local_addr().unwrap()).await.unwrap();
    let mut buf = [0u8; 256];
    let (n, _) = tokio::time::timeout(Duration::from_secs(2), listener.recv_from(&mut buf))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(&buf[..n], &magic(mac));
}

/// A waker that counts what it is asked to send.
#[derive(Default)]
pub(super) struct Counts(pub(super) Mutex<Vec<[u8; 6]>>);

#[async_trait]
impl Wake for Arc<Counts> {
    async fn send(&self, mac: &[u8; 6]) -> std::result::Result<(), String> {
        self.0.lock().unwrap().push(*mac);
        Ok(())
    }
}

pub(super) fn relay_with(counts: &Arc<Counts>) -> Relay {
    Relay::new(RelayEnv {
        bind: "127.0.0.1:0".parse().unwrap(),
        waker: Arc::new(counts.clone()),
        poll: (Duration::ZERO, Duration::ZERO),
    })
}

pub(super) fn table(tmp: &Path, who: &[u8; 32]) -> Table {
    let t = Table::at(tmp);
    t.pin("0a0b", &hex(who)).unwrap();
    t
}

pub(super) fn wake(mac: &str) -> Request {
    Request::Wake { mac: mac.into() }
}

pub(super) fn why(r: &crate::places::yours::relay::serve::Reply) -> &str {
    r.why.as_deref().unwrap_or("")
}

#[tokio::test]
async fn the_relay_refuses_an_unknown_mac_an_unpaired_asker_and_a_malformed_one() {
    let tmp = tempfile::tempdir().unwrap();
    let (asker, stranger) = ([1u8; 32], [2u8; 32]);
    let t = table(tmp.path(), &asker);
    let counts = Arc::new(Counts::default());
    let relay = relay_with(&counts);
    let r = relay.handle(&t, &asker, wake(MAC), 1_000).await;
    assert_eq!((r.ok, why(&r)), (false, "unknown"), "nothing was enrolled");
    let r = relay.handle(&t, &stranger, wake(MAC), 1_000).await;
    assert_eq!((r.ok, why(&r)), (false, "unpaired"));
    // enrolling is the asker's too, and only a pinned asker may
    let e = Request::Enroll { mac: MAC.into() };
    assert_eq!(
        why(&relay.handle(&t, &stranger, e.clone(), 1_000).await),
        "unpaired"
    );
    for bad in ["", "not a mac", "aa:bb:cc:00:11:22:33", "127.0.0.1"] {
        let r = relay.handle(&t, &asker, wake(bad), 2_000).await;
        assert_eq!(why(&r), "malformed", "{bad}");
    }
    assert!(
        counts.0.lock().unwrap().is_empty(),
        "no packet for any of them"
    );
    // an enrolled MAC is sent, as the six bytes it is, and another one is still refused
    assert!(relay.handle(&t, &asker, e, 3_000).await.ok);
    assert!(relay.handle(&t, &asker, wake(MAC), 20_000).await.ok);
    let other = relay
        .handle(&t, &asker, wake("aa:bb:cc:00:11:44"), 25_000)
        .await;
    assert_eq!(why(&other), "unknown");
    assert_eq!(*counts.0.lock().unwrap(), vec![mac_bytes(MAC).unwrap()]);
    // forgotten, it is refused again
    relay
        .handle(&t, &asker, Request::Forget { mac: MAC.into() }, 6_000)
        .await;
    assert_eq!(
        why(&relay.handle(&t, &asker, wake(MAC), 70_000).await),
        "unknown"
    );
}

#[tokio::test]
async fn the_relay_answers_too_many_requests_with_busy() {
    let tmp = tempfile::tempdir().unwrap();
    let asker = [1u8; 32];
    let t = table(tmp.path(), &asker);
    let counts = Arc::new(Counts::default());
    let relay = relay_with(&counts);
    let macs: Vec<String> = (0..16).map(|i| format!("aa:bb:cc:00:11:{i:02x}")).collect();
    for m in &macs {
        assert!(
            relay
                .handle(&t, &asker, Request::Enroll { mac: m.clone() }, 0)
                .await
                .ok
        );
    }
    for (i, m) in macs.iter().take(PER_ASKER).enumerate() {
        assert!(
            relay.handle(&t, &asker, wake(m), 100 + i as u64).await.ok,
            "{i}"
        );
    }
    let r = relay.handle(&t, &asker, wake(&macs[PER_ASKER]), 200).await;
    assert_eq!(
        (r.ok, why(&r)),
        (false, "busy"),
        "more than {PER_ASKER} in a minute"
    );
    // a minute later it may ask again
    assert!(
        relay
            .handle(&t, &asker, wake(&macs[PER_ASKER]), 61_000)
            .await
            .ok
    );
    assert_eq!(counts.0.lock().unwrap().len(), PER_ASKER + 1);
    // the same MAC waits its own few seconds
    let again = relay
        .handle(&t, &asker, wake(&macs[PER_ASKER]), 61_000 + SAME_MAC_MS - 1)
        .await;
    assert_eq!(why(&again), "busy");
}

#[test]
fn a_request_has_no_room_for_an_address() {
    for text in [
        r#"{"op":"wake","mac":"aa:bb:cc:00:11:22","to":"10.0.0.1"}"#,
        r#"{"op":"wake","mac":"aa:bb:cc:00:11:22","port":7}"#,
        r#"{"op":"send","mac":"aa:bb:cc:00:11:22"}"#,
        r#"{"op":"wake"}"#,
    ] {
        assert!(serde_json::from_str::<Request>(text).is_err(), "{text}");
    }
    assert!(serde_json::from_str::<Request>(r#"{"op":"wake","mac":"aa:bb:cc:00:11:22"}"#).is_ok());
}

#[test]
fn a_fingerprint_is_sixty_four_lower_case_hex_digits() {
    let f = [0xabu8; 32];
    assert_eq!(unhex(&hex(&f)), Some(f));
    for bad in ["", "AB", &"AB".repeat(32), &"g".repeat(64), &"a".repeat(63)] {
        assert_eq!(unhex(bad), None, "{bad}");
    }
}

#[tokio::test]
async fn the_relay_certificate_is_kept_between_runs() {
    let tmp = tempfile::tempdir().unwrap();
    let a = identity(tmp.path()).unwrap();
    assert_eq!(a.hex(), identity(tmp.path()).unwrap().hex());
    let other = tempfile::tempdir().unwrap();
    assert_ne!(a.hex(), identity(other.path()).unwrap().hex());
}

pub(super) fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

#[tokio::test]
async fn one_host_asks_another_to_wake_a_third_and_the_exact_packet_arrives() {
    let fake = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    // the relay: awake (its SSH port answers), on the sleeping computer's network
    let up = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let relay = machine_as(
        Arc::new(FakeSsh::new()),
        Ok(()),
        ("aa:bb:cc:00:11:22", "192.168.1.255"),
        ("Relay", up.local_addr().unwrap().port()),
    );
    relay
        .places
        .lend()
        .relay()
        .set_env(loopback(Some(fake.local_addr().unwrap())));
    // the sleeping one: nothing answers on its SSH port
    let asleep = machine_as(
        Arc::new(FakeSsh::new()),
        Ok(()),
        (MAC, "192.168.1.255"),
        ("Sleeper", free_port()),
    );
    // this computer is on another network
    let this = machine_as(
        Arc::new(FakeSsh::new()),
        Ok(()),
        ("aa:bb:cc:00:11:99", "10.0.0.255"),
        ("Asker", 22),
    );
    for lent in [&relay, &asleep] {
        let at = open(lent).await;
        let (out, _) = drive(lent, &this, &at, (true, true)).await;
        out.unwrap();
    }
    let r = Record::load(&this.root);
    assert_eq!(r.servers.len(), 2);
    assert!(
        r.servers
            .iter()
            .all(|s| s.paired.as_ref().unwrap().relay.is_some())
    );
    let sleeper = r
        .servers
        .iter()
        .find(|s| s.name == "Sleeper")
        .unwrap()
        .id
        .clone();
    // the list says so: the relay is awake, the other asleep and wakeable from here only through it
    let list = this.places.list(&this.root).await;
    let power = |name: &str| list.iter().find(|p| p["label"] == name).unwrap().clone();
    assert_eq!(power("Relay")["power"], "awake");
    assert_eq!(
        (
            power("Sleeper")["power"].as_str(),
            power("Sleeper")["can_wake"].as_bool()
        ),
        (Some("asleep"), Some(true))
    );
    // the wake goes through the relay; the sleeper never answers, so it ends as a failed wake, but the packet was sent
    let out = this.places.wake(&this.root, &sleeper).await;
    assert!(out.is_err(), "nothing woke");
    let mut buf = [0u8; 256];
    let (n, _) = tokio::time::timeout(Duration::from_secs(2), fake.recv_from(&mut buf))
        .await
        .expect("the relay sent a packet")
        .unwrap();
    assert_eq!(
        &buf[..n],
        &magic(mac_bytes(MAC).unwrap()),
        "exactly the magic packet"
    );
    // and only that one: no second datagram follows
    assert!(
        tokio::time::timeout(Duration::from_millis(200), fake.recv_from(&mut buf))
            .await
            .is_err()
    );
}

#[tokio::test]
async fn a_relay_answers_only_the_certificates_of_its_pairings_and_only_for_enrolled_macs() {
    let fake = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let up = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let relay = machine_as(
        Arc::new(FakeSsh::new()),
        Ok(()),
        ("aa:bb:cc:00:11:22", "192.168.1.255"),
        ("Relay", up.local_addr().unwrap().port()),
    );
    relay
        .places
        .lend()
        .relay()
        .set_env(loopback(Some(fake.local_addr().unwrap())));
    let this = machine_as(
        Arc::new(FakeSsh::new()),
        Ok(()),
        ("aa:bb:cc:00:11:99", "10.0.0.255"),
        ("Asker", 22),
    );
    let at = open(&relay).await;
    drive(&relay, &this, &at, (true, true)).await.0.unwrap();
    let pin = Record::load(&this.root).servers[0]
        .paired
        .clone()
        .unwrap()
        .relay
        .unwrap();
    let addr: SocketAddr = format!("127.0.0.1:{}", pin.port).parse().unwrap();
    let pinned = unhex(&pin.fp).unwrap();
    let me = identity(&this.root).unwrap();
    // this computer's certificate was given at the pairing; a MAC it never enrolled is refused
    assert_eq!(
        ask(addr, &me, pinned, &wake(MAC)).await,
        Err(Answer::No("unknown".into()))
    );
    // a certificate nobody gave at a pairing does not get past the handshake
    let tmp = tempfile::tempdir().unwrap();
    let stranger = Id::load_or_make(&tmp.path().join("id.json")).unwrap();
    assert_eq!(
        ask(addr, &stranger, pinned, &wake(MAC)).await,
        Err(Answer::Down)
    );
    // and a relay that is not the pinned one is not talked to
    assert_eq!(
        ask(addr, &me, [7u8; 32], &wake(MAC)).await,
        Err(Answer::Down)
    );
    assert!(
        tokio::time::timeout(Duration::from_millis(200), fake.recv_from(&mut [0u8; 8]))
            .await
            .is_err()
    );
    // revoking from the lent side takes the pin out: the relay stops answering this computer
    let tag = Record::load(&this.root).servers[0]
        .paired
        .clone()
        .unwrap()
        .tag;
    relay.places.lend().revoke(&relay.root, &tag).await.unwrap();
    assert_eq!(ask(addr, &me, pinned, &wake(MAC)).await, Err(Answer::Down));
}
