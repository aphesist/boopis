//! The bot's live screen, watch only (spec `docs/specs/bots-computer.md` 2b): the host reaches the display the engine runs in
//! the bot's container and gives the window its bytes on its own channel, with a token per watch; no input gets through.

pub mod gate;
pub mod source;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use specta::Type;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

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
}

/// The open watches, each by its token.
pub struct Screens {
    source: Arc<dyn Source>,
    watches: Mutex<HashMap<String, Watching>>,
}

impl Screens {
    /// Over where the screens are.
    #[must_use]
    pub fn new(source: Arc<dyn Source>) -> Self {
        Self {
            source,
            watches: Mutex::default(),
        }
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
                },
            );
        }
        let me = Arc::clone(self);
        let (bot, id) = (bot.to_owned(), token.clone());
        tokio::spawn(async move {
            run(&*me.source, (&home, &bot), (&sink, &stays), &cancel, rx).await;
            me.table().remove(&id);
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

    /// End every watch: the page that opened them is gone.
    pub fn stop_all(&self) {
        for (_, w) in self.table().drain() {
            w.cancel.cancel();
        }
    }

    /// End a watch. A token no watch has is nothing to end.
    pub fn stop(&self, token: &str) {
        if let Some(w) = self.table().remove(token) {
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
    cancel: &CancellationToken,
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
                        let ended = bridge(stream, sink, stays, &mut input, cancel, &mut say).await;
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
    sink: &Sink,
    stays: &Stays,
    input: &mut mpsc::Receiver<Vec<u8>>,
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
                let passed = gate.feed(&msg);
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
