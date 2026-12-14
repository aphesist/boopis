//! The restricted authorized key: `restrict` turns off a terminal, forwarding, the agent and rc files. [V v0.23.2] the engine's
//! SSH backend needs none (`ssh`, `scp`, `tar` over `ControlMaster`; no `-t`, `-L` or `-A`: `tools/environments/ssh.py`).

use std::fmt::Write as _;
use std::io;
use std::path::Path;

use ring::digest;

/// The options of every line boopis writes.
pub const OPTIONS: &str = "restrict";
/// What marks a line as boopis's, before the tag.
pub const MARK: &str = "boopis:";

/// A short name for a key, from its blob: what the line carries so that it can be found again.
#[must_use]
pub fn tag_of(blob: &str) -> String {
    let d = digest::digest(&digest::SHA256, blob.as_bytes());
    d.as_ref().iter().take(8).fold(String::new(), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// The line for one key.
#[must_use]
pub fn line(kind: &str, blob: &str) -> String {
    format!("{OPTIONS} {kind} {blob} {MARK}{}", tag_of(blob))
}

/// `text` with the line of the key `tag` taken out; every other line stays as it was.
#[must_use]
pub fn remove(text: &str, tag: &str) -> String {
    let end = format!(" {MARK}{tag}");
    text.lines()
        .filter(|l| !l.trim_end().ends_with(&end))
        .fold(String::new(), |mut out, l| {
            out.push_str(l);
            out.push('\n');
            out
        })
}

/// Whether `text` has the line of the key `tag`.
#[must_use]
pub fn has(text: &str, tag: &str) -> bool {
    let end = format!(" {MARK}{tag}");
    text.lines().any(|l| l.trim_end().ends_with(&end))
}

/// `text` with the line of this key added (once).
#[must_use]
pub fn add(text: &str, kind: &str, blob: &str) -> String {
    let mut out = remove(text, &tag_of(blob));
    out.push_str(&line(kind, blob));
    out.push('\n');
    out
}

/// `text` without any line boopis wrote.
#[must_use]
pub fn remove_all(text: &str) -> String {
    text.lines()
        .filter(|l| !l.contains(&format!(" {MARK}")))
        .fold(String::new(), |mut out, l| {
            out.push_str(l);
            out.push('\n');
            out
        })
}

/// The authorized keys at `path`: empty when there is no file, `None` when it cannot be read.
#[must_use]
pub fn read(path: &Path) -> Option<String> {
    match std::fs::read_to_string(path) {
        Ok(t) => Some(t),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Some(String::new()),
        Err(_) => None,
    }
}

/// Change the file at `path` (made, with its folder, when it is not there) with `edit`, keeping it the owner's alone.
#[allow(clippy::missing_errors_doc)] // The file could not be read or written.
pub fn edit(path: &Path, change: impl FnOnce(&str) -> String) -> io::Result<()> {
    let old = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e),
    };
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
        }
    }
    boopis_hostops::write_private(path, change(&old).as_bytes())
        .map_err(|r| io::Error::other(r.message))
}
