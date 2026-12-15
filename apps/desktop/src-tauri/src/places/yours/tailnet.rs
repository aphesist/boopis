//! The names on the person's tailnet (spec 2d, 7g): read from the Tailscale command where it is on the path, with `status --json`
//! and nothing else. boopis never installs Tailscale, signs in to it or changes it; a missing command offers nothing.

use std::process::Stdio;
use std::time::Duration;

use serde_json::Value;
use tokio::io::AsyncReadExt;

const WAIT: Duration = Duration::from_secs(5);
/// The most of its output that is read; more is not parsed at all.
const LIMIT: u64 = 512 * 1024;
const MAX_NAMES: usize = 8;

/// One computer on the tailnet that is on now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Name {
    /// Its short name, as the tailnet shows it.
    pub name: String,
    /// The name to connect to (its full name on the tailnet).
    pub address: String,
}

fn label_ok(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 63
        && !s.starts_with('-')
        && !s.ends_with('-')
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn host_ok(s: &str) -> bool {
    s.len() <= 253 && s.split('.').all(label_ok)
}

/// The computers that are on, from `tailscale status --json`'s text. Anything that is not what the command prints gives none:
/// the text is read as data, a name is kept only if it is a plain host name, and no more than eight are returned.
#[must_use]
pub fn parse(text: &str) -> Vec<Name> {
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    if v["BackendState"] != "Running" {
        return Vec::new();
    }
    let Some(peers) = v["Peer"].as_object() else {
        return Vec::new();
    };
    let mut out: Vec<Name> = peers
        .values()
        .filter(|p| p["Online"] == true)
        .filter_map(|p| {
            let name = p["HostName"].as_str()?.to_ascii_lowercase();
            let dns = p["DNSName"]
                .as_str()?
                .trim_end_matches('.')
                .to_ascii_lowercase();
            (label_ok(&name) && host_ok(&dns)).then_some(Name { name, address: dns })
        })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out.dedup();
    out.truncate(MAX_NAMES);
    out
}

/// The names now, through the command called `program` (`tailscale`); none when it is not there, does not answer in time, fails or
/// prints more than it should.
pub async fn read_with(program: &str) -> Vec<Name> {
    let Ok(mut child) =
        crate::hermes::children::person_async(&mut tokio::process::Command::new(program))
            .args(["status", "--json"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
    else {
        return Vec::new();
    };
    let Some(out) = child.stdout.take() else {
        return Vec::new();
    };
    let run = async {
        let mut text = Vec::new();
        out.take(LIMIT + 1).read_to_end(&mut text).await.ok()?;
        let done = child.wait().await.ok()?;
        (done.success() && text.len() as u64 <= LIMIT).then_some(text)
    };
    let Ok(Some(text)) = tokio::time::timeout(WAIT, run).await else {
        return Vec::new();
    };
    String::from_utf8(text).map_or_else(|_| Vec::new(), |t| parse(&t))
}

/// The names now, through the `tailscale` command on the path.
pub async fn read() -> Vec<Name> {
    read_with("tailscale").await
}
