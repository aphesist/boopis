//! The bots a team's apply began to make and has not finished (`<root>/boopis/making.json`): marked before the engine makes
//! the profile, cleared when the bot has all its plan gave it. A marked bot is half-made: a retry finishes it, the roster says so.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};

/// One change at a time in this process; across processes the file is replaced whole, by rename.
static WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn file(root: &Path) -> PathBuf {
    root.join("boopis").join("making.json")
}

/// The half-made bots of the engine root `root`; none when the file is missing or unreadable.
#[must_use]
pub fn list(root: &Path) -> BTreeSet<String> {
    std::fs::read_to_string(file(root))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

/// Whether `name` is half-made.
#[must_use]
pub fn is(root: &Path, name: &str) -> bool {
    list(root).contains(name)
}

fn change(root: &Path, f: impl FnOnce(&mut BTreeSet<String>)) -> Result<()> {
    let _one = WRITE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let mut all = list(root);
    let before = all.clone();
    f(&mut all);
    if all == before {
        return Ok(());
    }
    let path = file(root);
    let io = |e: std::io::Error| Error::Io(format!("{}: {e}", path.display()));
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(io)?;
    }
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string(&all).map_err(|e| Error::Io(e.to_string()))?;
    std::fs::write(&tmp, text).map_err(io)?;
    std::fs::rename(&tmp, &path).map_err(io)
}

/// `name` is being made from now on (`Io` when the file cannot be written).
pub(crate) fn mark(root: &Path, name: &str) -> Result<()> {
    change(root, |all| {
        all.insert(name.to_owned());
    })
}

/// `name` is made, or gone: it is no longer half-made (`Io` when the file cannot be written).
pub(crate) fn clear(root: &Path, name: &str) -> Result<()> {
    change(root, |all| {
        all.remove(name);
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bot_is_half_made_from_its_mark_to_its_clear() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(!is(tmp.path(), "kai"));
        mark(tmp.path(), "kai").unwrap();
        mark(tmp.path(), "lia").unwrap();
        assert!(is(tmp.path(), "kai"));
        clear(tmp.path(), "kai").unwrap();
        assert_eq!(list(tmp.path()).into_iter().collect::<Vec<_>>(), ["lia"]);
        clear(tmp.path(), "nobody").unwrap();
    }
}
