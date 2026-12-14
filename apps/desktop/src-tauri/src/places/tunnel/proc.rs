//! The `ssh -L` process behind a trait, so the tests run without a server. The real one waits until the local port answers or
//! the process ends, and stops it with a bounded wait.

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
    /// End it and wait for it, at most `wait`.
    async fn close(self: Box<Self>, wait: Duration);
}

/// Starting a forward.
#[async_trait]
pub trait Forwarder: Send + Sync {
    /// Run `ssh` with `args`, which forwards `local` on 127.0.0.1. `Err` is one short line for the person.
    async fn open(&self, args: &[String], local: u16) -> Result<Box<dyn Open>, String>;
}

/// OpenSSH on this computer.
#[derive(Debug, Default, Clone, Copy)]
pub struct OpenSshForward;

struct Child(tokio::process::Child);

#[async_trait]
impl Open for Child {
    fn alive(&mut self) -> bool {
        matches!(self.0.try_wait(), Ok(None))
    }

    async fn close(mut self: Box<Self>, wait: Duration) {
        let _ = self.0.start_kill();
        let _ = tokio::time::timeout(wait, self.0.wait()).await;
    }
}

#[async_trait]
impl Forwarder for OpenSshForward {
    async fn open(&self, args: &[String], local: u16) -> Result<Box<dyn Open>, String> {
        let mut child = tokio::process::Command::new("ssh")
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
            if tokio::net::TcpStream::connect(("127.0.0.1", local))
                .await
                .is_ok()
            {
                return Ok(Box::new(Child(child)));
            }
            if tokio::time::Instant::now() >= deadline {
                let _ = child.start_kill();
                return Err("The server did not answer.".to_owned());
            }
            tokio::time::sleep(POLL).await;
        }
    }
}
