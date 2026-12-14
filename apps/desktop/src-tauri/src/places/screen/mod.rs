//! The bot's live screen, watch only (spec `docs/specs/bots-computer.md` 2b): the host reaches the display the engine runs in
//! the bot's container and gives the window its bytes on its own channel, with a token per watch; no input gets through.

pub mod control;
#[cfg(test)]
mod control_tests;
pub mod gate;
pub mod source;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use specta::Type;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use self::control::Control;
use self::gate::{ClientGate, ServerMark};
use self::source::{Io, Probe, Source};
use crate::error::{Error, Result};

/// What the screen shows (the kit's Screen part's `shows`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Shows {
    /// The picture is coming in.
    Live,
    /// The display is being reached, or the container is starting.
    Connecting,
    /// The container runs and no display has been started in it.
    Idle,
    /// The container is there and not running.
    Asleep,
    /// There is no container to show.
    Off,
}

/// One thing a watch tells the window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ScreenEvent {
    /// What the screen shows now.
    State {
        /// The state.
        shows: Shows,
    },
    /// A new connection to the display: the viewer starts its handshake over.
    Open,
    /// Bytes from the display, in base64.
    Data {
        /// The bytes.
        bytes: String,
    },
    /// The person has the screen (the bot is held and the engine's lease is theirs), or gave it back.
    Control {
        /// Whether this watch's keys, pointer and clipboard reach the screen now.
        in_control: bool,
        /// Why it changed: `taken`, `done` (the person handed it back), `left` (the watch ended: the window closed or
        /// reloaded, the app quit, or the bot left its container) or `lost` (the gateway or the plugin stopped answering).
        why: String,
    },
}

/// Where a watch's events go; false once nobody listens any more.
pub type Sink = Arc<dyn Fn(ScreenEvent) -> bool + Send + Sync>;

/// The most watches at once, over all bots.
pub const MAX_WATCHES: usize = 8;
/// How often a watch looks again while the display is not up.
pub const POLL: Duration = Duration::from_secs(2);
/// The longest it waits after a connection keeps being pause.
pub const BACKOFF_MAX: Duration = Duration::from_secs(30);
/// How often a live watch asks whether the bot still works in a container.
const STAYS_EVERY: Duration = Duration::from_secs(5);

/// Whether the bot still works in a container.
pub type Stays = Arc<dyn Fn() -> bool + Send + Sync>;
/// Messages from the viewer waiting for the screen.
const QUEUE: usize = 64;

struct Watching {
    cancel: CancellationToken,
    input: mpsc::Sender<Vec<u8>>,
    bot: String,
    /// Whether this watch's input reaches the screen: set only while this watch's take over holds the bot and the lease.
    hands: Arc<AtomicBool>,
    sink: Sink,
}

/// How often a take over renews the plugin's hold; the hold ends by itself `control::HOLD_TTL` seconds after the last.
const RENEW: Duration = Duration::from_secs(10);
/// How many renewals in a row may fail before the person is given back (the bot is about to go on).
const RENEW_FAILS: u32 = 2;

/// A take over: one a bot, by one watch.
struct Taken {
    token: String,
    viewer: Option<String>,
    releasing: bool,
    heartbeat: CancellationToken,
    control: Arc<dyn Control>,
    sink: Sink,
}

/// The open watches, each by its token, and the take overs.
pub struct Screens {
    source: Arc<dyn Source>,
    watches: Mutex<HashMap<String, Watching>>,
    taken: Mutex<HashMap<String, Taken>>,
    marks: Mutex<Option<PathBuf>>,
}

impl Screens {
    /// Over where the screens are.
    #[must_use]
    pub fn new(source: Arc<dyn Source>) -> Self {
        Self {
            source,
            watches: Mutex::default(),
            taken: Mutex::default(),
            marks: Mutex::default(),
        }
    }

    /// Keep the lease of every take over in `file` while it lasts, so a lease left by a crash is found and given back.
    pub fn set_marks(&self, file: PathBuf) {
        *self.marks.lock().unwrap_or_else(PoisonError::into_inner) = Some(file);
    }

    fn held(&self) -> std::sync::MutexGuard<'_, HashMap<String, Taken>> {
        self.taken.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn table(&self) -> std::sync::MutexGuard<'_, HashMap<String, Watching>> {
        self.watches.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Watch the screen of the bot `bot` (its engine home is `home`); the token is for `send` and `stop`.
    pub(crate) fn watch(
        self: &Arc<Self>,
        home: PathBuf,
        bot: &str,
        sink: Sink,
        stays: Stays,
    ) -> Result<String> {
        let token = token()?;
        let (tx, rx) = mpsc::channel(QUEUE);
        let cancel = CancellationToken::new();
        let hands = Arc::new(AtomicBool::new(false));
        {
            let mut table = self.table();
            if table.len() >= MAX_WATCHES {
                return Err(Error::InvalidInput(
                    "too many screens are open; close one first".to_owned(),
                ));
            }
            table.insert(
                token.clone(),
                Watching {
                    cancel: cancel.clone(),
                    input: tx,
                    bot: bot.to_owned(),
                    hands: Arc::clone(&hands),
                    sink: Arc::clone(&sink),
                },
            );
        }
        let me = Arc::clone(self);
        let (bot, id) = (bot.to_owned(), token.clone());
        tokio::spawn(async move {
            run(
                &*me.source,
                (&home, &bot),
                (&sink, &stays),
                (&cancel, &hands),
                rx,
            )
            .await;
            if let Some(w) = me.table().remove(&id) {
                w.hands.store(false, Ordering::SeqCst);
            }
            // the watch is over (a window closed or reloaded, the bot left its container): so is a take over that rode on it
            me.give_back(&id, "left").await;
        });
        Ok(token)
    }

    /// What the viewer sent, for the screen; only what the gate lets by gets there. Refused for a token no watch has.
    pub(crate) fn send(&self, token: &str, bytes: Vec<u8>) -> Result<()> {
        let input = self.table().get(token).map(|w| w.input.clone());
        let input = input.ok_or_else(|| Error::InvalidInput("no such screen watch".to_owned()))?;
        input
            .try_send(bytes)
            .map_err(|_| Error::InvalidInput("the screen cannot keep up".to_owned()))
    }

    /// The person takes the screen of the watch `token`: the bot is held, the engine's lease taken, and only then does input
    /// pass. A step that fails undoes the ones before it (`Unavailable`); a bot has one person at a time (`InvalidInput`).
    pub(crate) async fn take(
        self: &Arc<Self>,
        token: &str,
        control: Arc<dyn Control>,
    ) -> Result<()> {
        let (bot, sink) = self
            .table()
            .get(token)
            .map(|w| (w.bot.clone(), Arc::clone(&w.sink)))
            .ok_or_else(|| Error::InvalidInput("no such screen watch".to_owned()))?;
        {
            let mut held = self.held();
            if held.contains_key(&bot) {
                return Err(Error::InvalidInput(format!(
                    "someone already has {bot}'s screen"
                )));
            }
            held.insert(
                bot.clone(),
                Taken {
                    token: token.to_owned(),
                    viewer: None,
                    releasing: false,
                    heartbeat: CancellationToken::new(),
                    control: Arc::clone(&control),
                    sink: Arc::clone(&sink),
                },
            );
        }
        let undo = |me: &Self| {
            me.held().remove(&bot);
        };
        if let Err(e) = control.hold(&bot, true).await {
            undo(self);
            return Err(Error::Unavailable(format!(
                "{bot} could not be paused, so the screen was not given to you ({e})"
            )));
        }
        let viewer = match control.lease(&bot).await {
            Ok(v) => v,
            Err(e) => {
                let _ = control.hold(&bot, false).await;
                undo(self);
                return Err(Error::Unavailable(format!(
                    "the screen's control could not be taken ({e})"
                )));
            }
        };
        let heartbeat = self.arm(token, &bot, &viewer);
        let Some(heartbeat) = heartbeat else {
            let _ = control.unlease(&bot, &viewer, false).await;
            let _ = control.hold(&bot, false).await;
            return Err(Error::Unavailable(
                "the screen was closed while you were taking it".to_owned(),
            ));
        };
        self.mark(&bot, Some(&viewer));
        let me = Arc::clone(self);
        let (id, name) = (token.to_owned(), bot.clone());
        tokio::spawn(async move {
            let mut fails = 0;
            loop {
                tokio::select! {
                    () = heartbeat.cancelled() => return,
                    () = tokio::time::sleep(RENEW) => {}
                }
                // still the person's: the hold renewed, and the engine's lease still theirs
                let kept = match control.hold(&name, true).await {
                    Ok(()) => control.holds(&name, &viewer).await.and_then(|mine| {
                        if mine {
                            Ok(())
                        } else {
                            Err("another viewer has the screen's control".to_owned())
                        }
                    }),
                    Err(e) => Err(e),
                };
                match kept {
                    Ok(()) => fails = 0,
                    Err(e) => {
                        fails += 1;
                        tracing::warn!(error = %e, "the hold on the bot was not renewed");
                        if fails >= RENEW_FAILS {
                            me.give_back(&id, "lost").await;
                            return;
                        }
                    }
                }
            }
        });
        sink(ScreenEvent::Control {
            in_control: true,
            why: "taken".to_owned(),
        });
        Ok(())
    }

    /// The lease is taken: record it, and let this watch's input through. None when the watch or the take over is gone.
    fn arm(&self, token: &str, bot: &str, viewer: &str) -> Option<CancellationToken> {
        let mut held = self.held();
        let hands = self.table().get(token).map(|w| Arc::clone(&w.hands));
        match (held.get_mut(bot), hands) {
            (Some(t), Some(hands)) if t.token == token && !t.releasing => {
                t.viewer = Some(viewer.to_owned());
                hands.store(true, Ordering::SeqCst);
                Some(t.heartbeat.clone())
            }
            _ => {
                held.remove(bot);
                None
            }
        }
    }

    /// The person hands the screen back, or it is taken from them (`why`): input stops at once, the lease is given back,
    /// and then the bot goes on. False when `token` has no take over (or it is already ending).
    pub(crate) async fn give_back(self: &Arc<Self>, token: &str, why: &str) -> bool {
        let (bot, viewer, control, sink) = {
            let mut held = self.held();
            let Some((bot, t)) = held
                .iter_mut()
                .find(|(_, t)| t.token == token && !t.releasing)
            else {
                return false;
            };
            t.releasing = true;
            t.heartbeat.cancel();
            (
                bot.clone(),
                t.viewer.clone(),
                Arc::clone(&t.control),
                Arc::clone(&t.sink),
            )
        };
        if let Some(w) = self.table().get(token) {
            w.hands.store(false, Ordering::SeqCst);
        }
        if let Some(v) = &viewer {
            match control.unlease(&bot, v, false).await {
                Ok(()) => self.mark(&bot, None),
                Err(e) => {
                    tracing::warn!(error = %e, "the screen's lease was not given back; it is tried again at the next watch");
                }
            }
        }
        // the bot goes on last: it never drives a screen the person still holds
        if let Err(e) = control.hold(&bot, false).await {
            tracing::warn!(error = %e, "the hold on the bot was not lifted; it ends by itself");
        }
        self.held().remove(&bot);
        sink(ScreenEvent::Control {
            in_control: false,
            why: why.to_owned(),
        });
        true
    }

    /// Whether the watch `token` has the screen now.
    #[must_use]
    pub fn has_hands(&self, token: &str) -> bool {
        self.table()
            .get(token)
            .is_some_and(|w| w.hands.load(Ordering::SeqCst))
    }

    /// A lease an earlier run of the app took and never gave back (it crashed, or the gateway was gone), when no take over
    /// of this run has the bot: its viewer id, to be released (`Control::unlease` with `force`) and then forgotten.
    #[must_use]
    pub fn left_over(&self, bot: &str) -> Option<String> {
        if self.held().contains_key(bot) {
            return None;
        }
        self.read_marks().remove(bot)
    }

    /// A left-over lease was given back (or the engine no longer has it).
    pub fn forget(&self, bot: &str) {
        self.mark(bot, None);
    }

    fn read_marks(&self) -> HashMap<String, String> {
        let file = self
            .marks
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        file.and_then(|f| std::fs::read_to_string(f).ok())
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    fn mark(&self, bot: &str, viewer: Option<&str>) {
        let file = self
            .marks
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        let Some(file) = file else { return };
        let mut all = self.read_marks();
        match viewer {
            Some(v) => all.insert(bot.to_owned(), v.to_owned()),
            None => all.remove(bot),
        };
        let Ok(text) = serde_json::to_vec(&all) else {
            return;
        };
        if let Err(e) = boopis_hostops::write_private(&file, &text) {
            tracing::warn!(error = %e.message, "the screen's lease record was not written");
        }
    }

    /// End every watch: the page that opened them is gone.
    pub fn stop_all(&self) {
        for (_, w) in self.table().drain() {
            w.hands.store(false, Ordering::SeqCst);
            w.cancel.cancel();
        }
    }

    /// End a watch. A token no watch has is nothing to end.
    pub fn stop(&self, token: &str) {
        if let Some(w) = self.table().remove(token) {
            w.hands.store(false, Ordering::SeqCst);
            w.cancel.cancel();
        }
    }
}

fn token() -> Result<String> {
    let mut raw = [0u8; 16];
    getrandom::fill(&mut raw).map_err(|e| Error::Io(e.to_string()))?;
    Ok(hex::encode(raw))
}

/// Base64 (RFC 4648, padded) of `bytes`.
#[must_use]
pub fn base64(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = u32::from(c[0]) << 16
            | u32::from(c.get(1).copied().unwrap_or(0)) << 8
            | u32::from(c.get(2).copied().unwrap_or(0));
        for i in 0..4 {
            if i <= c.len() {
                out.push(char::from(A[(n >> (18 - 6 * i) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// Why a connection to the display ended.
enum End {
    Closed,
    Lost { live: bool },
}

async fn run(
    source: &dyn Source,
    (home, bot): (&std::path::Path, &str),
    (sink, stays): (&Sink, &Stays),
    (cancel, hands): (&CancellationToken, &AtomicBool),
    mut input: mpsc::Receiver<Vec<u8>>,
) {
    let mut last = None;
    let mut say = |shows: Shows, force: bool| -> bool {
        if !force && last == Some(shows) {
            return true;
        }
        last = Some(shows);
        sink(ScreenEvent::State { shows })
    };
    let mut pause = POLL;
    loop {
        if !stays() {
            say(Shows::Off, false);
            return;
        }
        let mut wait = POLL;
        let shows = match source.probe(home, bot).await {
            Probe::Off => Shows::Off,
            Probe::Asleep => Shows::Asleep,
            Probe::Idle => Shows::Idle,
            Probe::Ready(target) => {
                if !say(Shows::Connecting, false) {
                    return;
                }
                match source.open(&target).await {
                    Ok(stream) => {
                        let ended =
                            bridge(stream, (sink, stays), (&mut input, hands), cancel, &mut say)
                                .await;
                        let End::Lost { live } = ended else { return };
                        if !say(Shows::Connecting, true) {
                            return;
                        }
                        pause = if live {
                            POLL
                        } else {
                            (pause * 2).min(BACKOFF_MAX)
                        };
                        wait = pause;
                    }
                    Err(e) => tracing::debug!(error = %e, "the screen did not open"),
                }
                Shows::Connecting
            }
        };
        if !say(shows, false) {
            return;
        }
        tokio::select! {
            () = cancel.cancelled() => return,
            () = tokio::time::sleep(wait) => {}
        }
    }
}

async fn bridge(
    stream: Box<dyn Io>,
    (sink, stays): (&Sink, &Stays),
    (input, hands): (&mut mpsc::Receiver<Vec<u8>>, &AtomicBool),
    cancel: &CancellationToken,
    say: &mut impl FnMut(Shows, bool) -> bool,
) -> End {
    if !sink(ScreenEvent::Open) {
        return End::Closed;
    }
    let (mut from, mut to) = tokio::io::split(stream);
    let (mut gate, mut mark) = (ClientGate::new(), ServerMark::new());
    let (mut buf, mut live) = (vec![0u8; 32 * 1024], false);
    let mut tick = tokio::time::interval(STAYS_EVERY);
    loop {
        tokio::select! {
            () = cancel.cancelled() => return End::Closed,
            _ = tick.tick() => {
                if !stays() {
                    say(Shows::Off, true);
                    return End::Closed;
                }
            }
            n = from.read(&mut buf) => match n {
                Ok(n) if n > 0 => {
                    let chunk = &buf[..n];
                    if !sink(ScreenEvent::Data { bytes: base64(chunk) }) {
                        return End::Closed;
                    }
                    if mark.feed(chunk) {
                        live = true;
                        if !say(Shows::Live, false) {
                            return End::Closed;
                        }
                    }
                }
                _ => return End::Lost { live },
            },
            msg = input.recv() => {
                let Some(msg) = msg else { return End::Closed };
                // read at the moment the message is parsed: input stops the moment a take over ends
                let passed = gate.feed_with(&msg, hands.load(Ordering::SeqCst));
                if passed.broken {
                    return End::Lost { live };
                }
                if !passed.bytes.is_empty() && to.write_all(&passed.bytes).await.is_err() {
                    return End::Lost { live };
                }
            }
        }
    }
}
