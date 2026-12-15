//! The commands the first connection runs on a server, built and not run. None holds the password (it goes on the
//! session's input, for `sudo -S` only); the public key they carry is not a secret.

use std::path::Path;

use crate::places::Server;
use crate::places::ssh::base_args;

/// A user name `ssh` and the scripts below may take: letters, digits, `_`, `.`, `-`, not starting with `-`, at most 32.
#[must_use]
pub fn user_ok(user: &str) -> bool {
    let mut chars = user.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
        && user.len() <= 32
        && user
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

/// `word` as one word for a POSIX shell.
fn quote(word: &str) -> String {
    format!("'{}'", word.replace('\'', "'\\''"))
}

/// Add `key` to this user's `authorized_keys` unless it is there; the file and its folder private to the user.
#[must_use]
pub fn authorize(key: &str) -> String {
    let k = quote(key);
    format!(
        "umask 077; d=\"$HOME/.ssh\"; mkdir -p \"$d\"; f=\"$d/authorized_keys\"; touch \"$f\"; grep -qxF -- {k} \"$f\" || printf '%s\\n' {k} >> \"$f\""
    )
}

/// As an administrator: the same for the user `user`, with the right owner.
#[must_use]
pub fn authorize_for(user: &str, key: &str) -> String {
    let k = quote(key);
    format!(
        "set -e; u={user}; h=$(getent passwd \"$u\" | cut -d: -f6); [ -d \"$h\" ]; umask 077; mkdir -p \"$h/.ssh\"; f=\"$h/.ssh/authorized_keys\"; touch \"$f\"; grep -qxF -- {k} \"$f\" || printf '%s\\n' {k} >> \"$f\"; chown -R \"$u:\" \"$h/.ssh\"; chmod 700 \"$h/.ssh\"; chmod 600 \"$f\""
    )
}

/// Take `key` out of this user's `authorized_keys`, as [`keep_lines`] does; a file it cannot rewrite fails the script.
#[must_use]
pub fn revoke(key: &str) -> String {
    let k = quote(key);
    format!(
        "f=\"$HOME/.ssh/authorized_keys\"; {}; exit 0",
        keep_lines(&format!("-vxF -- {k}"))
    )
}

/// Rewrite the file `$f` (the runner's own) with only the lines `grep <args>` keeps: written beside it, given its mode, then
/// renamed over it, so a full disk or a failing `mktemp` leaves it whole and exits 1. No file is nothing to do.
#[must_use]
pub fn keep_lines(grep_args: &str) -> String {
    format!(
        "[ -f \"$f\" ] || exit 0; [ -O \"$f\" ] || exit 1; t=$(mktemp \"$f.XXXXXX\") || exit 1; grep {grep_args} \"$f\" > \"$t\"; [ $? -le 1 ] || {{ rm -f \"$t\"; exit 1; }}; {{ chmod --reference=\"$f\" \"$t\" 2>/dev/null || chmod 600 \"$t\"; }} && mv -f \"$t\" \"$f\" || {{ rm -f \"$t\"; exit 1; }}"
    )
}

/// Which user runs a gateway-hosted engine that boopis can reach: a process of the engine's gateway whose user has a login and
/// the engine's launcher in its home. Prints `engine <user>` or `none`; a gateway in a container, or the dashboard alone, is none.
#[must_use]
pub fn detect() -> String {
    let find = "ps -eo user:32=,args= 2>/dev/null | awk '/hermes/ && /gateway|serve/ && !/awk/ {print $1}' | sort -u";
    format!(
        "for u in $({find}); do e=$(getent passwd \"$u\") || continue; h=$(echo \"$e\" | cut -d: -f6); s=$(echo \"$e\" | cut -d: -f7); case \"$s\" in *nologin|*false|'') continue;; esac; if [ -x \"$h/.local/bin/hermes\" ] || [ -x \"$h/.hermes/hermes-agent/.hermes/bin/hermes\" ]; then echo \"engine $u\"; exit 0; fi; done; echo none"
    )
}

/// The user `detect` found, from the one line it printed.
#[must_use]
pub fn detected(lines: &[String]) -> Option<String> {
    match lines {
        [one] => one
            .strip_prefix("engine ")
            .map(str::trim)
            .filter(|u| user_ok(u))
            .map(str::to_owned),
        _ => None,
    }
}

/// `ssh` arguments for `script` as the server's user; with `admin` it runs under `sudo -S` (the password is the input's first line).
#[must_use]
pub fn run_args(server: &Server, known_hosts: &Path, script: &str, admin: bool) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    let sudo = if admin { "sudo -S -p '' -k " } else { "" };
    args.push(format!("{sudo}sh -c {}", quote(script)));
    args
}

/// The first login: the person's own keys and agent, still with no forwarding, none of the person's config, only the pinned
/// host key, and nothing asked (a refusal is a refusal).
#[must_use]
pub fn first_login_args(server: &Server, known_hosts: &Path, script: &str) -> Vec<String> {
    let mut args: Vec<String> = [
        "-T",
        "-a",
        "-x",
        "-F",
        "/dev/null",
        "-o",
        "BatchMode=yes",
        "-o",
        "PasswordAuthentication=no",
        "-o",
        "KbdInteractiveAuthentication=no",
        "-o",
        "ConnectTimeout=10",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "GlobalKnownHostsFile=/dev/null",
    ]
    .into_iter()
    .map(String::from)
    .collect();
    args.extend([
        "-o".to_owned(),
        format!("UserKnownHostsFile={}", known_hosts.display()),
        "-p".to_owned(),
        server.port.to_string(),
        format!("{}@{}", server.user, server.host),
        format!("sh -c {}", quote(script)),
    ]);
    args
}

/// The command a password login runs: the same script as `first_login_args`.
#[must_use]
pub fn password_command(script: &str) -> String {
    format!("sh -c {}", quote(script))
}
