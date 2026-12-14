//! The code's window, the exchange with fixed vectors, the binding to both certificates, and what a peer may send.

use std::fmt::Write as _;
use std::sync::Mutex as StdMutex;

use rand_core::{CryptoRng, RngCore};
use tokio::io::AsyncWriteExt;

use crate::places::pair::proto::{Role, start, tag, tag_key, tag_ok};
use crate::places::pair::window::{LIFE_MS, Refusal, WRONG_MAX, Window, clean, new_code};
use crate::places::pair::wire::{Bad, Grant, MAX_FRAME, Offer, read_frame, write_frame};

/// A random source that is the same every run, for vectors.
struct Fixed(u64);

impl RngCore for Fixed {
    fn next_u32(&mut self) -> u32 {
        (self.next_u64() >> 32) as u32
    }
    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn fill_bytes(&mut self, dest: &mut [u8]) {
        for chunk in dest.chunks_mut(8) {
            let n = self.next_u64().to_le_bytes();
            chunk.copy_from_slice(&n[..chunk.len()]);
        }
    }
    fn try_fill_bytes(&mut self, dest: &mut [u8]) -> Result<(), rand_core::Error> {
        self.fill_bytes(dest);
        Ok(())
    }
}
impl CryptoRng for Fixed {}

fn hex(b: &[u8]) -> String {
    b.iter().fold(String::new(), |mut s, x| {
        let _ = write!(s, "{x:02x}");
        s
    })
}

#[test]
fn a_code_lives_two_minutes() {
    let mut w = Window::open(1_000, "123456".into());
    assert_eq!(w.code(1_000 + LIFE_MS - 1), Some("123456"));
    assert_eq!(w.begin(1_000 + LIFE_MS - 1), Ok("123456".to_owned()));
    let mut w = Window::open(1_000, "123456".into());
    assert_eq!(w.code(1_000 + LIFE_MS), None);
    assert_eq!(w.begin(1_000 + LIFE_MS), Err(Refusal::Closed));
    assert!(w.closed(1_000 + LIFE_MS));
}

#[test]
fn a_code_serves_one_try_and_a_wrong_one_spends_it() {
    let mut w = Window::open(0, "111111".into());
    assert_eq!(w.begin(1), Ok("111111".to_owned()));
    assert_eq!(
        w.begin(2),
        Err(Refusal::Busy),
        "no second try while one is going"
    );
    assert!(w.fail(3, "222222".into()));
    assert_eq!(w.code(4), Some("222222"), "a fresh code after a wrong try");
    assert_eq!(w.begin(5), Ok("222222".to_owned()));
}

#[test]
fn three_wrong_tries_close_the_window() {
    let mut w = Window::open(0, "000001".into());
    for i in 1..=WRONG_MAX {
        assert!(w.begin(u64::from(i)).is_ok());
        let open = w.fail(u64::from(i), format!("00000{}", i + 1));
        assert_eq!(open, i < WRONG_MAX);
    }
    assert!(w.closed(10));
    assert_eq!(w.code(10), None);
    assert_eq!(w.begin(10), Err(Refusal::Closed));
}

#[test]
fn a_pair_closes_the_window_and_keeps_no_code() {
    let mut w = Window::open(0, "424242".into());
    w.begin(1).unwrap();
    w.succeed();
    assert_eq!(w.begin(2), Err(Refusal::Closed));
    assert!(
        !format!("{w:?}").contains("424242"),
        "nothing of the code is kept"
    );
}

#[test]
fn codes_are_six_digits_and_typed_codes_are_cleaned() {
    for _ in 0..50 {
        let c = new_code().unwrap();
        assert!(c.len() == 6 && c.bytes().all(|b| b.is_ascii_digit()), "{c}");
    }
    assert_eq!(clean("418 207").as_deref(), Some("418207"));
    assert_eq!(clean(" 000001 ").as_deref(), Some("000001"));
    for bad in ["", "12345", "1234567", "12a456", "４１８２０７"] {
        assert_eq!(clean(bad), None, "{bad}");
    }
}

/// Both ends with the same code and fixed randomness: the messages and the key are the same every run.
#[test]
fn the_exchange_has_fixed_vectors_and_both_ends_get_one_key() {
    let (a, ma) = start(Role::This, "418207", Fixed(1));
    let (b, mb) = start(Role::Lent, "418207", Fixed(2));
    assert_eq!((ma.len(), mb.len()), (33, 33));
    let (ka, kb) = (a.finish(&mb).unwrap(), b.finish(&ma).unwrap());
    assert_eq!(ka, kb);
    assert_eq!(hex(&ma), VECTOR_A, "this computer's message");
    assert_eq!(hex(&mb), VECTOR_B, "the lent computer's message");
    assert_eq!(hex(&ka), VECTOR_KEY, "the shared key");
    let (fa, fb) = ([7u8; 32], [9u8; 32]);
    let k = tag_key(&ka, &fa, &fb);
    assert!(tag_ok(&k, Role::This, &tag(&k, Role::This)));
    assert!(
        !tag_ok(&k, Role::Lent, &tag(&k, Role::This)),
        "a tag is for one role"
    );
}

const VECTOR_A: &str = "416c3f665a2e6790f4d669940962e94fa9f898a8a7ac3cc11da9164b24de810f91";
const VECTOR_B: &str = "42b0bfb4e317ff1b3a73e1a5039a3475a735b0832d38a567a52ac7818e86ae3eec";
const VECTOR_KEY: &str = "0372e7d40ad370e9b7132a1e308a33b3aaabadc0d29d27dff3f363c945620909";

#[test]
fn a_wrong_code_gives_another_key_and_its_tag_fails() {
    let (a, ma) = start(Role::This, "418207", Fixed(1));
    let (b, mb) = start(Role::Lent, "418208", Fixed(2));
    let (ka, kb) = (a.finish(&mb).unwrap(), b.finish(&ma).unwrap());
    assert_ne!(ka, kb);
    let fp = ([1u8; 32], [2u8; 32]);
    let (ta, tb) = (tag_key(&ka, &fp.0, &fp.1), tag_key(&kb, &fp.0, &fp.1));
    assert!(!tag_ok(&tb, Role::This, &tag(&ta, Role::This)));
}

#[test]
fn the_tags_are_bound_to_both_certificates() {
    let (a, ma) = start(Role::This, "418207", Fixed(1));
    let (b, mb) = start(Role::Lent, "418207", Fixed(2));
    let (ka, kb) = (a.finish(&mb).unwrap(), b.finish(&ma).unwrap());
    let (this, lent, other) = ([1u8; 32], [2u8; 32], [3u8; 32]);
    let sent = tag(&tag_key(&ka, &this, &lent), Role::This);
    assert!(
        tag_ok(&tag_key(&kb, &this, &lent), Role::This, &sent),
        "the same certificates pass"
    );
    assert!(
        !tag_ok(&tag_key(&kb, &other, &lent), Role::This, &sent),
        "a swapped client certificate fails"
    );
    assert!(
        !tag_ok(&tag_key(&kb, &this, &other), Role::This, &sent),
        "a swapped server certificate fails"
    );
}

#[test]
fn a_message_that_is_not_one_gives_no_key() {
    let (a, _) = start(Role::This, "418207", Fixed(1));
    assert!(a.finish(&[0u8; 200]).is_none(), "too long");
    let (a, _) = start(Role::This, "418207", Fixed(1));
    assert!(a.finish(&[]).is_none());
    let (a, _) = start(Role::This, "418207", Fixed(1));
    assert!(a.finish(&[0xFF; 33]).is_none());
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
fn a_grant_is_one_ed25519_key_and_nothing_else() {
    let key = |s: &str| {
        Grant {
            public: s.to_owned(),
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
    let rng = StdMutex::new(Fixed(77));
    for n in 0..400usize {
        let mut b = vec![0u8; n % 200];
        rng.lock().unwrap().fill_bytes(&mut b);
        let _ = serde_json::from_slice::<Offer>(&b).map(|o| o.checked());
        let _ = serde_json::from_slice::<Grant>(&b).map(|g| g.checked());
        if n % 20 == 0 {
            let _ = start(Role::This, "000000", Fixed(1)).0.finish(&b);
        }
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
