//! The two `ssh` commands of the tunnel, built and not run: the ticket, and the forward. Both log in as the service user with
//! the pinned host key; neither takes the password or any secret on its command line.

use std::path::Path;

use super::ticket::Gateway;
use crate::places::Server;
use crate::places::ssh::{base_args, tunnel_base};

/// The engine's launcher as the service user finds it (the script puts it in `~/.local/bin`; the clone's own is the fallback).
pub const HERMES: &str = "H=\"$HOME/.local/bin/hermes\"; [ -x \"$H\" ] || H=\"$HOME/.hermes/hermes-agent/.hermes/bin/hermes\"; export HERMES_HOME=\"$HOME/.hermes\";";

/// The options that keep the forward honest: it ends when it cannot bind, and notices a dead server.
const KEEP: [&str; 14] = [
    "-N",
    "-o",
    "StreamLocalBindUnlink=yes",
    "-o",
    "StreamLocalBindMask=0177",
    "-o",
    "ExitOnForwardFailure=yes",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "-o",
    "TCPKeepAlive=yes",
    "-L",
];

/// Ask the gateway's owner for tickets: one request line on the input, one ticket on the output.
#[must_use]
pub fn tickets_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "{HERMES} exec \"$H\" gateway tickets --serve --json"
    ));
    args
}

/// Read one engine setting as JSON: `config get <key> --json`, its line between two marks only this call knows, the second
/// printed only when the command succeeded (so nothing a login prints before it can pass for the value).
#[must_use]
pub fn config_args(server: &Server, known_hosts: &Path, key: &str, mark: &str) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "{HERMES} echo {mark}; \"$H\" config get {key} --json && echo {mark}"
    ));
    args
}

/// The forward: the socket `sock` here, in a folder of this user's alone, to the gateway's own loopback address, nothing else.
#[must_use]
pub fn forward_args(
    server: &Server,
    known_hosts: &Path,
    sock: &Path,
    gateway: &Gateway,
) -> Vec<String> {
    let mut extra: Vec<String> = KEEP.iter().map(|w| (*w).to_owned()).collect();
    extra.push(format!("{}:{}", sock.display(), gateway.target()));
    tunnel_base(server, known_hosts, &extra)
}
