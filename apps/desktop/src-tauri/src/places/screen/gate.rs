//! The two byte-level readers of a screen's `RFB` stream (RFC 6143): what a viewer may send, and when the picture is up.

/// Input: `KeyEvent`, `PointerEvent`, `ClientCutText`, `SetDesktopSize` (it resizes the bot's screen), QEMU's extended key.
const INPUT: [u8; 5] = [4, 5, 6, 251, 255];
/// What a person in control adds: the keys, the pointer and the clipboard. `SetDesktopSize` and QEMU's extended key stay
/// dropped for them too (the first changes the bot's screen under it, the second is a key the engine's server does not offer).
const HANDS: [u8; 3] = [4, 5, 6];
/// The most a `ClientCutText` may declare; the engine's Xvnc runs with the same cap (`launcher.sh` `-MaxCutText`).
const MAX_CUT: usize = 256 * 1024;
/// Version, the one security type chosen, `ClientInit`.
const HANDSHAKE: usize = 12 + 1 + 1;
/// The one version the gate reads (3.7 and 3.3 answer the security step differently, so they are refused, not guessed).
const VERSION: &[u8; 12] = b"RFB 003.008\n";

/// What the gate says of the bytes it was fed.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Passed {
    /// The bytes that may reach the screen.
    pub bytes: Vec<u8>,
    /// How many input messages were dropped.
    pub dropped: usize,
    /// The stream no longer parses (an unknown message), so nothing more is passed.
    pub broken: bool,
}

/// The viewer's side: the handshake, and then only the messages that ask for a picture. Messages do not line up with the
/// chunks they arrive in, so it keeps what it has not yet read.
#[derive(Debug, Default)]
pub struct ClientGate {
    held: Vec<u8>,
    handshake: usize,
    version: Vec<u8>,
    broken: bool,
}

impl ClientGate {
    /// A gate at the start of a connection.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Feed a chunk; what comes back may be sent to the screen. Watching: no input passes.
    pub fn feed(&mut self, chunk: &[u8]) -> Passed {
        self.feed_with(chunk, false)
    }

    /// Feed a chunk, letting the person's keys, pointer and clipboard through when `hands` (the person has the screen).
    pub fn feed_with(&mut self, chunk: &[u8], hands: bool) -> Passed {
        let mut out = Passed::default();
        if self.broken {
            out.broken = true;
            return out;
        }
        self.held.extend_from_slice(chunk);
        if self.handshake < HANDSHAKE {
            let take = (HANDSHAKE - self.handshake).min(self.held.len());
            let mut head: Vec<u8> = self.held.drain(..take).collect();
            let room = 12usize.saturating_sub(self.version.len());
            self.version
                .extend_from_slice(&head[..room.min(head.len())]);
            if self.version.len() == 12 && self.version != VERSION {
                self.broken = true;
                out.broken = true;
                return out;
            }
            self.handshake += take;
            // always shared, so a viewer never sends the agent's own watcher away
            if self.handshake == HANDSHAKE
                && let Some(last) = head.last_mut()
            {
                *last = 1;
            }
            out.bytes.extend(head);
            if self.handshake < HANDSHAKE {
                return out;
            }
        }
        while let Some(&kind) = self.held.first() {
            let Some(len) = self.length(kind) else {
                if self.broken {
                    out.broken = true;
                    out.bytes.clear();
                }
                break;
            };
            if self.held.len() < len {
                break;
            }
            let msg: Vec<u8> = self.held.drain(..len).collect();
            if INPUT.contains(&kind) && !(hands && HANDS.contains(&kind)) {
                out.dropped += 1;
            } else {
                out.bytes.extend(msg);
            }
        }
        out
    }

    /// The whole length of the message that starts with `kind`, when enough of it is here to know; a message this gate does
    /// not know breaks the stream (it cannot be skipped without knowing where it ends).
    fn length(&mut self, kind: u8) -> Option<usize> {
        let at = |i: usize| self.held.get(i).copied();
        match kind {
            0 => Some(20),
            3 | 150 => Some(10),
            4 => Some(8),
            5 => Some(6),
            255 => Some(12),
            // pad, then the number of encodings
            2 => Some(4 + 4 * (usize::from(at(2)?) << 8 | usize::from(at(3)?))),
            // three pads, then the length of the text
            6 => {
                let raw = [at(4)?, at(5)?, at(6)?, at(7)?];
                // the extended clipboard (noVNC, TigerVNC): the top bit set, and the body is -n long
                let body = if raw[0] >> 7 == 1 {
                    usize::try_from(-i64::from(i32::from_be_bytes(raw))).ok()
                } else {
                    usize::try_from(u32::from_be_bytes(raw)).ok()
                };
                match body {
                    Some(n) if n <= MAX_CUT => Some(8 + n),
                    _ => {
                        self.broken = true;
                        None
                    }
                }
            }
            // two pads, the sizes, the number of screens, a pad, then sixteen bytes a screen
            251 => Some(8 + 16 * usize::from(at(6)?)),
            // `TigerVNC`'s fence: three pads, the flags, the length of the payload (at most 64), the payload
            248 => Some(9 + usize::from(at(8)?)),
            _ => {
                self.broken = true;
                None
            }
        }
    }
}

/// Bytes before `ServerInit`'s name: version, the types and the result, and its own 24.
const BEFORE_NAME: usize = 12 + 2 + 4 + 24;

/// The screen's side, read only to know when its picture is up: the version, the security types and result, and `ServerInit`.
#[derive(Debug, Default)]
pub struct ServerMark {
    seen: usize,
    head: Vec<u8>,
    live: bool,
}

impl ServerMark {
    /// A mark at the start of a connection.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Feed a chunk from the screen; true once, at the first byte of picture after `ServerInit`.
    pub fn feed(&mut self, chunk: &[u8]) -> bool {
        if self.head.len() < BEFORE_NAME {
            let room = BEFORE_NAME - self.head.len();
            self.head.extend_from_slice(&chunk[..room.min(chunk.len())]);
        }
        self.seen += chunk.len();
        if self.live || self.head.len() < BEFORE_NAME {
            return false;
        }
        let at = BEFORE_NAME - 4;
        let name = u32::from_be_bytes([
            self.head[at],
            self.head[at + 1],
            self.head[at + 2],
            self.head[at + 3],
        ]);
        let end = usize::try_from(name).map_or(usize::MAX, |n| BEFORE_NAME.saturating_add(n));
        self.live = self.seen > end;
        self.live
    }
}
