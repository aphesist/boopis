//! The pairing window, the code with fixed vectors, the binding to both certificates and keys, and what a peer may send.

use std::fmt::Write as _;

use tokio::io::AsyncWriteExt;

use crate::places::pair::proto::{Order, Role, Sas, code_of, commitment};
use crate::places::pair::window::{ENDED_MAX, LIFE_MS, Refusal, Window};
use crate::places::pair::wire::{Bad, Grant, MAX_FRAME, Offer, read_frame, write_frame};

#[test]
fn an_attempt_lives_two_minutes() {
    let mut w = Window::open(1_000);
    assert!(!w.closed(1_000 + LIFE_MS - 1));
    assert_eq!(w.begin(1_000 + LIFE_MS - 1), Ok(()));
    let mut w = Window::open(1_000);
    assert!(w.closed(1_000 + LIFE_MS));
    assert_eq!(w.begin(1_000 + LIFE_MS), Err(Refusal::Closed));
}

#[test]
fn one_attempt_at_a_time_and_an_ended_one_gives_the_next_its_two_minutes() {
    let mut w = Window::open(0);
    assert_eq!(w.begin(1), Ok(()));
    assert_eq!(
        w.begin(2),
        Err(Refusal::Busy),
        "no second attempt while one goes"
    );
    assert!(w.end(100_000));
    assert!(
        !w.closed(100_000 + LIFE_MS - 1),
        "the next has its own two minutes"
    );
    assert!(w.closed(100_000 + LIFE_MS));
    assert_eq!(w.begin(100_001), Ok(()));
}

#[test]
fn three_ended_attempts_close_the_window() {
    let mut w = Window::open(0);
    for i in 1..=ENDED_MAX {
        assert!(w.begin(u64::from(i)).is_ok());
        assert_eq!(w.end(u64::from(i)), i < ENDED_MAX);
    }
    assert_eq!(w.ended(), ENDED_MAX);
    assert!(w.closed(10));
    assert_eq!(w.begin(10), Err(Refusal::Closed));
}

#[test]
fn a_pair_closes_the_window() {
    let mut w = Window::open(0);
    w.begin(1).unwrap();
    w.succeed();
    assert_eq!(w.begin(2), Err(Refusal::Closed));
}

fn hex(b: &[u8]) -> String {
    b.iter().fold(String::new(), |mut s, x| {
        let _ = write!(s, "{x:02x}");
        s
    })
}

const FPS: ([u8; 32], [u8; 32]) = ([1u8; 32], [2u8; 32]);

/// The code is a function of the secret, both fingerprints, and each end's key and nonce: fixed inputs, the same six digits.
#[test]
fn the_code_has_a_fixed_vector_and_every_input_changes_it() {
    let (this, lent) = (([3u8; 32], [4u8; 16]), ([5u8; 32], [6u8; 16]));
    let code = code_of(&[7u8; 32], &FPS, &this, &lent);
    assert_eq!(code, VECTOR_CODE);
    assert_eq!(hex(&commitment(&this.1, &this.0)), VECTOR_COMMIT);
    assert_eq!(
        code_of(&[7u8; 32], &FPS, &this, &lent),
        code,
        "the same every time"
    );
    assert_ne!(code_of(&[8u8; 32], &FPS, &this, &lent), code, "the secret");
    assert_ne!(
        code_of(&[7u8; 32], &([9u8; 32], FPS.1), &this, &lent),
        code,
        "this certificate"
    );
    assert_ne!(
        code_of(&[7u8; 32], &(FPS.0, [9u8; 32]), &this, &lent),
        code,
        "the lent certificate"
    );
    assert_ne!(
        code_of(&[7u8; 32], &FPS, &([9u8; 32], this.1), &lent),
        code,
        "this key"
    );
    assert_ne!(
        code_of(&[7u8; 32], &FPS, &(this.0, [9u8; 16]), &lent),
        code,
        "this nonce"
    );
    assert_ne!(
        code_of(&[7u8; 32], &FPS, &this, &([9u8; 32], lent.1)),
        code,
        "the lent key"
    );
    assert_ne!(
        code_of(&[7u8; 32], &FPS, &this, &(lent.0, [9u8; 16])),
        code,
        "the lent nonce"
    );
    assert!(code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit()));
}

const VECTOR_CODE: &str = "885424";
const VECTOR_COMMIT: &str = "ae6259bc1ead199977efee6e776c724862a2f3d73149bbb08493ddc422a72f79";

/// Run both halves in the order the wire has: commit, the lent reveal, this reveal.
fn run(this_fp: ([u8; 32], [u8; 32]), lent_fp: ([u8; 32], [u8; 32])) -> (String, String) {
    let mut a = Sas::new(Role::This, this_fp.0, this_fp.1).unwrap();
    let mut b = Sas::new(Role::Lent, lent_fp.0, lent_fp.1).unwrap();
    b.take_commit(&a.commit()).unwrap();
    a.take_reveal(&b.reveal().unwrap()).unwrap();
    b.take_reveal(&a.reveal().unwrap()).unwrap();
    (a.code().unwrap(), b.code().unwrap())
}

#[test]
fn both_ends_show_the_same_code_when_nothing_is_between_them() {
    for _ in 0..20 {
        let (a, b) = run(FPS, FPS);
        assert_eq!(a, b);
        assert!(a.len() == 6 && a.bytes().all(|c| c.is_ascii_digit()), "{a}");
    }
}

#[test]
fn a_swapped_certificate_shows_another_code_on_each_side() {
    let (a, b) = run(FPS, (FPS.0, [9u8; 32]));
    assert_ne!(a, b, "a relay's certificate toward the lent computer");
    let (a, b) = run(FPS, ([9u8; 32], FPS.1));
    assert_ne!(a, b, "a relay's certificate toward this computer");
}

/// A relay between the two: each end sees the relay's certificate (`near`, `far`) where it should see the other end's, and the
/// relay holds a half toward each end. The codes the two people read, with the fingerprints each end sees.
fn through_a_relay(
    this_sees: ([u8; 32], [u8; 32]),
    lent_sees: ([u8; 32], [u8; 32]),
) -> (String, String) {
    let mut this = Sas::new(Role::This, this_sees.0, this_sees.1).unwrap();
    let mut lent = Sas::new(Role::Lent, lent_sees.0, lent_sees.1).unwrap();
    let mut toward_lent = Sas::new(Role::This, lent_sees.0, lent_sees.1).unwrap();
    let mut toward_this = Sas::new(Role::Lent, this_sees.0, this_sees.1).unwrap();
    toward_this.take_commit(&this.commit()).unwrap();
    lent.take_commit(&toward_lent.commit()).unwrap();
    toward_lent.take_reveal(&lent.reveal().unwrap()).unwrap();
    this.take_reveal(&toward_this.reveal().unwrap()).unwrap();
    toward_this.take_reveal(&this.reveal().unwrap()).unwrap();
    lent.take_reveal(&toward_lent.reveal().unwrap()).unwrap();
    (this.code().unwrap(), lent.code().unwrap())
}

#[test]
fn a_relay_that_swaps_keys_shows_the_two_people_different_codes() {
    // as on the wire: this end sees (its own, the relay's toward it), the lent end sees (the relay's toward it, its own)
    let (a, b) = through_a_relay(([1u8; 32], [3u8; 32]), ([4u8; 32], [2u8; 32]));
    assert_ne!(a, b, "a relay with a certificate for each end");
    // and the keys alone differ it even where the two ends were shown the same fingerprints
    let (a, b) = through_a_relay(FPS, FPS);
    assert_ne!(a, b, "a relay that swaps keys");
}

#[test]
fn a_responder_that_reveals_before_the_commitment_is_refused() {
    let mut lent = Sas::new(Role::Lent, FPS.0, FPS.1).unwrap();
    assert_eq!(
        lent.reveal(),
        Err(Order::Early),
        "no reveal before it holds the commitment"
    );
    let mut this = Sas::new(Role::This, FPS.0, FPS.1).unwrap();
    let mut other = Sas::new(Role::Lent, FPS.0, FPS.1).unwrap();
    other.take_commit(&[0u8; 32]).unwrap();
    let early = other.reveal().unwrap();
    assert_eq!(
        this.take_reveal(&early),
        Err(Order::Early),
        "this computer has not committed yet"
    );
    assert_eq!(
        this.reveal(),
        Err(Order::Early),
        "and reveals nothing before the lent one did"
    );
}

#[test]
fn a_reveal_that_does_not_open_the_commitment_is_refused() {
    let mut this = Sas::new(Role::This, FPS.0, FPS.1).unwrap();
    let mut lent = Sas::new(Role::Lent, FPS.0, FPS.1).unwrap();
    lent.take_commit(&this.commit()).unwrap();
    this.take_reveal(&lent.reveal().unwrap()).unwrap();
    let mut chosen = this.reveal().unwrap();
    chosen[40] ^= 1;
    assert_eq!(
        lent.take_reveal(&chosen),
        Err(Order::Broken),
        "a key picked after the fact"
    );
    assert_eq!(
        lent.take_reveal(&chosen[..40]),
        Err(Order::Broken),
        "a reveal of another length"
    );
    assert_eq!(lent.take_commit(&[0u8; 31]), Err(Order::Broken));
    assert_eq!(
        Sas::new(Role::Lent, FPS.0, FPS.1).unwrap().code(),
        Err(Order::Early)
    );
}

#[tokio::test]
async fn a_frame_longer_than_the_bound_is_refused_unread() {
    let (mut near, mut far) = tokio::io::duplex(64 * 1024);
    tokio::spawn(async move {
        let _ = far.write_all(&u16::MAX.to_be_bytes()).await;
        let _ = far.write_all(&[0u8; 1000]).await;
    });
    assert_eq!(read_frame(&mut near, 100).await, Err(Bad::TooBig));
    let (mut near, mut far) = tokio::io::duplex(64);
    far.write_all(&[0, 10, 1, 2]).await.unwrap();
    drop(far);
    assert_eq!(
        read_frame(&mut near, 100).await,
        Err(Bad::Closed),
        "less than it said"
    );
    let (mut w, _r) = tokio::io::duplex(MAX_FRAME * 2);
    assert!(
        write_frame(&mut w, &vec![0u8; 70_000]).await.is_err(),
        "nothing longer than a frame is sent either"
    );
}

#[tokio::test(start_paused = true)]
async fn a_peer_that_goes_quiet_is_let_go() {
    let (mut near, _far) = tokio::io::duplex(64);
    assert_eq!(read_frame(&mut near, 100).await, Err(Bad::Slow));
}

fn offer() -> Offer {
    Offer {
        name: "Mac mini".into(),
        user: "kai".into(),
        os: "mac".into(),
        port: 22,
        addresses: vec!["192.168.1.20".into()],
        host_keys: vec![format!("ssh-ed25519 {}", super::ED)],
        mac: Some("AA:bb:cc:00:11:22".into()),
        broadcast: Some("192.168.1.255".into()),
        gateway: None,
        relay: None,
    }
}

#[test]
fn an_offer_is_checked_field_by_field() {
    let ok = offer().checked().unwrap();
    assert_eq!(ok.mac.as_deref(), Some("aa:bb:cc:00:11:22"));
    assert_eq!(ok.host_keys.len(), 1);
    let bad = |f: &dyn Fn(&mut Offer)| {
        let mut o = offer();
        f(&mut o);
        assert_eq!(o.checked(), Err(Bad::Malformed));
    };
    bad(&|o| o.user = "-oProxyCommand=x".into());
    bad(&|o| o.user = "kai kai".into());
    bad(&|o| o.name = "Mac\u{202e}mini".into());
    bad(&|o| o.name = "Mac\u{2067}mini".into());
    bad(&|o| o.user = String::new());
    bad(&|o| o.name = "a\nb".into());
    bad(&|o| o.name = "x".repeat(41));
    bad(&|o| o.os = "plan9".into());
    bad(&|o| o.port = 0);
    bad(&|o| o.addresses = vec!["not an address".into()]);
    bad(&|o| o.addresses = vec!["10.0.0.1".into(); 9]);
    bad(&|o| o.mac = Some("aa:bb".into()));
    bad(&|o| o.broadcast = Some("300.1.1.1".into()));
    bad(&|o| o.host_keys = vec!["ssh-ed25519".into()]);
    bad(&|o| o.host_keys = vec![format!("ssh-ed25519 {}", "A".repeat(2000))]);
    bad(&|o| o.host_keys = vec!["ssh-ed25519 AAAA".to_owned(); 9]);
}

#[test]
fn a_windows_user_may_have_a_space_inside_its_name_and_no_other_system_s() {
    let user = |os: &str, u: &str| {
        let mut o = offer();
        (o.os, o.user) = (os.into(), u.into());
        o.checked().map(|c| c.user)
    };
    assert_eq!(user("windows", "Kai Smith").as_deref(), Ok("Kai Smith"));
    assert_eq!(user("windows", "kai.smith").as_deref(), Ok("kai.smith"));
    for bad in [
        " kai",
        "kai ",
        "-oX y",
        "kai;calc",
        "ka'i",
        "kai\\x",
        "kai\u{a0}x",
    ] {
        assert_eq!(user("windows", bad), Err(Bad::Malformed), "{bad:?}");
    }
    assert_eq!(user("linux", "kai smith"), Err(Bad::Malformed));
    assert_eq!(user("mac", "kai smith"), Err(Bad::Malformed));
}

#[test]
fn a_released_attempt_is_not_counted_and_leaves_the_window_as_old_as_it_was() {
    let mut w = Window::open(0);
    for _ in 0..5 {
        w.begin(1).unwrap();
        assert_eq!(w.begin(2), Err(Refusal::Busy));
        w.release();
    }
    assert_eq!(w.ended(), 0);
    assert!(
        !w.closed(LIFE_MS - 1) && w.closed(LIFE_MS),
        "its age did not move"
    );
    w.release();
    assert_eq!(
        w.begin(LIFE_MS - 1),
        Ok(()),
        "releasing nothing changes nothing"
    );
}

#[test]
fn keys_are_read_as_standard_base64_and_nothing_near_it() {
    use crate::places::b64;
    assert_eq!(b64::decode("QUJD").unwrap(), b"ABC");
    assert_eq!(b64::decode("QUI=").unwrap(), b"AB");
    assert_eq!(b64::decode("QQ==").unwrap(), b"A");
    for bytes in [&b""[..], b"a", b"ab", b"abc", b"abcd", &[0xfb, 0xff, 0xfe]] {
        let text = b64::encode(bytes);
        assert_eq!(b64::decode(&text).unwrap_or_default(), bytes, "{text}");
    }
    for bad in [
        "",
        "QUJ",
        "QUJD=",
        "QQ=",
        "QQ==x",
        "QQ==QQ==",
        "QUI=\n",
        " QUJD",
        "QUJD ",
        "Q=JD",
        "===",
        "QUJD====",
        "-_-_",
        "+/+-",
        "QR==",
        "QUJ=",
        "QU\u{0}D",
        "\u{ff21}UJD",
    ] {
        assert_eq!(b64::decode(bad), None, "{bad:?}");
    }
    assert!(
        b64::decode("+/+/").is_some(),
        "the standard alphabet's own last two"
    );
    assert_eq!(
        b64::decode("-_-_"),
        None,
        "the URL alphabet is not accepted"
    );
}

#[test]
fn a_host_key_or_grant_with_trailing_junk_is_dropped() {
    let junk = format!("{}=x", super::ED.trim_end_matches('='));
    let mut o = offer();
    o.host_keys = vec![format!("ssh-ed25519 {junk}")];
    assert!(
        o.checked().unwrap().host_keys.is_empty(),
        "the key does not read"
    );
    let url = super::ED.replace('+', "-").replace('/', "_");
    if url != super::ED {
        o.host_keys = vec![format!("ssh-ed25519 {url}")];
        assert!(o.checked().unwrap().host_keys.is_empty());
    }
    let grant = |blob: &str| {
        Grant {
            public: format!("ssh-ed25519 {blob}"),
            relay: None,
        }
        .checked()
    };
    assert!(grant(super::ED).is_ok());
    assert_eq!(grant(&format!("{}x", super::ED)), Err(Bad::Malformed));
    assert_eq!(grant(&format!("{}=", super::ED)), Err(Bad::Malformed));
}

#[test]
fn a_grant_is_one_ed25519_key_and_nothing_else() {
    let key = |s: &str| {
        Grant {
            public: s.to_owned(),
            relay: None,
        }
        .checked()
    };
    assert!(key(&format!("ssh-ed25519 {}", super::ED)).is_ok());
    assert_eq!(
        key(&format!("ssh-ed25519 {} comment", super::ED)),
        Err(Bad::Malformed)
    );
    assert_eq!(key(&format!("ssh-rsa {}", super::ED)), Err(Bad::Malformed));
    assert_eq!(key("ssh-ed25519 AAAA"), Err(Bad::Malformed));
    assert_eq!(
        key(&format!("command=\"x\" ssh-ed25519 {}", super::ED)),
        Err(Bad::Malformed)
    );
    assert_eq!(key(""), Err(Bad::Malformed));
}

/// Bytes of every shape through the parsers: none may panic.
#[test]
fn a_peer_s_bytes_never_panic_a_parser() {
    let mut seed = 77u64;
    for n in 0..400usize {
        let b: Vec<u8> = (0..n % 200)
            .map(|_| {
                seed = seed
                    .wrapping_mul(6_364_136_223_846_793_005)
                    .wrapping_add(1_442_695_040_888_963_407);
                (seed >> 56) as u8
            })
            .collect();
        let _ = serde_json::from_slice::<Offer>(&b).map(|o| o.checked());
        let _ = serde_json::from_slice::<Grant>(&b).map(|g| g.checked());
        let mut lent = Sas::new(Role::Lent, FPS.0, FPS.1).unwrap();
        let _ = lent.take_commit(&b);
        let _ = lent.take_reveal(&b);
    }
    for text in [
        "{}",
        "[]",
        "null",
        "{\"name\":1}",
        "{\"public\":null}",
        "\u{0}",
        "{\"name\":\"x\",\"user\":\"y\",\"os\":\"mac\",\"port\":65536,\"addresses\":[],\"host_keys\":[]}",
    ] {
        let _ = serde_json::from_str::<Offer>(text).map(|o| o.checked());
        let _ = serde_json::from_str::<Grant>(text).map(|g| g.checked());
    }
}
