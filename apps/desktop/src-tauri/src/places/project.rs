//! A bot's one project folder of this computer, inside its container.

use std::path::Path;

use serde_json::Value;

use super::assign::unset_present;
use super::{CONTAINER, Places, Record, refused};
use crate::bots::{Engine, Layout};
use crate::error::{Error, Result};

/// The container path of a bot's one project folder, never under `/workspace` (the engine would then skip its own workspace).
pub const PROJECT_MOUNT: &str = "/project";

pub(super) async fn write_volume(engine: &dyn Engine, home: &Path, folder: &str) -> Result<()> {
    let list = serde_json::to_string(&[format!("{folder}:{PROJECT_MOUNT}")])
        .map_err(|e| Error::Io(e.to_string()))?;
    engine
        .config_set(home, "terminal.docker_volumes", &list)
        .await
}

/// A path without the `\\?\` prefix `canonicalize` gives on Windows (a network path keeps it and is refused).
pub(super) fn plain(path: &str) -> &str {
    match path.strip_prefix("\\\\?\\") {
        Some(rest) if !rest.starts_with("UNC\\") => rest,
        _ => path,
    }
}

/// `host:/project` has one colon of its own: a folder may carry none, except the one of a drive letter.
pub(super) fn colon_free(folder: &str) -> bool {
    let b = folder.as_bytes();
    let drive =
        b.len() >= 3 && b[1] == b':' && b[0].is_ascii_alphabetic() && matches!(b[2], b'\\' | b'/');
    !folder.is_empty()
        && !folder.chars().any(char::is_control)
        && !folder
            .get(if drive { 2 } else { 0 }..)
            .is_some_and(|f| f.contains(':'))
}

fn canon(path: &Path) -> Option<std::path::PathBuf> {
    let c = std::fs::canonicalize(path).ok()?;
    Some(std::path::PathBuf::from(plain(&c.to_string_lossy())))
}

/// Folders that are never given to a bot, wherever they sit: keys, cloud and cluster logins, the config folders and the
/// container runtime's own.
const SENSITIVE: [&str; 6] = [".ssh", ".aws", ".gnupg", ".config", ".kube", ".docker"];

/// Where the container runtime's socket lives.
const RUNTIME: [&str; 3] = ["/run", "/var/run", "/private/var/run"];

/// Check the folder a bot's container may see: real, not a root, the home or what holds it, nothing in or around `keep`, no
/// login, config or socket folder, and no `:`. Returns it as the engine is given it.
pub fn check_project(folder: &str, keep: &[&Path], home: Option<&Path>) -> Result<String> {
    let folder = folder.trim();
    if !colon_free(folder) {
        return Err(refused("That is not a folder boopis can give a bot."));
    }
    let path = crate::paths::expand(folder, home)
        .and_then(|p| canon(&p))
        .ok_or_else(|| refused("That folder is not on this computer."))?;
    if !path.is_dir() {
        return Err(refused("That is not a folder."));
    }
    let text = path.to_string_lossy().into_owned();
    if text.starts_with("\\\\") || !colon_free(&text) {
        return Err(refused("That is not a folder boopis can give a bot."));
    }
    let sensitive = |c: std::path::Component<'_>| {
        c.as_os_str()
            .to_str()
            .is_some_and(|s| SENSITIVE.contains(&s))
    };
    let own_home = home.and_then(canon);
    let kept = keep.iter().any(|k| {
        let k = canon(k).unwrap_or_else(|| k.to_path_buf());
        path.starts_with(&k) || k.starts_with(&path)
    });
    if path.parent().is_none()
        || own_home.as_deref().is_some_and(|h| h.starts_with(&path))
        || kept
        || path.components().any(sensitive)
        || RUNTIME.iter().any(|r| path.starts_with(r))
    {
        return Err(refused(
            "boopis keeps its own files there. Choose another folder.",
        ));
    }
    Ok(text)
}

impl Places {
    /// Give the bot `name` one project folder, or take it away (`None`): only a bot that works in a container has one.
    pub async fn set_project(
        &self,
        engine: &dyn Engine,
        layout: &Layout,
        name: &str,
        folder: Option<&str>,
        account_home: Option<&Path>,
        data_dir: &Path,
    ) -> Result<Value> {
        let home = layout.home(name)?;
        let record = Record::load(&layout.root);
        let was = record.bots.get(name).cloned().unwrap_or_default();
        if was.place != CONTAINER {
            return Err(refused(
                "A bot has a folder of yours only on This computer.",
            ));
        }
        let project = match folder {
            Some(f) => Some(check_project(
                f,
                &[layout.root.as_path(), data_dir],
                account_home,
            )?),
            None => None,
        };
        // the record first, so a failed engine write is rolled back rather than left unrecorded
        let keep = |p: Option<String>| {
            Record::update(&layout.root, |r| {
                if let Some(a) = r.bots.get_mut(name) {
                    a.project = p;
                }
                Ok(())
            })
        };
        keep(project.clone())?;
        let wrote = match &project {
            Some(f) => write_volume(engine, &home, f).await,
            None => unset_present(engine, &home, &["terminal.docker_volumes"]).await,
        };
        if let Err(e) = wrote {
            let _ = keep(was.project);
            return Err(e);
        }
        Ok(self.bot_state(&layout.root, name).await)
    }
}
