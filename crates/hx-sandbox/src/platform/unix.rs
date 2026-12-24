use std::io;
use std::os::fd::OwnedFd;
use std::os::unix::process::ExitStatusExt;
use std::sync::Arc;

use tokio::process::Command;

use super::{BoxRead, BoxWrite, Launch, StdinMode, Streams, unix_sys};
use crate::error::{Error, Result};
use crate::report::ExitOutcome;

pub(super) trait TreeBackend: Send + Sync + std::fmt::Debug {
    fn kill(&self, pgid: libc::pid_t);
}

#[derive(Debug, Clone)]
pub(crate) struct TreeKiller {
    pgid: libc::pid_t,
    backend: Option<Arc<dyn TreeBackend>>,
}

impl TreeKiller {
    #[allow(
        clippy::unused_self,
        reason = "keeps the signature the same as the other backends"
    )]
    pub(crate) fn terminate(&self) -> bool {
        unix_sys::killpg(self.pgid, libc::SIGTERM);
        true
    }

    // HAZARD: a group id can be reused once its last member is reaped, so call this before or right after the reap.
    pub(crate) fn kill(&self) {
        match &self.backend {
            Some(backend) => backend.kill(self.pgid),
            None => unix_sys::killpg(self.pgid, libc::SIGKILL),
        }
    }
}

pub(crate) struct Child {
    inner: tokio::process::Child,
    killer: TreeKiller,
    streams: Option<Streams>,
}

impl Child {
    pub(crate) fn pid(&self) -> u32 {
        self.inner.id().unwrap_or(0)
    }

    pub(crate) fn killer(&self) -> TreeKiller {
        self.killer.clone()
    }

    pub(crate) fn take_streams(&mut self) -> Streams {
        self.streams.take().unwrap_or_else(|| Streams {
            stdin: None,
            stdout: Box::new(tokio::io::empty()),
            stderr: Box::new(tokio::io::empty()),
        })
    }

    pub(crate) async fn wait(&mut self) -> io::Result<ExitOutcome> {
        let status = self.inner.wait().await?;
        Ok(match (status.code(), status.signal()) {
            (Some(code), _) => ExitOutcome::Exited { code },
            (None, Some(signal)) => ExitOutcome::Signaled { signal },
            (None, None) => ExitOutcome::Exited { code: -1 },
        })
    }
}

pub(super) struct StatusPipe {
    pub read: OwnedFd,
    pub write: OwnedFd,
}

impl StatusPipe {
    pub(super) fn new() -> io::Result<Self> {
        let (read, write) = unix_sys::pipe_cloexec()?;
        Ok(Self { read, write })
    }
}

pub(super) fn start(
    mut cmd: Command,
    stdin: StdinMode,
    status: Option<StatusPipe>,
    step_name: fn(u8) -> &'static str,
    backend: Option<Arc<dyn TreeBackend>>,
) -> Result<Launch> {
    cmd.stdin(match stdin {
        StdinMode::Null => std::process::Stdio::null(),
        StdinMode::Piped => std::process::Stdio::piped(),
    });
    cmd.stdout(std::process::Stdio::piped());
    cmd.stderr(std::process::Stdio::piped());
    cmd.kill_on_drop(false);

    match cmd.spawn() {
        Ok(mut child) => {
            let pid = child
                .id()
                .ok_or_else(|| Error::Io(io::Error::other("spawned child has no pid")))?;
            let stdin: Option<BoxWrite> = child.stdin.take().map(|s| Box::new(s) as BoxWrite);
            let stdout: BoxRead = match child.stdout.take() {
                Some(s) => Box::new(s),
                None => Box::new(tokio::io::empty()),
            };
            let stderr: BoxRead = match child.stderr.take() {
                Some(s) => Box::new(s),
                None => Box::new(tokio::io::empty()),
            };
            let group = libc::pid_t::try_from(pid)
                .map_err(|_| Error::Io(io::Error::other("pid out of range for a process group")))?;
            Ok(Launch::Started(Child {
                inner: child,
                killer: TreeKiller {
                    pgid: group,
                    backend,
                },
                streams: Some(Streams {
                    stdin,
                    stdout,
                    stderr,
                }),
            }))
        }
        Err(err) => {
            let failed_step = status.and_then(|s| {
                drop(s.write);
                unix_sys::read_byte(&s.read)
            });
            match failed_step {
                Some(step) => Err(Error::Setup {
                    step: step_name(step).to_owned(),
                    source: err,
                }),
                None => Ok(Launch::Failed(err.to_string())),
            }
        }
    }
}
