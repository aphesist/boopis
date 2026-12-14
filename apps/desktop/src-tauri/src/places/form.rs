//! What a new server needs, checked, and the id its name gets.

use std::path::Path;

use serde::Deserialize;
use specta::Type;

use super::Server;
use crate::error::{Error, Result};

/// What a new server needs: the person's form.
#[derive(Debug, Clone, Default, Deserialize, Type)]
pub struct NewServer {
    /// Its name.
    pub name: String,
    /// Its host name or address.
    pub host: String,
    /// Its SSH port (22 when none).
    pub port: Option<u16>,
    /// The user bots log in as.
    pub user: String,
    /// A key file the person points to; none: boopis makes one.
    pub key_path: Option<String>,
    /// The folder bots work in there (`~` when none).
    pub folder: Option<String>,
    /// The fingerprint of the host key the person confirmed (`SHA256:...`): the server must still show it, and it is trusted.
    #[serde(default)]
    pub fingerprint: Option<String>,
    /// Use the key `new_key` made (its public half was shown), not a new one.
    #[serde(default)]
    pub pending_key: bool,
}

/// An address the person typed, as a host and a port: `host` or `host:port`.
#[allow(clippy::missing_errors_doc)] // `InvalidInput`: "That host is not a name or an address."
pub fn split_address(address: &str) -> Result<(String, Option<u16>)> {
    let a = address.trim();
    let (host, port) = match a.rsplit_once(':') {
        Some((h, p))
            if !h.contains(':') && !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()) =>
        {
            (h, Some(p.parse::<u16>().ok().filter(|p| *p != 0)))
        }
        _ => (a, None),
    };
    let ok = plain(host, 253, |c| {
        c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')
    });
    match (ok, port) {
        (true, Some(None)) | (false, _) => Err(Error::InvalidInput(
            "That host is not a name or an address.".to_owned(),
        )),
        (true, Some(Some(p))) => Ok((host.to_owned(), Some(p))),
        (true, None) => Ok((host.to_owned(), None)),
    }
}

fn plain(s: &str, max: usize, ok: impl Fn(char) -> bool) -> bool {
    !s.is_empty() && s.len() <= max && !s.starts_with('-') && s.chars().all(ok)
}

/// Check the form: a name, a host and a user that cannot become an option of `ssh`, a port, a key path, a folder.
#[allow(clippy::missing_errors_doc)] // `hx.invalid_params`, in one short line
pub fn check_new(new: &NewServer) -> Result<()> {
    let bad = |m: &str| Err(Error::InvalidInput(m.to_owned()));
    let name = new.name.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
        return bad("A name is a short line.");
    }
    if !plain(new.host.trim(), 253, |c| {
        c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':' | '_')
    }) {
        return bad("That host is not a name or an address.");
    }
    if !plain(new.user.trim(), 32, |c| {
        c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-')
    }) {
        return bad("That user name cannot log in.");
    }
    if new.port == Some(0) {
        return bad("A port is 1 to 65535.");
    }
    if let Some(p) = &new.key_path {
        let path = Path::new(p.trim());
        if !path.is_absolute() || p.chars().any(char::is_control) || !path.is_file() {
            return bad("That key file is not on this computer.");
        }
    }
    if let Some(f) = &new.folder {
        let f = f.trim();
        if !(f.starts_with('~') || f.starts_with('/'))
            || f.len() > 1024
            || f.chars().any(char::is_control)
        {
            return bad("A folder there starts with / or ~.");
        }
    }
    Ok(())
}

/// The id a name gets: `server-<slug>`, made unique against `taken`.
#[must_use]
pub fn id_for(name: &str, taken: &[Server]) -> String {
    let mut slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    slug = slug
        .split('-')
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if slug.is_empty() {
        slug = "server".into();
    }
    slug.truncate(24);
    let base = format!("server-{slug}");
    let mut id = base.clone();
    let mut n = 2;
    while taken.iter().any(|s| s.id == id) {
        id = format!("{base}-{n}");
        n += 1;
    }
    id
}
