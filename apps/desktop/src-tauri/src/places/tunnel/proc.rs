//! The `ssh -L` process behind a trait, so the tests run without a server. The real one waits until its socket is there and
//! answers, or the process ends, and stops it with a bounded wait.

use std::path::Path;
use std::time::Duration;

use async_trait::async_trait;
use tokio::io::AsyncReadExt;

use crate::places::ssh::reason;

/// How long a forward may take to come up (the login, then the bind).
const READY: Duration = Duration::from_secs(20);
const POLL: Duration = Duration::from_millis(100);

/// A forward that is up.
#[async_trait]
pub trait Open: Send {
    /// It still runs.
    fn alive(&mut self) -> bool;
    /// Its process id: the listener on the socket must be this process, or nothing is sent to it.
    fn pid(&self) -> Option<u32>;
    /// End it and wait for it, at most `wait`.
    async fn close(self: Box<Self>, wait: Duration);
}

/// Starting a forward.
#[async_trait]
pub trait Forwarder: Send + Sync {
    /// Run `ssh` with `args`, which forwards the socket `sock`, in a folder only this user can write. `Err` is one short line.
    async fn open(&self, args: &[String], sock: &Path) -> Result<Box<dyn Open>, String>;
}

/// OpenSSH on this computer.
#[derive(Debug, Default, Clone, Copy)]
pub struct OpenSshForward;

/// The `ssh`, and the task that reads what it says for as long as it lives.
struct Child(tokio::process::Child, Option<tokio::task::JoinHandle<()>>);

#[async_trait]
impl Open for Child {
    fn alive(&mut self) -> bool {
        matches!(self.0.try_wait(), Ok(None))
    }

    fn pid(&self) -> Option<u32> {
        self.0.id()
    }

    async fn close(mut self: Box<Self>, wait: Duration) {
        let _ = self.0.start_kill();
        let _ = tokio::time::timeout(wait, self.0.wait()).await;
        if let Some(drain) = self.1.take() {
            drain.abort();
        }
    }
}

/// What `ssh` says after the forward is up is read and dropped, so a full pipe never stops it.
async fn drain(mut e: tokio::process::ChildStderr) {
    let _ = tokio::io::copy(&mut e, &mut tokio::io::sink()).await;
}

/// Whether `sock` is a socket now (a file or a link there is not).
fn is_socket(sock: &Path) -> bool {
    #[cfg(unix)]
    {
        std::fs::symlink_metadata(sock)
            .is_ok_and(|m| std::os::unix::fs::FileTypeExt::is_socket(&m.file_type()))
    }
    #[cfg(not(unix))]
    {
        let _ = sock;
        false
    }
}

#[async_trait]
impl Forwarder for OpenSshForward {
    async fn open(&self, args: &[String], sock: &Path) -> Result<Box<dyn Open>, String> {
        if std::fs::symlink_metadata(sock).is_ok() {
            return Err("Something is on the forward's socket already.".to_owned());
        }
        let mut child =
            crate::hermes::children::person_async(&mut tokio::process::Command::new("ssh"))
                .args(args)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::piped())
                .kill_on_drop(true)
                .spawn()
                .map_err(|_| "This computer has no ssh.".to_owned())?;
        let deadline = tokio::time::Instant::now() + READY;
        loop {
            if let Ok(Some(status)) = child.try_wait() {
                let mut said = String::new();
                if let Some(mut e) = child.stderr.take() {
                    let _ = tokio::time::timeout(POLL, e.read_to_string(&mut said)).await;
                }
                return Err(reason(&said, status.code()).to_owned());
            }
            if is_socket(sock) && connects(sock, child.id()).await {
                let drained = child.stderr.take().map(|e| tokio::spawn(drain(e)));
                return Ok(Box::new(Child(child, drained)));
            }
            if tokio::time::Instant::now() >= deadline {
                let _ = child.start_kill();
                return Err("The server did not answer.".to_owned());
            }
            tokio::time::sleep(POLL).await;
        }
    }
}

/// The socket takes a connection, and what listens on it is the process `pid` (the `ssh` that was started).
async fn connects(sock: &Path, pid: Option<u32>) -> bool {
    #[cfg(unix)]
    {
        match tokio::net::UnixStream::connect(sock).await {
            Ok(s) => super::uds::is_listener(&s, pid),
            Err(_) => false,
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (sock, pid);
        false
    }
}
