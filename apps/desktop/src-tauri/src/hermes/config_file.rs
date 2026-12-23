//! A home's `config.yaml` read as the file says (read only; the engine owns it). `hermes config get` answers with the engine's
//! own default for a key nobody set, so whether a key is set at all is read here, never asked of the engine.

use std::path::Path;

use crate::error::{Error, Result};

/// The value at the dotted `key` of a configuration's text, `None` when it does not set it (`Config` when it is not YAML).
pub(crate) fn get_in(text: &str, key: &str) -> Result<Option<serde_norway::Value>> {
    let root: serde_norway::Value = serde_norway::from_str(text)
        .map_err(|e| Error::Config(format!("config.yaml is not readable: {e}")))?;
    let mut at = &root;
    for part in key.split('.') {
        match at.get(part) {
            Some(v) => at = v,
            None => return Ok(None),
        }
    }
    Ok((!at.is_null()).then(|| at.clone()))
}

/// The value at `key` in the `config.yaml` of `home`; a home with no file sets nothing (`Io` when it cannot be read).
pub(crate) fn get(home: &Path, key: &str) -> Result<Option<serde_norway::Value>> {
    let path = home.join("config.yaml");
    match std::fs::read_to_string(&path) {
        Ok(text) => get_in(&text, key),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(Error::Io(format!("{}: {e}", path.display()))),
    }
}

const YAML_1_1_ONLY: [&str; 6] = ["yes", "no", "on", "off", "y", "n"];

fn reads_the_same_in_yaml_1_1(text: &str) -> bool {
    !text.lines().any(|line| {
        let line = line.split(" #").next().unwrap_or(line).trim_end();
        let value = line
            .rsplit_once(": ")
            .map_or_else(|| line.trim_start().trim_start_matches("- "), |(_, v)| v)
            .trim();
        YAML_1_1_ONLY.iter().any(|w| value.eq_ignore_ascii_case(w))
    })
}

pub(crate) fn tree_of(text: &str) -> Option<serde_json::Value> {
    if !reads_the_same_in_yaml_1_1(text) {
        return None;
    }
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut root: serde_norway::Value = serde_norway::from_str(text).ok()?;
    root.apply_merge().ok()?;
    serde_json::to_value(root)
        .ok()
        .filter(|v| v.is_object() || v.is_null())
}

pub(crate) fn tree(home: &Path) -> Result<Option<serde_json::Value>> {
    let path = home.join("config.yaml");
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(tree_of(&text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Some(serde_json::Value::Null)),
        Err(e) => Err(Error::Io(format!("{}: {e}", path.display()))),
    }
}

pub(crate) fn at<'a>(tree: &'a serde_json::Value, key: &str) -> Option<&'a serde_json::Value> {
    key.split('.')
        .try_fold(tree, |at, part| at.get(part))
        .filter(|v| !v.is_null())
}

/// Whether the `config.yaml` of `home` sets `key` (an engine default is not a value the file sets); errors as [`get`].
pub(crate) fn sets(home: &Path, key: &str) -> Result<bool> {
    Ok(get(home, key)?.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_set_only_where_the_file_has_it() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(
            !sets(tmp.path(), "terminal.docker_volumes").unwrap(),
            "no file"
        );
        std::fs::write(
            tmp.path().join("config.yaml"),
            "terminal:\n  backend: docker\n  docker_image: x\ngoals:\n  max_turns: 7\n",
        )
        .unwrap();
        assert!(sets(tmp.path(), "terminal.docker_image").unwrap());
        assert!(!sets(tmp.path(), "terminal.docker_volumes").unwrap());
        assert!(!sets(tmp.path(), "nothing.here").unwrap());
        assert_eq!(
            get(tmp.path(), "goals.max_turns").unwrap(),
            Some(serde_norway::Value::from(7))
        );
        std::fs::write(tmp.path().join("config.yaml"), "terminal: [\n").unwrap();
        assert!(sets(tmp.path(), "terminal.backend").is_err());
    }
}
