//! The SSH client a server place needs on this computer: OpenSSH's own `ssh-keyscan`, `ssh-keygen` and `ssh`, the programs
//! the engine's SSH backend runs too. Behind a trait, so the tests run without a network.

use std::path::Path;
use std::time::Duration;

use async_trait::async_trait;

use super::Server;

/// The line a changed host key gets.
pub const CHANGED: &str = "The server's key changed. boopis refused it.";
/// The exit status of the test's command when the server has no `bash` (the engine runs every command with it).
const NO_BASH: i32 = 97;
const SCAN_WAIT: Duration = Duration::from_secs(10);
const CHECK_WAIT: Duration = Duration::from_secs(25);

/// What a server place asks of OpenSSH.
#[async_trait]
pub trait Ssh: Send + Sync {
    /// `ssh-keyscan`'s output for `host` on `port`.
    async fn scan(&self, host: &str, port: u16) -> Result<String, String>;
    /// Make an Ed25519 key without a passphrase at `path` (and `path.pub`); returns the public half.
    async fn keygen(&self, path: &Path, comment: &str) -> Result<String, String>;
    /// Log in to `server` the way the engine does and run a harmless command, checking its host key against
    /// `known_hosts` only. `Err` is one short line for the person ([`reason`]).
    async fn check(&self, server: &Server, known_hosts: &Path) -> Result<(), String>;
}

/// One short line for what `ssh` said when it failed (its standard error and exit status).
#[must_use]
pub fn reason(stderr: &str, status: Option<i32>) -> &'static str {
    let has = |w: &str| stderr.contains(w);
    if status == Some(NO_BASH) {
        "The server has no bash."
    } else if has("REMOTE HOST IDENTIFICATION HAS CHANGED") || has("Host key verification failed") {
        CHANGED
    } else if has("Permission denied") || has("Too many authentication failures") {
        "The server refused the key."
    } else if has("Connection refused") {
        "Nothing answers on that port."
    } else if has("Could not resolve hostname") || has("Name or service not known") {
        "That host name is not known."
    } else if has("timed out") || has("No route to host") || has("Network is unreachable") {
        "The server did not answer."
    } else if has("bad permissions") || has("UNPROTECTED PRIVATE KEY") {
        "The key file is open to others."
    } else {
        "The server could not be reached."
    }
}

/// The options every `ssh` of a server place starts with: the engine's own (`BatchMode`, `ConnectTimeout`, `-p`, `-i`), the
/// trusted host keys alone, nothing forwarded, and none of the person's config, agent or `ProxyCommand`.
#[must_use]
pub fn base_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    hardened(server, known_hosts, true, &[])
}

/// [`base_args`] for the tunnel: the same pinned key and hardening, but `ClearAllForwardings` left out (it would clear the `-L`
/// of the command line too), and `extra` options before the destination.
#[must_use]
pub fn tunnel_base(server: &Server, known_hosts: &Path, extra: &[String]) -> Vec<String> {
    hardened(server, known_hosts, false, extra)
}

fn hardened(server: &Server, known_hosts: &Path, clear: bool, extra: &[String]) -> Vec<String> {
    let mut args: Vec<String> = [
        "-T",
        "-a",
        "-x",
        "-F",
        "/dev/null",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=10",
        "-o",
        "StrictHostKeyChecking=yes",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    if clear {
        args.extend(["-o".to_owned(), "ClearAllForwardings=yes".to_owned()]);
    }
    args.extend([
        "-o".to_owned(),
        format!("UserKnownHostsFile={}", known_hosts.display()),
    ]);
    args.extend(["-o".to_owned(), "GlobalKnownHostsFile=/dev/null".to_owned()]);
    args.extend(["-p".to_owned(), server.port.to_string()]);
    args.extend(["-i".to_owned(), server.key.path().to_owned()]);
    args.extend(extra.iter().cloned());
    args.push(format!("{}@{}", server.user, server.host));
    args
}

/// The arguments of the test's `ssh`: [`base_args`] and a command that only needs `bash` there.
#[must_use]
pub fn check_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!("command -v bash >/dev/null 2>&1 || exit {NO_BASH}"));
    args
}

/// OpenSSH on this computer.
#[derive(Debug, Default, Clone, Copy)]
pub struct OpenSsh;

async fn run(
    program: &str,
    args: &[String],
    wait: Duration,
) -> Result<std::process::Output, String> {
    let mut cmd = tokio::process::Command::new(program);
    crate::hermes::children::person_async(&mut cmd);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true);
    match tokio::time::timeout(wait, cmd.output()).await {
        Ok(Ok(out)) => Ok(out),
        Ok(Err(e)) => Err(format!("{program}: {e}")),
        Err(_) => Err(format!("{program} timed out")),
    }
}

#[async_trait]
impl Ssh for OpenSsh {
    async fn scan(&self, host: &str, port: u16) -> Result<String, String> {
        let args = [
            "-T".to_owned(),
            "5".to_owned(),
            "-p".to_owned(),
            port.to_string(),
            host.to_owned(),
        ];
        let out = run("ssh-keyscan", &args, SCAN_WAIT).await?;
        let text = String::from_utf8_lossy(&out.stdout).into_owned();
        if text.trim().is_empty() {
            Err(String::from_utf8_lossy(&out.stderr).into_owned())
        } else {
            Ok(text)
        }
    }

    async fn keygen(&self, path: &Path, comment: &str) -> Result<String, String> {
        let args = [
            "-q".to_owned(),
            "-t".to_owned(),
            "ed25519".to_owned(),
            "-N".to_owned(),
            String::new(),
            "-C".to_owned(),
            comment.to_owned(),
            "-f".to_owned(),
            path.to_string_lossy().into_owned(),
        ];
        let out = run("ssh-keygen", &args, SCAN_WAIT).await?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
        std::fs::read_to_string(path.with_extension("pub")).map_err(|e| e.to_string())
    }

    async fn check(&self, server: &Server, known_hosts: &Path) -> Result<(), String> {
        match run("ssh", &check_args(server, known_hosts), CHECK_WAIT).await {
            Err(e) if e.ends_with("timed out") => Err("The server did not answer.".to_owned()),
            Err(_) => Err("This computer has no ssh.".to_owned()),
            Ok(out) if out.status.success() => Ok(()),
            Ok(out) => {
                Err(reason(&String::from_utf8_lossy(&out.stderr), out.status.code()).to_owned())
            }
        }
    }
}
