//! Moving a bot to a place: the place's keys written into the bot's own configuration through the engine's `config set`.

use serde_json::Value;

use super::project::write_volume;
use super::{
    Assignment, CONTAINER, HERE, IMAGE, Record, SSH_KEYS, not_found, oshosts, refused, ssh,
};
use crate::bots::{Engine, Layout};
use crate::error::{Error, Result};

fn text(v: &Value) -> Option<String> {
    v.as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !matches!(*s, "." | "auto" | "cwd"))
        .map(str::to_owned)
}

/// Write the place `target` into the bot's own configuration (the keys of [`KEYS`]) and record it; the caller checks the place.
/// Leaving a server gives back the bot's working folder; a project folder kept in the record comes back with the container. It applies from the bot's next new conversation.
#[allow(clippy::missing_errors_doc)] // `hx.places.not_found` for a place that is not there; the engine's, when a key cannot be wr
pub async fn assign(engine: &dyn Engine, layout: &Layout, name: &str, target: &str) -> Result<()> {
    let home = layout.home(name)?;
    let record = Record::load(&layout.root);
    let server = if target == HERE || target == CONTAINER {
        None
    } else {
        Some(record.server(target).cloned().ok_or_else(not_found)?)
    };
    let was = record.bots.get(name).cloned().unwrap_or_default();
    // the folder stays in the record through a move away from the container (no new copy is written)
    let project = was.project.clone();
    let was_server = record.server(&was.place).is_some();
    let mut local_cwd = was.local_cwd.clone();
    if let Some(s) = &server {
        if !was_server {
            local_cwd = engine
                .config_get(&home, "terminal.cwd")
                .await?
                .as_ref()
                .and_then(text);
        }
        // the engine's ssh trusts a first key it meets: the pinned ones go where it reads them first
        oshosts::seed(&oshosts::path(&layout.root), s).map_err(|e| match e {
            oshosts::Seed::Changed => refused(ssh::CHANGED),
            oshosts::Seed::Io(m) => Error::Io(m),
        })?;
        engine.config_set(&home, "terminal.backend", "ssh").await?;
        engine
            .config_set(&home, "terminal.ssh_host", &s.host)
            .await?;
        engine
            .config_set(&home, "terminal.ssh_user", &s.user)
            .await?;
        engine
            .config_set(&home, "terminal.ssh_port", &s.port.to_string())
            .await?;
        engine
            .config_set(&home, "terminal.ssh_key", s.key.path())
            .await?;
        engine.config_set(&home, "terminal.cwd", &s.folder).await?;
        unset_present(
            engine,
            &home,
            &["terminal.docker_image", "terminal.docker_volumes"],
        )
        .await?;
    } else {
        if was_server {
            match &local_cwd {
                Some(c) => engine.config_set(&home, "terminal.cwd", c).await?,
                None => unset_present(engine, &home, &["terminal.cwd"]).await?,
            }
            local_cwd = None;
        }
        unset_present(engine, &home, SSH_KEYS).await?;
        if target == CONTAINER {
            engine
                .config_set(&home, "terminal.backend", "docker")
                .await?;
            engine
                .config_set(&home, "terminal.docker_image", IMAGE)
                .await?;
            // its one project folder is given back when it returns to a container
            match &project {
                Some(p) => write_volume(engine, &home, p).await?,
                None => unset_present(engine, &home, &["terminal.docker_volumes"]).await?,
            }
        } else {
            engine
                .config_set(&home, "terminal.backend", "local")
                .await?;
            unset_present(
                engine,
                &home,
                &["terminal.docker_image", "terminal.docker_volumes"],
            )
            .await?;
        }
    }

    Record::update(&layout.root, |r| {
        r.bots.insert(
            name.to_owned(),
            Assignment {
                place: target.to_owned(),
                local_cwd,
                follows_default: false,
                project,
                ..Assignment::default()
            },
        );
        Ok(())
    })
}

/// Unset each of `keys` the bot's own `config.yaml` sets. Presence is read from the file: the engine answers its own default for
/// a key nobody set, and refuses to unset one ("Config key not set").
pub(super) async fn unset_present(
    engine: &dyn Engine,
    home: &std::path::Path,
    keys: &[&str],
) -> Result<()> {
    for key in keys {
        if crate::hermes::config_file::sets(home, key)? {
            engine.config_unset(home, key).await?;
        }
    }
    Ok(())
}
