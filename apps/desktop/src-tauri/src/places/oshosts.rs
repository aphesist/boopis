//! The engine's ssh trusts the first key it meets (`accept-new`, [V v0.23.2] `tools/environments/ssh.py`, no option names another
//! file), so the pinned keys are appended to the OS user's `known_hosts` first: append only, and another key refuses.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use ring::hmac;

use super::Server;

/// Why the keys could not be put there.
#[derive(Debug, PartialEq, Eq)]
pub enum Seed {
    /// The file already holds another key (or a revoked one) for this server: the key changed.
    Changed,
    /// The file could not be read or written.
    Io(String),
}

/// The file the engine's ssh reads. A test never touches the real one.
#[must_use]
pub fn path(root: &Path) -> PathBuf {
    if cfg!(test) {
        return root.join("boopis").join("places").join("os_known_hosts");
    }
    dirs::home_dir()
        .unwrap_or_default()
        .join(".ssh")
        .join("known_hosts")
}

fn name_of(s: &Server) -> String {
    if s.port == 22 {
        s.host.clone()
    } else {
        format!("[{}]:{}", s.host, s.port)
    }
}

fn unbase64(s: &str) -> Option<Vec<u8>> {
    let (mut out, mut acc, mut bits) = (Vec::new(), 0u32, 0u32);
    for c in s.trim_end_matches('=').bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        acc = (acc << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(u8::try_from((acc >> bits) & 0xFF).ok()?);
        }
    }
    Some(out)
}

fn names(field: &str, name: &str) -> bool {
    field.split(',').any(|p| {
        if let Some(rest) = p.strip_prefix("|1|") {
            let mut it = rest.split('|');
            let (Some(salt), Some(hash)) =
                (it.next().and_then(unbase64), it.next().and_then(unbase64))
            else {
                return false;
            };
            hmac::verify(
                &hmac::Key::new(hmac::HMAC_SHA1_FOR_LEGACY_USE_ONLY, &salt),
                name.as_bytes(),
                &hash,
            )
            .is_ok()
        } else {
            p.eq_ignore_ascii_case(name)
        }
    })
}

/// Add the keys `server` pinned to the file at `path`, those that are not there yet. Another line for the same server that is not
/// one of them is a changed key: nothing is written.
#[allow(clippy::missing_errors_doc)] // [`Seed`].
pub fn seed(path: &Path, server: &Server) -> Result<(), Seed> {
    let old = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(Seed::Io(e.to_string())),
    };
    let name = name_of(server);
    let mut have = Vec::new();
    for line in old.lines().map(str::trim).filter(|l| !l.starts_with('#')) {
        let mut f = line.split_whitespace();
        let first = f.next().unwrap_or_default();
        let marker = first.starts_with('@').then_some(first);
        let (Some(hosts), Some(kind), Some(blob)) = (
            if marker.is_some() {
                f.next()
            } else {
                Some(first)
            },
            f.next(),
            f.next(),
        ) else {
            continue;
        };
        if marker == Some("@cert-authority") || !names(hosts, &name) {
            continue;
        }
        let pinned = server
            .trusted
            .iter()
            .any(|k| k.kind == kind && k.blob == blob);
        if marker.is_some() || !pinned {
            return Err(Seed::Changed);
        }
        have.push((kind.to_owned(), blob.to_owned()));
    }
    let mut add = String::new();
    for k in server
        .trusted
        .iter()
        .filter(|k| !have.contains(&(k.kind.clone(), k.blob.clone())))
    {
        let _ = writeln!(add, "{name} {} {}", k.kind, k.blob);
    }
    if add.is_empty() {
        return Ok(());
    }
    let io = |e: std::io::Error| Seed::Io(e.to_string());
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(io)?;
    }
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(io)?;
    let lead = if old.is_empty() || old.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    std::io::Write::write_all(&mut file, format!("{lead}{add}").as_bytes()).map_err(io)
}
