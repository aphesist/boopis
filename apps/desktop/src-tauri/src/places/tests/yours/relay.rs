//! What the relay keeps and refuses: the enroll fallback, a computer that leaves, the pins of keys that are gone, a pin that cannot
//! be made, and a host that opens connections and says nothing.

use std::net::SocketAddr;

use tokio::io::AsyncReadExt;
use tokio::net::{TcpSocket, TcpStream};

use super::guard::slow_lent;
use super::wake::{Counts, MAC, relay_with, table, wake, why};
use super::*;
use crate::places::yours::relay::ask::ask;
use crate::places::yours::relay::id::{Id, hex, unhex};
use crate::places::yours::relay::pending::{PER_IP, Pending};
use crate::places::yours::relay::serve::{Request, identity};
use crate::places::yours::relay::table::Table;

#[tokio::test]
async fn an_unknown_mac_does_not_start_the_window_the_enroll_then_wake_retry_needs() {
    let tmp = tempfile::tempdir().unwrap();
    let asker = [1u8; 32];
    let t = table(tmp.path(), &asker);
    let counts = Arc::new(Counts::default());
    let relay = relay_with(&counts);
    let r = relay.handle(&t, &asker, wake(MAC), 1_000).await;
    assert_eq!(why(&r), "unknown");
    let e = Request::Enroll { mac: MAC.into() };
    assert!(relay.handle(&t, &asker, e, 1_000).await.ok);
    let r = relay.handle(&t, &asker, wake(MAC), 1_000).await;
    assert!(r.ok, "the retry is not busy: {:?}", r.why);
    assert_eq!(counts.0.lock().unwrap().len(), 1);
    // and a wake that sent nothing counted for nothing
    let again = relay.handle(&t, &asker, wake(MAC), 1_001).await;
    assert_eq!(why(&again), "busy", "a packet that went does count");
}

#[tokio::test]
async fn leaving_unpins_the_asker_with_what_it_enrolled_and_its_counts_start_again() {
    let tmp = tempfile::tempdir().unwrap();
    let (asker, other) = ([1u8; 32], [2u8; 32]);
    let t = table(tmp.path(), &asker);
    t.pin("0c0d", &hex(&other)).unwrap();
    let relay = relay_with(&Arc::new(Counts::default()));
    let e = Request::Enroll { mac: MAC.into() };
    assert!(relay.handle(&t, &asker, e.clone(), 0).await.ok);
    assert!(relay.handle(&t, &other, e, 0).await.ok);
    assert!(relay.handle(&t, &asker, wake(MAC), 1_000).await.ok);
    assert!(relay.handle(&t, &asker, Request::Leave {}, 1_001).await.ok);
    assert!(!t.has(&asker) && t.has(&other), "only the one that left");
    let r = relay.handle(&t, &asker, wake(MAC), 1_002).await;
    assert_eq!(why(&r), "unpaired");
    let r = relay.handle(&t, &asker, Request::Leave {}, 1_003).await;
    assert_eq!(why(&r), "unpaired", "only a pinned certificate may say it");
    // the other keeps what it enrolled
    assert!(relay.handle(&t, &other, wake(MAC), 1_004).await.ok);
    // pinned again, it starts from nothing: no enrolled MAC, and no ten seconds left from before
    t.pin("0a0b", &hex(&asker)).unwrap();
    let r = relay.handle(&t, &asker, wake(MAC), 1_005).await;
    assert_eq!(why(&r), "unknown");
    let e = Request::Enroll { mac: MAC.into() };
    assert!(relay.handle(&t, &asker, e, 1_006).await.ok);
    assert!(relay.handle(&t, &asker, wake(MAC), 1_007).await.ok);
}

#[test]
fn a_request_to_leave_has_no_room_for_a_field() {
    assert!(serde_json::from_str::<Request>(r#"{"op":"leave"}"#).is_ok());
    assert!(
        serde_json::from_str::<Request>(r#"{"op":"leave","mac":"aa:bb:cc:00:11:22"}"#).is_err()
    );
}

#[tokio::test]
async fn unpairing_from_the_asking_side_takes_its_pin_out_of_the_lent_computers_relay() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
    let mine = unhex(&identity(&this.root).unwrap().hex()).unwrap();
    assert!(Table::at(&lent.root).has(&mine), "pinned by the pairing");
    this.places
        .forget(&this.root, "server-mac-mini")
        .await
        .unwrap();
    assert!(!Table::at(&lent.root).has(&mine), "unpinned by the unpair");
}

#[tokio::test]
async fn a_relay_starting_drops_the_pins_of_keys_that_are_no_longer_authorized() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
    let mine = unhex(&identity(&this.root).unwrap().hex()).unwrap();
    let t = Table::at(&lent.root);
    lent.places.lend().resume(&lent.root).await;
    assert!(t.has(&mine), "its key is still there");
    // another pin whose key is not in the file
    t.pin("0123456789abcdef", &hex(&[9u8; 32])).unwrap();
    lent.places.lend().resume(&lent.root).await;
    assert!(t.has(&mine) && !t.has(&[9u8; 32]));
    // the person took the key out of the file
    std::fs::write(&lent.authorized, "").unwrap();
    lent.places.lend().resume(&lent.root).await;
    assert!(!t.has(&mine));
}

#[tokio::test]
async fn a_pin_that_cannot_be_made_takes_the_key_just_written_out_again() {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    let t = Table::at(&lent.root);
    for i in 0..32u8 {
        t.pin(&format!("{i:016x}"), &hex(&[i + 10; 32])).unwrap();
    }
    let (out, _) = drive(&lent, &this, &at, (true, true)).await;
    assert!(out.is_err(), "the pairing is refused");
    let text = std::fs::read_to_string(&lent.authorized).unwrap_or_default();
    assert!(!text.contains("boopis:"), "no key stays: {text}");
    assert!(Record::load(&this.root).servers.is_empty());
}

#[test]
fn a_source_has_a_few_handshakes_and_gives_the_seat_back() {
    let all = Pending::default();
    let (a, b): (std::net::IpAddr, std::net::IpAddr) =
        ("10.0.0.1".parse().unwrap(), "10.0.0.2".parse().unwrap());
    let seats: Vec<_> = (0..PER_IP).map(|_| all.take(a).unwrap()).collect();
    assert!(all.take(a).is_none(), "no more than {PER_IP} from one");
    assert!(all.take(b).is_some(), "another source is not affected");
    drop(seats);
    assert!(all.take(a).is_some());
}

async fn from(ip: &str, to: SocketAddr) -> TcpStream {
    let s = TcpSocket::new_v4().unwrap();
    s.bind(SocketAddr::new(ip.parse().unwrap(), 0)).unwrap();
    s.connect(to).await.unwrap()
}

#[tokio::test]
async fn one_address_that_says_nothing_cannot_keep_the_others_out() {
    let tmp = tempfile::tempdir().unwrap();
    let mine_tmp = tempfile::tempdir().unwrap();
    let me = Id::load_or_make(&mine_tmp.path().join("id.json")).unwrap();
    table(tmp.path(), &unhex(&me.hex()).unwrap());
    let relay = Arc::new(relay_with(&Arc::new(Counts::default())));
    let (fp, port) = relay.ensure(tmp.path()).await.unwrap();
    let addr: SocketAddr = format!("127.0.0.1:{port}").parse().unwrap();
    let mut idle = Vec::new();
    for _ in 0..PER_IP {
        idle.push(from("127.0.0.2", addr).await);
    }
    // its next connection is let go as it arrives
    let mut third = from("127.0.0.2", addr).await;
    let mut b = [0u8; 1];
    let read = tokio::time::timeout(Duration::from_secs(1), third.read(&mut b)).await;
    assert!(
        matches!(read, Ok(Ok(0) | Err(_))),
        "closed at once, not held"
    );
    // while the others are answered, from this address and from another one
    let enroll = Request::Enroll { mac: MAC.into() };
    let pinned = unhex(&fp).unwrap();
    assert_eq!(ask(addr, &me, pinned, &enroll).await, Ok(()));
    let socket = from("127.0.0.3", addr).await;
    drop(socket);
    assert_eq!(ask(addr, &me, pinned, &wake(MAC)).await, Ok(()));
    relay.stop();
}

#[tokio::test]
async fn an_unlend_while_the_system_asks_does_not_start_the_relay_again() {
    let (lent, ..) = slow_lent();
    lent.places
        .lend()
        .relay()
        .set_env(super::wake::loopback(None));
    let opening = lent.places.lend().open(&lent.root, false);
    let unlending = async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        lent.places.lend().close(&lent.root, true).await.unwrap();
    };
    let (out, ()) = tokio::join!(opening, unlending);
    assert_eq!(out.unwrap()["open"], false);
    assert!(
        !lent.places.lend().relay().listening(),
        "no relay after the unlend"
    );
    let again = lent.places.lend().open(&lent.root, false).await.unwrap();
    assert_eq!(again["open"], true);
    assert!(lent.places.lend().relay().listening());
}
