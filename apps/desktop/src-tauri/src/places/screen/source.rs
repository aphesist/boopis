//! Where a bot's screen is: the engine serves the display in the container on a Unix socket, so the way in is a command run
//! there (as its own relay does, `sandbox_host.py` v0.23.2). This reads what the engine recorded and runs that relay.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde_json::Value;
use tokio::io::{AsyncRead, AsyncWrite};

use crate::places::container::{Containers, Detected};

/// The user the engine runs the display as (`DESKTOP_USER`), and so the owner of its 0600 socket.
const DESKTOP_USER: &str = "pn";
/// The engine's relay, as `sandbox_host.py` has it: the socket's bytes on stdin and stdout.
pub const RELAY: &str = "import os,socket,sys,threading\ns=socket.socket(socket.AF_UNIX);s.connect(sys.argv[1])\ndef up():\n  while True:\n    d=os.read(0,65536)\n    if not d: break\n    s.sendall(d)\n  s.shutdown(socket.SHUT_WR)\nthreading.Thread(target=up,daemon=True).start()\nwhile True:\n  d=s.recv(65536)\n  if not d: break\n  os.write(1,d)\n";
/// What a hung container program may take before the probe gives up on it.
const ANSWER_WAIT: std::time::Duration = std::time::Duration::from_secs(8);

/// A connection to a screen: bytes in, bytes out.
pub trait Io: AsyncRead + AsyncWrite + Send + Unpin {}
impl<T: AsyncRead + AsyncWrite + Send + Unpin> Io for T {}

/// How to reach one screen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    /// The container program.
    pub program: String,
    /// The container's id.
    pub container: String,
    /// The socket's path inside it.
    pub socket: String,
}

/// What is there now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Probe {
    /// No container, or no program to run one.
    Off,
    /// The container is there and not running.
    Asleep,
    /// The container runs and the engine has not started a display in it.
    Idle,
    /// The display is up.
    Ready(Target),
}

/// The screens of the bots, as the watch sees them (a fake in the tests).
#[async_trait]
pub trait Source: Send + Sync {
    /// What is there for the bot `bot`, whose engine home is `home`.
    async fn probe(&self, home: &Path, bot: &str) -> Probe;
    /// Open the screen.
    async fn open(&self, target: &Target) -> Result<Box<dyn Io>, String>;
}

/// What the engine recorded of a screen it keeps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Recorded {
    /// The container's id.
    pub container: String,
    /// The socket's path inside it.
    pub socket: String,
    /// The profile the screen belongs to.
    pub profile: String,
}

/// The container id, socket and profile from the engine's record (`<home>/bot-desktop/sandbox.json`). None is trusted: the id
/// must be hexadecimal and the path the engine's own layout, or the record is read as no screen.
#[must_use]
pub fn marker(text: &str) -> Option<Recorded> {
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let id = v.get("container")?.as_str()?;
    let dir = v.get("dir")?.as_str()?;
    let profile = v.get("profile")?.as_str()?;
    let hex = !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_hexdigit());
    let name = dir.strip_prefix("/tmp/hermes-bot-desktop/")?;
    let plain = !name.is_empty()
        && name.len() <= 64
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        && !name.starts_with('.');
    (hex && plain).then(|| Recorded {
        container: id.to_owned(),
        socket: format!("{dir}/rfb.sock"),
        profile: profile.to_owned(),
    })
}

/// The most of the record that is read: it is a few hundred bytes, and a bot's own home may hold anything under that name.
const RECORD_MAX: u64 = 4096;

/// The record's text, if it is a plain file of a sensible size: a link, a pipe, a device or a big file is no record. Blocking.
#[must_use]
pub fn read_record(path: &Path) -> Option<String> {
    use std::io::Read;
    if !std::fs::symlink_metadata(path).ok()?.is_file() {
        return None;
    }
    let mut open = std::fs::OpenOptions::new();
    open.read(true);
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        // no link followed, and no waiting for a writer should the file have been swapped for a pipe since the look above
        open.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = open.open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > RECORD_MAX {
        return None;
    }
    let mut text = String::new();
    file.take(RECORD_MAX).read_to_string(&mut text).ok()?;
    Some(text)
}

/// The container program's own word for a container's state, from `ps --format '{{.State}}'`: running, or not.
fn running(state: &str) -> bool {
    state.trim().eq_ignore_ascii_case("running")
}

/// `ps` lines `<id> <state>` for the bot's containers: the one that runs, else the first. `(id, running)`.
#[must_use]
pub fn pick(listing: &str) -> Option<(String, bool)> {
    let rows: Vec<(&str, bool)> = listing
        .lines()
        .filter_map(|l| {
            let (id, state) = l.split_once(' ')?;
            Some((id.trim(), running(state)))
        })
        .filter(|(id, _)| !id.is_empty() && id.bytes().all(|b| b.is_ascii_hexdigit()))
        .collect();
    rows.iter()
        .find(|(_, r)| *r)
        .or_else(|| rows.first())
        .map(|(id, r)| ((*id).to_owned(), *r))
}

/// The label value the engine puts on a bot's containers (`_sanitize_label_value`).
#[must_use]
pub fn label(bot: &str) -> String {
    let s: String = bot
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-') {
                c
            } else {
                '_'
            }
        })
        .take(63)
        .collect();
    if s.is_empty() {
        "unknown".to_owned()
    } else {
        s
    }
}

/// The container program on this computer.
pub struct System {
    containers: Arc<dyn Containers>,
}

impl System {
    /// Over the container runtime the places found.
    #[must_use]
    pub fn new(containers: Arc<dyn Containers>) -> Self {
        Self { containers }
    }
}

async fn output(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = tokio::process::Command::new(program);
    crate::hermes::children::person_async(&mut cmd);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    let out = tokio::time::timeout(ANSWER_WAIT, cmd.output())
        .await
        .ok()?
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

#[async_trait]
impl Source for System {
    async fn probe(&self, home: &Path, bot: &str) -> Probe {
        let Detected::Ready(rt) = self.containers.runtime().await else {
            return Probe::Off;
        };
        let filter = format!("label=hermes-profile={}", label(bot));
        let listing = output(
            &rt.program,
            &[
                "ps",
                "-a",
                "--no-trunc",
                "--filter",
                "label=hermes-agent=1",
                "--filter",
                &filter,
                "--format",
                "{{.ID}} {{.State}}",
            ],
        )
        .await;
        let Some((id, up)) = listing.as_deref().and_then(pick) else {
            return Probe::Off;
        };
        if !up {
            return Probe::Asleep;
        }
        let path = record_path(home);
        let record = tokio::task::spawn_blocking(move || read_record(&path))
            .await
            .ok()
            .flatten();
        match record.as_deref().and_then(marker) {
            Some(r) if r.profile == bot && (r.container == id || id.starts_with(&r.container)) => {
                Probe::Ready(Target {
                    program: rt.program,
                    container: id,
                    socket: r.socket,
                })
            }
            _ => Probe::Idle,
        }
    }

    async fn open(&self, t: &Target) -> Result<Box<dyn Io>, String> {
        let mut child =
            crate::hermes::children::person_async(&mut tokio::process::Command::new(&t.program))
                .args([
                    "exec",
                    "-i",
                    "-u",
                    DESKTOP_USER,
                    &t.container,
                    "python3",
                    "-c",
                    RELAY,
                    &t.socket,
                ])
                .stdin(std::process::Stdio::piped())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::null())
                .kill_on_drop(true)
                .spawn()
                .map_err(|e| e.to_string())?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            return Err("the container program gave no pipes".to_owned());
        };
        Ok(Box::new(Pipe {
            _child: child,
            stdin,
            stdout,
        }))
    }
}

/// Where the engine records the screen it keeps for the bot at `home`.
#[must_use]
pub fn record_path(home: &Path) -> PathBuf {
    home.join("bot-desktop").join("sandbox.json")
}

/// A child's stdout and stdin as one connection; the child ends with it.
struct Pipe {
    _child: tokio::process::Child,
    stdin: tokio::process::ChildStdin,
    stdout: tokio::process::ChildStdout,
}

impl AsyncRead for Pipe {
    fn poll_read(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
        buf: &mut tokio::io::ReadBuf<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::pin::Pin::new(&mut self.stdout).poll_read(cx, buf)
    }
}

impl AsyncWrite for Pipe {
    fn poll_write(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        std::pin::Pin::new(&mut self.stdin).poll_write(cx, buf)
    }

    fn poll_flush(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::pin::Pin::new(&mut self.stdin).poll_flush(cx)
    }

    fn poll_shutdown(
        mut self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::pin::Pin::new(&mut self.stdin).poll_shutdown(cx)
    }
}
