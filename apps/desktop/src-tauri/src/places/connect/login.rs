//! The first login of a server. The person's own keys and agent go first; a password is asked for only when they are refused,
//! and it is used by an in-process client (russh) that checks the host key against the pin itself: it is never in an argument.

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use russh::client::{self, Handler};
use russh::{ChannelMsg, keys::PublicKeyOrCertificate};

use crate::places::setup::Password;
use crate::places::setup::run::Exit;
use crate::places::{HostKey, Server};

/// Why a password login did not happen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// The server did not accept the password.
    Password,
    /// The server showed another host key than the pinned one.
    Changed,
    /// It could not be reached, or ended the session; one short line for Diagnostics.
    Gone(String),
}

/// A password login that runs one command, as the first connection of a server.
#[async_trait]
pub trait PasswordLogin: Send + Sync {
    /// Log in as `server.user` with `password`, run `command`, give it `input` and close it.
    async fn run(
        &self,
        server: &Server,
        password: &Password,
        command: &str,
        input: &[u8],
    ) -> Result<Exit, Refusal>;
}

/// The most the command's output is read.
const MAX_OUT: usize = 64 * 1024;
const WAIT: Duration = Duration::from_secs(60);

/// Accepts the server's key only if it is the pinned one.
struct Pinned {
    keys: Vec<HostKey>,
    changed: Arc<std::sync::atomic::AtomicBool>,
}

impl Handler for Pinned {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return Ok(false);
        };
        let line = key.to_openssh().unwrap_or_default();
        let mut words = line.split_whitespace();
        let (kind, blob) = (words.next().unwrap_or(""), words.next().unwrap_or(""));
        let same = self.keys.iter().any(|k| k.kind == kind && k.blob == blob);
        if !same {
            self.changed
                .store(true, std::sync::atomic::Ordering::SeqCst);
        }
        Ok(same)
    }
}

/// The real login.
#[derive(Debug, Default, Clone, Copy)]
pub struct Russh;

fn gone(e: impl std::fmt::Display) -> Refusal {
    Refusal::Gone(e.to_string())
}

#[async_trait]
impl PasswordLogin for Russh {
    async fn run(
        &self,
        server: &Server,
        password: &Password,
        command: &str,
        input: &[u8],
    ) -> Result<Exit, Refusal> {
        let changed = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let mut config = client::Config::default();
        // only the pinned key's type is offered, so the server has nothing else to show
        if let Some(kind) = server.trusted.first().map(|k| k.kind.as_str())
            && let Ok(alg) = kind.parse::<russh::keys::Algorithm>()
            && !matches!(alg, russh::keys::Algorithm::Rsa { .. })
        {
            config.preferred.key = std::borrow::Cow::Owned(vec![alg]);
        }
        let handler = Pinned {
            keys: server.trusted.clone(),
            changed: Arc::clone(&changed),
        };
        let addr = (server.host.as_str(), server.port);
        let connect = client::connect(Arc::new(config), addr, handler);
        let mut session = match tokio::time::timeout(WAIT, connect).await {
            Ok(Ok(s)) => s,
            Ok(Err(e)) => {
                return Err(if changed.load(std::sync::atomic::Ordering::SeqCst) {
                    Refusal::Changed
                } else {
                    gone(e)
                });
            }
            Err(_) => return Err(gone("timed out")),
        };
        let typed = password.reveal();
        let auth = session
            .authenticate_password(server.user.clone(), (*typed).clone())
            .await
            .map_err(gone)?;
        drop(typed);
        if !auth.success() {
            return Err(Refusal::Password);
        }
        let mut channel = session.channel_open_session().await.map_err(gone)?;
        channel.exec(true, command).await.map_err(gone)?;
        if !input.is_empty() {
            channel.data(input).await.map_err(gone)?;
        }
        channel.eof().await.map_err(gone)?;
        let (mut code, mut err) = (None, Vec::new());
        let read = async {
            while let Some(msg) = channel.wait().await {
                match msg {
                    ChannelMsg::ExitStatus { exit_status } => {
                        code = i32::try_from(exit_status).ok();
                    }
                    ChannelMsg::ExtendedData { data, .. } if err.len() < MAX_OUT => {
                        err.extend_from_slice(&data);
                    }
                    _ => {}
                }
            }
        };
        tokio::time::timeout(WAIT, read)
            .await
            .map_err(|_| gone("timed out"))?;
        let _ = session
            .disconnect(russh::Disconnect::ByApplication, "", "en")
            .await;
        Ok(Exit {
            code,
            stderr: String::from_utf8_lossy(&err).into_owned(),
        })
    }
}
