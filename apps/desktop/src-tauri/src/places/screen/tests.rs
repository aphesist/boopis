//! The gate, the marks, the record and the watches, over fakes (no container program is run).

use std::collections::VecDeque;
use std::path::Path;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream};

use super::gate::{ClientGate, ServerMark};
use super::source::{Io, Probe, Source, Target, label, marker, pick, read_record};
use super::{ScreenEvent, Screens, Shows, Stays, base64};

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

fn encodings() -> Vec<u8> {
    vec![2, 0, 0, 2, 0, 0, 0, 0, 255, 255, 255, 33]
}

#[test]
fn the_handshake_goes_through_and_is_always_shared() {
    let mut g = ClientGate::new();
    let got = g.feed(&handshake());
    assert_eq!(got.bytes, [&handshake()[..13], &[1]].concat());
    assert!(!got.broken && got.dropped == 0);
}

#[test]
fn input_is_dropped_and_the_rest_passes() {
    let mut g = ClientGate::new();
    g.feed(&handshake());
    let cut = [&[6u8, 0, 0, 0, 0, 0, 0, 3][..], b"abc"].concat();
    let resize = [&[251u8, 0, 3, 0, 2, 0, 1, 0][..], &[0; 16]].concat();
    let ext = vec![255, 0, 0, 1, 0, 0, 0, 97, 0, 0, 0, 30];
    let fence = [&[248u8, 0, 0, 0, 0, 0, 0, 1, 2][..], &[7, 8]].concat();
    let all = [
        key(),
        request(),
        pointer(),
        cut,
        encodings(),
        resize,
        ext,
        fence.clone(),
    ]
    .concat();
    let got = g.feed(&all);
    assert_eq!(got.dropped, 5);
    assert_eq!(got.bytes, [request(), encodings(), fence].concat());
}

#[test]
fn a_message_split_across_chunks_is_read_whole() {
    let mut g = ClientGate::new();
    g.feed(&handshake());
    let both = [key(), request()].concat();
    let mut out = Vec::new();
    for b in &both {
        out.extend(g.feed(&[*b]).bytes);
    }
    assert_eq!(out, request());
}

#[test]
fn a_message_it_does_not_know_breaks_the_stream() {
    let mut g = ClientGate::new();
    g.feed(&handshake());
    let got = g.feed(&[99, 1, 2, 3]);
    assert!(got.broken && got.bytes.is_empty());
    assert!(g.feed(&request()).bytes.is_empty());
}

#[test]
fn a_cut_text_that_declares_too_much_breaks_the_stream() {
    let mut g = ClientGate::new();
    g.feed(&handshake());
    let got = g.feed(&[6, 0, 0, 0, 0, 0x10, 0, 0]);
    assert!(got.broken);
}

fn server_start(name: &str) -> Vec<u8> {
    let mut v = b"RFB 003.008\n".to_vec();
    v.extend([1, 1, 0, 0, 0, 0]);
    v.extend([5, 0, 3, 0x84, 0]);
    v.extend([0; 15]);
    v.extend(u32::try_from(name.len()).unwrap().to_be_bytes());
    v.extend(name.as_bytes());
    v
}

#[test]
fn the_picture_is_live_at_the_first_byte_after_server_init() {
    let mut m = ServerMark::new();
    let start = server_start("iris");
    assert!(!m.feed(&start[..10]));
    assert!(!m.feed(&start[10..]));
    assert!(m.feed(&[0, 0, 0, 1]));
    assert!(!m.feed(&[0, 0, 0, 1]));
}

#[test]
fn base64_has_the_standard_vectors() {
    for (raw, want) in [
        (&b""[..], ""),
        (b"f", "Zg=="),
        (b"fo", "Zm8="),
        (b"foo", "Zm9v"),
        (b"foob", "Zm9vYg=="),
        (b"fooba", "Zm9vYmE="),
        (b"foobar", "Zm9vYmFy"),
    ] {
        assert_eq!(base64(raw), want);
    }
}

#[test]
fn the_engines_record_is_read_only_when_it_is_the_engines_layout() {
    let ok = r#"{"display":":20","dir":"/tmp/hermes-bot-desktop/iris","profile":"iris","backend":"DockerEnvironment","container":"ab12cd","docker":"/evil/docker"}"#;
    assert_eq!(
        marker(ok).map(|r| (r.container, r.socket, r.profile)),
        Some((
            "ab12cd".into(),
            "/tmp/hermes-bot-desktop/iris/rfb.sock".into(),
            "iris".into()
        ))
    );
    for bad in [
        r#"{"container":"ab12cd","profile":"x","dir":"/tmp/hermes-bot-desktop/../etc"}"#,
        r#"{"container":"ab12cd","dir":"/etc/hermes-bot-desktop/iris"}"#,
        r#"{"container":"ab12; rm","dir":"/tmp/hermes-bot-desktop/iris"}"#,
        r#"{"container":"ab12cd","dir":"/tmp/hermes-bot-desktop/a b"}"#,
        r#"{"dir":"/tmp/hermes-bot-desktop/iris"}"#,
        "not json",
    ] {
        assert_eq!(marker(bad), None, "{bad}");
    }
}

#[test]
fn a_running_container_wins_and_a_label_is_the_engines() {
    assert_eq!(pick("aa exited\nbb running\n"), Some(("bb".into(), true)));
    assert_eq!(pick("aa exited\n"), Some(("aa".into(), false)));
    assert_eq!(pick(""), None);
    assert_eq!(label("iris-2"), "iris-2");
    assert_eq!(label("a/b c"), "a_b_c");
    assert_eq!(label(""), "unknown");
}

struct Fake {
    probes: Mutex<VecDeque<Probe>>,
    stream: Mutex<Option<DuplexStream>>,
}

impl Fake {
    fn new(probes: Vec<Probe>, stream: Option<DuplexStream>) -> Arc<Self> {
        Arc::new(Self {
            probes: Mutex::new(probes.into()),
            stream: Mutex::new(stream),
        })
    }
}

#[async_trait]
impl Source for Fake {
    async fn probe(&self, _home: &Path, _bot: &str) -> Probe {
        let mut p = self.probes.lock().unwrap();
        if p.len() > 1 {
            p.pop_front()
        } else {
            p.front().cloned()
        }
        .unwrap_or(Probe::Off)
    }

    async fn open(&self, _t: &Target) -> Result<Box<dyn Io>, String> {
        let s = self.stream.lock().unwrap().take();
        s.map(|s| Box::new(s) as Box<dyn Io>)
            .ok_or_else(|| "gone".to_owned())
    }
}

fn unbase64(s: &str) -> Vec<u8> {
    const A: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let v: Vec<u32> = s
        .bytes()
        .filter_map(|b| A.find(char::from(b)).map(|i| u32::try_from(i).unwrap()))
        .collect();
    v.chunks(4)
        .flat_map(|c| {
            let n = c
                .iter()
                .enumerate()
                .fold(0, |n, (i, x)| n | x << (18 - 6 * i));
            (0..c.len() - 1).map(move |i| u8::try_from(n >> (16 - 8 * i) & 255).unwrap())
        })
        .collect()
}

fn target() -> Target {
    Target {
        program: "docker".into(),
        container: "ab".into(),
        socket: "/tmp/hermes-bot-desktop/iris/rfb.sock".into(),
    }
}

fn stays() -> Stays {
    Arc::new(|| true)
}

type Seen = Arc<Mutex<Vec<ScreenEvent>>>;

fn watch(screens: &Arc<Screens>) -> (String, Seen) {
    let seen: Seen = Arc::default();
    let sink = Arc::clone(&seen);
    let token = screens
        .watch(
            std::path::PathBuf::from("/h"),
            "iris",
            Arc::new(move |e| {
                sink.lock().unwrap().push(e);
                true
            }),
            stays(),
        )
        .unwrap();
    (token, seen)
}

async fn settle() {
    for _ in 0..20 {
        tokio::task::yield_now().await;
    }
}

fn states(seen: &Seen) -> Vec<Shows> {
    seen.lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            ScreenEvent::State { shows } => Some(*shows),
            _ => None,
        })
        .collect()
}

#[tokio::test(start_paused = true)]
async fn a_container_that_is_stopped_or_absent_says_so() {
    let fake = Fake::new(vec![Probe::Off, Probe::Asleep, Probe::Idle], None);
    let screens = Arc::new(Screens::new(fake));
    let (token, seen) = watch(&screens);
    settle().await;
    tokio::time::sleep(super::POLL * 3).await;
    settle().await;
    assert_eq!(states(&seen), [Shows::Off, Shows::Asleep, Shows::Idle]);
    screens.stop(&token);
}

#[tokio::test(start_paused = true)]
async fn the_screen_is_proxied_and_the_viewers_input_never_reaches_it() {
    let (mine, theirs) = tokio::io::duplex(64 * 1024);
    let fake = Fake::new(vec![Probe::Ready(target())], Some(theirs));
    let screens = Arc::new(Screens::new(fake));
    let (token, seen) = watch(&screens);
    let mut screen = mine;
    screen.write_all(&server_start("iris")).await.unwrap();
    screen.write_all(&[0, 0, 0, 1]).await.unwrap();
    settle().await;
    screens.send(&token, handshake()).unwrap();
    screens
        .send(&token, [key(), request(), pointer()].concat())
        .unwrap();
    settle().await;
    let want = [&handshake()[..13], &[1][..], &request()[..]].concat();
    let mut got = vec![0u8; want.len()];
    screen.read_exact(&mut got).await.unwrap();
    assert_eq!(got, want);
    let events = seen.lock().unwrap().clone();
    assert_eq!(
        events.first(),
        Some(&ScreenEvent::State {
            shows: Shows::Connecting
        })
    );
    assert!(events.contains(&ScreenEvent::Open));
    let data: Vec<String> = events
        .iter()
        .filter_map(|e| match e {
            ScreenEvent::Data { bytes } => Some(bytes.clone()),
            _ => None,
        })
        .collect();
    let heard: Vec<u8> = data.iter().flat_map(|d| unbase64(d)).collect();
    assert_eq!(heard, [server_start("iris"), vec![0, 0, 0, 1]].concat());
    assert_eq!(
        events.last(),
        Some(&ScreenEvent::State { shows: Shows::Live })
    );
    screens.stop(&token);
    settle().await;
    let mut rest = Vec::new();
    screen.read_to_end(&mut rest).await.unwrap();
    assert!(rest.is_empty(), "nothing else was sent: {rest:?}");
}

#[tokio::test(start_paused = true)]
async fn a_token_is_needed_and_a_stopped_watch_has_none() {
    let screens = Arc::new(Screens::new(Fake::new(vec![Probe::Off], None)));
    assert!(screens.send("nope", handshake()).is_err());
    let (token, _) = watch(&screens);
    assert_eq!(token.len(), 32);
    assert_ne!(token, watch(&screens).0);
    screens.stop(&token);
    assert!(screens.send(&token, handshake()).is_err());
}

#[tokio::test(start_paused = true)]
async fn only_so_many_watches_are_open_at_once() {
    let screens = Arc::new(Screens::new(Fake::new(vec![Probe::Off], None)));
    for _ in 0..super::MAX_WATCHES {
        watch(&screens);
    }
    let refused = screens.watch(
        std::path::PathBuf::from("/h"),
        "iris",
        Arc::new(|_| true),
        stays(),
    );
    assert!(refused.is_err());
}

#[tokio::test(start_paused = true)]
async fn a_lost_screen_goes_back_to_connecting_and_a_closed_window_ends_the_watch() {
    let (mine, theirs) = tokio::io::duplex(1024);
    let fake = Fake::new(vec![Probe::Ready(target())], Some(theirs));
    let screens = Arc::new(Screens::new(fake));
    let (token, seen) = watch(&screens);
    settle().await;
    drop(mine);
    settle().await;
    assert_eq!(states(&seen), [Shows::Connecting, Shows::Connecting]);
    screens.stop(&token);
    let gone: Arc<Screens> = Arc::new(Screens::new(Fake::new(vec![Probe::Off], None)));
    let t = gone
        .watch(
            std::path::PathBuf::from("/h"),
            "iris",
            Arc::new(|_| false),
            stays(),
        )
        .unwrap();
    settle().await;
    assert!(gone.send(&t, handshake()).is_err());
}

#[test]
fn the_extended_clipboard_replies_are_dropped_not_fatal() {
    let mut g = ClientGate::new();
    g.feed(&handshake());
    // noVNC's capabilities reply: ClientCutText with the length -8, then its 8 bytes (rfb.js `extendedClipboardCaps`)
    let caps = [
        &[6u8, 0, 0, 0, 0xff, 0xff, 0xff, 0xf8][..],
        &[0x01, 0x00, 0x00, 0x01, 0, 0, 0, 0x20],
    ]
    .concat();
    let got = g.feed(&[caps, request()].concat());
    assert!(!got.broken);
    assert_eq!(got.dropped, 1);
    assert_eq!(got.bytes, request());
    let huge = g.feed(&[6, 0, 0, 0, 0x80, 0, 0, 0]);
    assert!(huge.broken);
}

#[test]
fn only_the_version_it_reads_gets_through() {
    for old in [&b"RFB 003.003\n"[..], b"RFB 003.007\n", b"hello world!"] {
        let mut g = ClientGate::new();
        let got = g.feed(old);
        assert!(got.broken && got.bytes.is_empty(), "{old:?}");
    }
    let mut g = ClientGate::new();
    assert!(!g.feed(b"RFB 003.0").broken);
    assert!(!g.feed(b"08\n").broken);
}

#[test]
fn the_record_is_a_small_plain_file_or_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let ok = dir.path().join("ok.json");
    std::fs::write(&ok, "{}").unwrap();
    assert_eq!(read_record(&ok).as_deref(), Some("{}"));
    let big = dir.path().join("big.json");
    std::fs::write(&big, vec![b' '; 10_000]).unwrap();
    assert_eq!(read_record(&big), None);
    assert_eq!(read_record(&dir.path().join("none.json")), None);
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        let link = dir.path().join("link.json");
        std::os::unix::fs::symlink(&ok, &link).unwrap();
        assert_eq!(read_record(&link), None);
        std::os::unix::fs::symlink("/dev/zero", dir.path().join("zero.json")).unwrap();
        assert_eq!(read_record(&dir.path().join("zero.json")), None);
        let fifo = dir.path().join("fifo.json");
        let made = std::process::Command::new("mkfifo").arg(&fifo).status();
        assert!(made.is_ok_and(|s| s.success()), "mkfifo");
        assert_eq!(read_record(&fifo), None);
    }
}

#[tokio::test(start_paused = true)]
async fn stop_all_ends_every_watch() {
    let screens = Arc::new(Screens::new(Fake::new(vec![Probe::Off], None)));
    let (a, _) = watch(&screens);
    let (b, _) = watch(&screens);
    screens.stop_all();
    assert!(screens.send(&a, handshake()).is_err());
    assert!(screens.send(&b, handshake()).is_err());
}

#[tokio::test(start_paused = true)]
async fn a_watch_ends_when_the_bot_leaves_the_container() {
    let screens = Arc::new(Screens::new(Fake::new(vec![Probe::Idle], None)));
    let seen: Seen = Arc::default();
    let sink = Arc::clone(&seen);
    let here = Arc::new(std::sync::atomic::AtomicBool::new(true));
    let flag = Arc::clone(&here);
    let token = screens
        .watch(
            std::path::PathBuf::from("/h"),
            "iris",
            Arc::new(move |e| {
                sink.lock().unwrap().push(e);
                true
            }),
            Arc::new(move || flag.load(std::sync::atomic::Ordering::SeqCst)),
        )
        .unwrap();
    settle().await;
    here.store(false, std::sync::atomic::Ordering::SeqCst);
    tokio::time::sleep(super::POLL * 2).await;
    settle().await;
    assert_eq!(states(&seen), [Shows::Idle, Shows::Off]);
    assert!(screens.send(&token, handshake()).is_err());
}

struct Dropping {
    opens: Mutex<u32>,
}

#[async_trait]
impl Source for Dropping {
    async fn probe(&self, _home: &Path, _bot: &str) -> Probe {
        Probe::Ready(target())
    }

    async fn open(&self, _t: &Target) -> Result<Box<dyn Io>, String> {
        *self.opens.lock().unwrap() += 1;
        let (mine, theirs) = tokio::io::duplex(64);
        drop(mine);
        Ok(Box::new(theirs))
    }
}

#[tokio::test(start_paused = true)]
async fn a_screen_that_keeps_dropping_is_tried_less_and_less_often() {
    let source = Arc::new(Dropping {
        opens: Mutex::new(0),
    });
    let screens = Arc::new(Screens::new(Arc::clone(&source) as Arc<dyn Source>));
    let (token, _) = watch(&screens);
    let opens = |s: &Dropping| *s.opens.lock().unwrap();
    settle().await;
    assert_eq!(opens(&source), 1);
    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
    settle().await;
    assert_eq!(opens(&source), 1, "the first wait is longer than the poll");
    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    settle().await;
    assert_eq!(opens(&source), 2);
    tokio::time::sleep(std::time::Duration::from_mins(5)).await;
    settle().await;
    let n = opens(&source);
    assert!(n <= 2 + 300 / 30 + 1, "{n} opens in five minutes");
    screens.stop(&token);
}
