//! A take over, over fakes: the bot is held before the person has the screen, input passes only for the watch that took
//! it and only while it lasts, and every way out gives the screen back and lets the bot go on.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream};

use super::control::Control;
use super::gate::ClientGate;
use super::source::{Io, Probe, Source, Target};
use super::{RENEW, ScreenEvent, Screens, Stays};

fn handshake() -> Vec<u8> {
    let mut v = b"RFB 003.008\n".to_vec();
    v.extend([1, 0]);
    v
}

fn key() -> Vec<u8> {
    vec![4, 1, 0, 0, 0, 0, 0, 97]
}

fn pointer() -> Vec<u8> {
    vec![5, 1, 0, 10, 0, 10]
}

fn request() -> Vec<u8> {
    vec![3, 1, 0, 0, 0, 0, 3, 32, 2, 88]
}

fn cut() -> Vec<u8> {
    [&[6u8, 0, 0, 0, 0, 0, 0, 3][..], b"abc"].concat()
}

fn resize() -> Vec<u8> {
    [&[251u8, 0, 3, 0, 2, 0, 1, 0][..], &[0; 16]].concat()
}

fn extended_key() -> Vec<u8> {
    vec![255, 0, 0, 1, 0, 0, 0, 97, 0, 0, 0, 30]
}

#[test]
fn only_keys_pointer_and_clipboard_are_added_for_a_person_in_control() {
    let mut g = ClientGate::new();
    g.feed_with(&handshake(), true);
    let all = [key(), request(), pointer(), cut(), resize(), extended_key()].concat();
    let got = g.feed_with(&all, true);
    assert_eq!(got.bytes, [key(), request(), pointer(), cut()].concat());
    assert_eq!(
        got.dropped, 2,
        "the resize and the extended key are still dropped"
    );
    let watching = g.feed_with(&[key(), pointer(), cut()].concat(), false);
    assert!(watching.bytes.is_empty() && watching.dropped == 3);
}

/// What the screen's relay is given, and what the engine and the plugin are asked, in order.
#[derive(Default)]
pub(super) struct Fake {
    pub(super) log: Mutex<Vec<String>>,
    pub(super) no_hold: AtomicBool,
    pub(super) no_lease: AtomicBool,
    pub(super) evicted: AtomicBool,
    pub(super) holds: AtomicUsize,
    pub(super) unlease_fails: AtomicBool,
    pub(super) hang: AtomicBool,
    pub(super) gate: Mutex<Option<Arc<tokio::sync::Notify>>>,
}

impl Fake {
    pub(super) fn said(&self) -> Vec<String> {
        self.log.lock().unwrap().clone()
    }

    fn note(&self, s: &str) {
        self.log.lock().unwrap().push(s.to_owned());
    }
}

#[async_trait]
impl Control for Fake {
    async fn hold(&self, bot: &str, held: bool) -> Result<(), String> {
        if held && self.no_hold.load(Ordering::SeqCst) {
            return Err("the plugin does not answer".to_owned());
        }
        if held {
            self.holds.fetch_add(1, Ordering::SeqCst);
        }
        self.note(&format!("hold {bot} {held}"));
        Ok(())
    }

    async fn lease(&self, bot: &str) -> Result<String, String> {
        let gate = self.gate.lock().unwrap().take();
        if let Some(g) = gate {
            g.notified().await;
        }
        if self.no_lease.load(Ordering::SeqCst) {
            return Err("the engine said no".to_owned());
        }
        self.note(&format!("lease {bot}"));
        Ok("viewer-1".to_owned())
    }

    async fn holds(&self, _bot: &str, _viewer: &str) -> Result<bool, String> {
        Ok(!self.evicted.load(Ordering::SeqCst))
    }

    async fn unlease(&self, bot: &str, viewer: &str, force: bool) -> Result<(), String> {
        if self.hang.load(Ordering::SeqCst) {
            std::future::pending::<()>().await;
        }
        if self.unlease_fails.load(Ordering::SeqCst) {
            return Err("gone".to_owned());
        }
        self.note(&format!("unlease {bot} {viewer} {force}"));
        Ok(())
    }
}

pub(super) struct Screen {
    pub(super) probes: Mutex<VecDeque<Probe>>,
    pub(super) stream: Mutex<Option<DuplexStream>>,
}

#[async_trait]
impl Source for Screen {
    async fn probe(&self, _home: &Path, _bot: &str) -> Probe {
        self.probes
            .lock()
            .unwrap()
            .front()
            .cloned()
            .unwrap_or(Probe::Off)
    }

    async fn open(&self, _t: &Target) -> Result<Box<dyn Io>, String> {
        let s = self.stream.lock().unwrap().take();
        s.map(|s| Box::new(s) as Box<dyn Io>)
            .ok_or_else(|| "gone".to_owned())
    }
}

fn target() -> Target {
    Target {
        program: "docker".into(),
        container: "ab".into(),
        socket: "/tmp/hermes-bot-desktop/iris/rfb.sock".into(),
    }
}

type Seen = Arc<Mutex<Vec<ScreenEvent>>>;

pub(super) struct Rig {
    pub(super) screens: Arc<Screens>,
    pub(super) token: String,
    pub(super) seen: Seen,
    pub(super) screen: DuplexStream,
    pub(super) control: Arc<Fake>,
    pub(super) stays: Arc<AtomicBool>,
}

pub(super) fn watch(screens: &Arc<Screens>, bot: &str, stays: Stays) -> (String, Seen) {
    let seen: Seen = Arc::default();
    let sink = Arc::clone(&seen);
    let token = screens
        .watch(
            std::path::PathBuf::from("/h"),
            bot,
            Arc::new(move |e| {
                sink.lock().unwrap().push(e);
                true
            }),
            stays,
        )
        .unwrap();
    (token, seen)
}

pub(super) async fn settle() {
    for _ in 0..30 {
        tokio::task::yield_now().await;
    }
}

pub(super) async fn rig() -> Rig {
    let (mine, theirs) = tokio::io::duplex(64 * 1024);
    let source = Arc::new(Screen {
        probes: Mutex::new(vec![Probe::Ready(target())].into()),
        stream: Mutex::new(Some(theirs)),
    });
    let screens = Arc::new(Screens::new(source));
    let up = Arc::new(AtomicBool::new(true));
    let flag = Arc::clone(&up);
    let (token, seen) = watch(
        &screens,
        "iris",
        Arc::new(move || flag.load(Ordering::SeqCst)),
    );
    let mut screen = mine;
    // the screen's start: version, one security type, result, ServerInit, then the first picture byte
    screen
        .write_all(
            &[
                &b"RFB 003.008\n"[..],
                &[1, 1, 0, 0, 0, 0],
                &[5, 0, 3, 0x84, 0],
                &[0; 15],
                &[0, 0, 0, 0, 0, 0, 0, 1],
            ]
            .concat(),
        )
        .await
        .unwrap();
    settle().await;
    screens.send(&token, handshake()).unwrap();
    settle().await;
    let mut got = vec![0u8; 14];
    screen.read_exact(&mut got).await.unwrap();
    Rig {
        screens,
        token,
        seen,
        screen,
        control: Arc::new(Fake::default()),
        stays: up,
    }
}

impl Rig {
    pub(super) async fn type_keys(&mut self) -> Vec<u8> {
        self.screens
            .send(&self.token, [key(), request(), pointer(), cut()].concat())
            .unwrap();
        settle().await;
        // what reached the screen: read what is there without waiting for more
        let mut out = vec![0u8; 4096];
        let n = tokio::time::timeout(
            std::time::Duration::from_millis(5),
            self.screen.read(&mut out),
        )
        .await
        .map_or(0, |r| r.unwrap_or(0));
        out.truncate(n);
        out
    }

    pub(super) fn control_events(&self) -> Vec<(bool, String)> {
        self.seen
            .lock()
            .unwrap()
            .iter()
            .filter_map(|e| match e {
                ScreenEvent::Control { in_control, why } => Some((*in_control, why.clone())),
                _ => None,
            })
            .collect()
    }

    pub(super) async fn take(&self) -> crate::error::Result<()> {
        self.screens
            .take(&self.token, Arc::clone(&self.control) as Arc<dyn Control>)
            .await
    }
}

#[tokio::test(start_paused = true)]
async fn the_bot_is_held_and_the_lease_taken_before_any_input_passes_and_it_is_given_back_in_order()
{
    let mut r = rig().await;
    assert_eq!(
        r.type_keys().await,
        request(),
        "watching: only the ask for a picture passes"
    );
    r.take().await.unwrap();
    assert_eq!(r.control.said(), ["hold iris true", "lease iris"]);
    assert!(r.screens.has_hands(&r.token));
    assert_eq!(r.control_events(), [(true, "taken".to_owned())]);
    assert_eq!(
        r.type_keys().await,
        [key(), request(), pointer(), cut()].concat()
    );
    assert!(r.screens.give_back(&r.token, "done").await);
    assert!(!r.screens.has_hands(&r.token));
    assert_eq!(
        r.control.said(),
        [
            "hold iris true",
            "lease iris",
            "unlease iris viewer-1 false",
            "hold iris false"
        ],
        "the lease is given back before the bot goes on"
    );
    assert_eq!(r.control_events().last(), Some(&(false, "done".to_owned())));
    assert_eq!(r.type_keys().await, request(), "input is dropped again");
    assert!(
        !r.screens.give_back(&r.token, "done").await,
        "a second hand back is nothing"
    );
}

#[tokio::test(start_paused = true)]
async fn a_bot_that_cannot_be_held_is_not_given_to_the_person() {
    let mut r = rig().await;
    r.control.no_hold.store(true, Ordering::SeqCst);
    assert!(r.take().await.is_err());
    assert_eq!(r.control.said(), Vec::<String>::new(), "no lease was taken");
    assert!(!r.screens.has_hands(&r.token));
    assert_eq!(r.type_keys().await, request());
    r.control.no_hold.store(false, Ordering::SeqCst);
    r.take().await.unwrap();
}

#[tokio::test(start_paused = true)]
async fn a_lease_the_engine_refuses_lets_the_bot_go_on() {
    let mut r = rig().await;
    r.control.no_lease.store(true, Ordering::SeqCst);
    assert!(r.take().await.is_err());
    assert_eq!(r.control.said(), ["hold iris true", "hold iris false"]);
    assert!(!r.screens.has_hands(&r.token));
    assert_eq!(r.type_keys().await, request());
}

#[tokio::test(start_paused = true)]
async fn one_person_a_bot_and_only_the_watch_that_took_it() {
    let r = rig().await;
    let (other, _) = watch(&r.screens, "iris", Arc::new(|| true));
    let (elsewhere, _) = watch(&r.screens, "kai", Arc::new(|| true));
    r.take().await.unwrap();
    assert!(r.screens.has_hands(&r.token));
    assert!(
        !r.screens.has_hands(&other),
        "another watch of the same bot gets nothing"
    );
    assert!(!r.screens.has_hands(&elsewhere), "nor does another bot's");
    let second = r
        .screens
        .take(&other, Arc::clone(&r.control) as Arc<dyn Control>)
        .await;
    assert!(second.is_err(), "a bot has one person at a time");
    assert!(
        r.screens
            .take("nope", Arc::clone(&r.control) as Arc<dyn Control>)
            .await
            .is_err()
    );
    assert!(
        !r.screens.give_back(&other, "done").await,
        "and only that watch gives it back"
    );
    assert!(r.screens.has_hands(&r.token));
}

#[tokio::test(start_paused = true)]
async fn closing_or_reloading_the_window_gives_everything_back() {
    for stop_all in [false, true] {
        let r = rig().await;
        r.take().await.unwrap();
        if stop_all {
            r.screens.stop_all();
        } else {
            r.screens.stop(&r.token);
        }
        assert!(!r.screens.has_hands(&r.token), "input stops at once");
        settle().await;
        assert_eq!(
            r.control.said()[2..],
            ["unlease iris viewer-1 false", "hold iris false"]
        );
        assert_eq!(r.control_events().last(), Some(&(false, "left".to_owned())));
        assert!(r.screens.send(&r.token, key()).is_err());
    }
}

#[tokio::test(start_paused = true)]
async fn a_bot_that_leaves_its_container_gives_it_back() {
    let r = rig().await;
    r.take().await.unwrap();
    r.stays.store(false, Ordering::SeqCst);
    tokio::time::sleep(super::STAYS_EVERY * 2).await;
    settle().await;
    assert_eq!(
        r.control.said()[2..],
        ["unlease iris viewer-1 false", "hold iris false"]
    );
    assert_eq!(r.control_events().last(), Some(&(false, "left".to_owned())));
}

#[tokio::test(start_paused = true)]
async fn the_hold_is_renewed_while_the_person_has_the_screen() {
    let r = rig().await;
    r.take().await.unwrap();
    assert_eq!(r.control.holds.load(Ordering::SeqCst), 1);
    tokio::time::sleep(RENEW * 3 + std::time::Duration::from_secs(1)).await;
    settle().await;
    assert_eq!(r.control.holds.load(Ordering::SeqCst), 4);
    assert!(r.screens.has_hands(&r.token));
}

#[tokio::test(start_paused = true)]
async fn when_the_hold_cannot_be_renewed_the_person_is_given_back_before_the_bot_goes_on() {
    let r = rig().await;
    r.take().await.unwrap();
    r.control.no_hold.store(true, Ordering::SeqCst);
    tokio::time::sleep(RENEW * 2 + std::time::Duration::from_secs(1)).await;
    settle().await;
    assert!(!r.screens.has_hands(&r.token));
    assert_eq!(r.control_events().last(), Some(&(false, "lost".to_owned())));
}

#[tokio::test(start_paused = true)]
async fn a_lease_another_viewer_took_ends_the_take_over_at_once() {
    let r = rig().await;
    r.take().await.unwrap();
    r.control.evicted.store(true, Ordering::SeqCst);
    tokio::time::sleep(RENEW + std::time::Duration::from_secs(1)).await; // the first check, not a second
    settle().await;
    assert!(!r.screens.has_hands(&r.token));
    assert_eq!(r.control_events().last(), Some(&(false, "lost".to_owned())));
}

#[tokio::test(start_paused = true)]
async fn a_lease_that_could_not_be_given_back_is_remembered_and_given_back_at_the_next_watch() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("screen-control.json");
    let r = rig().await;
    r.screens.set_marks(file.clone());
    r.take().await.unwrap();
    assert!(std::fs::read_to_string(&file).unwrap().contains("viewer-1"));
    assert_eq!(
        r.screens.left_over("iris"),
        None,
        "this run's own take over is not left over"
    );
    r.control.unlease_fails.store(true, Ordering::SeqCst);
    r.screens.give_back(&r.token, "done").await;
    assert!(!r.screens.has_hands(&r.token));
    assert_eq!(
        r.control.said().last().map(String::as_str),
        Some("hold iris false")
    );
    // another run of the app finds it
    let next = Arc::new(Screens::new(Arc::new(Screen {
        probes: Mutex::new(vec![Probe::Off].into()),
        stream: Mutex::new(None),
    })));
    next.set_marks(file.clone());
    assert_eq!(next.left_over("iris").as_deref(), Some("viewer-1"));
    assert_eq!(next.left_over("kai"), None);
    next.forget("iris");
    assert_eq!(next.left_over("iris"), None);
}

#[tokio::test(start_paused = true)]
async fn a_lease_given_back_is_not_remembered() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("screen-control.json");
    let r = rig().await;
    r.screens.set_marks(file.clone());
    r.take().await.unwrap();
    r.screens.give_back(&r.token, "done").await;
    assert_eq!(std::fs::read_to_string(&file).unwrap().trim(), "{}");
}

#[test]
fn the_lease_is_the_persons_only_when_a_human_holds_it_under_the_viewer_taken() {
    use super::control::{hash, is_mine};
    use serde_json::json;
    // the engine's own formula (`lease.public_view`): sha256 of the viewer id, the first twelve hex digits
    assert_eq!(hash("a"), "ca978112ca1b");
    let held = json!({"holder": "human", "viewer_hash": hash("v1")});
    assert!(is_mine(&held, "v1"));
    assert!(!is_mine(&held, "v2"), "another viewer's");
    assert!(!is_mine(
        &json!({"holder": "agent", "viewer_hash": hash("v1")}),
        "v1"
    ));
    assert!(!is_mine(&json!({"holder": "human"}), "v1"));
    assert!(!is_mine(&serde_json::Value::Null, "v1"));
}
