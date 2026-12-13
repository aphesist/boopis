//! A bot's one project folder of this computer, inside its container.

use std::path::Path;

use serde_json::Value;

use super::{CONTAINER, Places, Record, refused, unset_present};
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

/// Check the folder a bot's container may see: there, not the person's home, nothing that holds or sits in the engine's root
/// or their `.ssh`, `.aws` or `.gnupg`, and no `:` (the `host:/project` separator). Returns it as the engine is given it.
pub fn check_project(folder: &str, root: &Path, home: Option<&Path>) -> Result<String> {
    let folder = folder.trim();
    let drive = folder.len() >= 3
        && folder.as_bytes()[1] == b':'
        && folder.as_bytes()[0].is_ascii_alphabetic()
        && matches!(folder.as_bytes()[2], b'\\' | b'/');
    if folder.is_empty()
        || folder.chars().any(char::is_control)
        || folder
            .get(if drive { 2 } else { 0 }..)
            .is_some_and(|f| f.contains(':'))
    {
        return Err(refused("That is not a folder boopis can give a bot."));
    }
    let path = std::fs::canonicalize(folder)
        .map_err(|_| refused("That folder is not on this computer."))?;
    if !path.is_dir() {
        return Err(refused("That is not a folder."));
    }
    let engine_root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let own_home = home.and_then(|h| std::fs::canonicalize(h).ok());
    let secret = |c: std::path::Component<'_>| {
        matches!(c.as_os_str().to_str(), Some(".ssh" | ".aws" | ".gnupg"))
    };
    if path.parent().is_none()
        || own_home.as_deref() == Some(path.as_path())
        || path.starts_with(&engine_root)
        || engine_root.starts_with(&path)
        || path.components().any(secret)
    {
        return Err(refused(
            "boopis keeps its own files there. Choose another folder.",
        ));
    }
    Ok(path.to_string_lossy().into_owned())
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
    ) -> Result<Value> {
        let home = layout.home(name)?;
        let record = Record::load(&layout.root);
        let was = record.bots.get(name).cloned().unwrap_or_default();
        if was.place != CONTAINER {
            return Err(refused(
                "A bot has a folder of yours only on This computer.",
            ));
        }
        let project = if let Some(f) = folder {
            let f = check_project(f, &layout.root, account_home)?;
            write_volume(engine, &home, &f).await?;
            Some(f)
        } else {
            unset_present(engine, &home, &["terminal.docker_volumes"]).await?;
            None
        };
        Record::update(&layout.root, |r| {
            if let Some(a) = r.bots.get_mut(name) {
                a.project = project;
            }
            Ok(())
        })?;
        Ok(self.bot_state(&layout.root, name).await)
    }
}
