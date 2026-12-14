//! The commands that carry a bot to a server and back (owner, 14 December 2026): everything that makes the bot goes over SSH, is
//! checked there, and only then is the bot here archived (so it can come back).

use std::path::Path;
use std::time::Duration;

use zeroize::Zeroizing;

use crate::commands::{AppState, bots_layout};
use crate::error::{Error, Result};
use crate::places::{Assignment, Record};
use crate::secrets::refs::{SecretRef, builtin_provider_env};

/// A conversation is waited for this long, asking every two seconds, before the move gives up.
const WAIT: Duration = Duration::from_mins(15);
const EVERY: Duration = Duration::from_secs(2);

/// A bot's name as the scripts take it.
fn plain(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '-' | '_'))
}

/// The keys of the bot as `NAME=value` lines: the ones its own `.env` holds, then the host's provider keys for the labs its
/// configuration names (the host's store wins). Nothing here is logged.
fn keys_of(state: &AppState, home: &Path) -> Zeroizing<Vec<u8>> {
    let mut lines: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    if let Ok(text) = std::fs::read_to_string(home.join(".env")) {
        for l in text.lines() {
            if let Some((k, v)) = l.split_once('=')
                && !k.trim().is_empty()
                && !k.trim_start().starts_with('#')
            {
                lines.insert(k.trim().to_owned(), v.to_owned());
            }
        }
    }
    let config = std::fs::read_to_string(home.join("config.yaml")).unwrap_or_default();
    for (_, way) in crate::providers::catalogue().ways() {
        let (Some(engine), true) = (
            way.engine.as_deref(),
            way.config == crate::providers::Config::Builtin,
        ) else {
            continue;
        };
        if !config.contains(engine) {
            continue;
        }
        let r = SecretRef::provider_key(engine);
        let (Some(var), Ok(Some(value))) = (
            builtin_provider_env(engine),
            state.secrets.get(&r.service(), &r.name),
        ) else {
            continue;
        };
        lines.insert(var, value);
    }
    let mut out = Zeroizing::new(Vec::new());
    for (k, v) in lines {
        out.extend_from_slice(format!("{k}={v}\n").as_bytes());
    }
    out
}

/// Wait until the bot has no conversation under way (the move would lose what it says meanwhile).
async fn wait_idle(state: &AppState, name: &str) -> Result<()> {
    let busy = || {
        state
            .local_api
            .feed()
            .presence()
            .iter()
            .any(|p| p.profile == name && p.state.busy())
    };
    let mut waited = Duration::ZERO;
    while busy() {
        if waited >= WAIT {
            return Err(Error::Bots(
                "hx.places.refused",
                "The bot is still busy.".to_owned(),
            ));
        }
        tokio::time::sleep(EVERY).await;
        waited += EVERY;
    }
    Ok(())
}

/// Move the bot `name` to the server `id`: after its conversation ends, send, check there, archive here; a failure leaves it as it was.
#[allow(clippy::missing_errors_doc)] // `hx.bots.exists` (the name is taken there), `hx.places.refused`, the archive's
pub async fn carry_bot(state: &AppState, root: &Path, name: &str, id: &str) -> Result<()> {
    if !plain(name) {
        return Err(Error::InvalidInput("That is not a bot's name.".to_owned()));
    }
    let layout = bots_layout(state);
    let home = layout.home(name)?;
    wait_idle(state, name).await?;
    let env = keys_of(state, &home);
    state.places.send_bot(root, id, name, &home, env).await?;
    state.bots.archive(root, name).await?;
    Record::update(root, |r| {
        r.bots.insert(
            name.to_owned(),
            Assignment {
                place: id.to_owned(),
                ..Assignment::default()
            },
        );
        Ok(())
    })
}

/// Bring the bot `name` home from the server `id`: restored here, its folder replaced by the server's, the server's copy then dropped.
#[allow(clippy::missing_errors_doc)] // `hx.bots.exists` (the name was taken here meanwhile), `hx.places.refused`
pub async fn bring_home(state: &AppState, root: &Path, name: &str, id: &str) -> Result<()> {
    if !plain(name) {
        return Err(Error::InvalidInput("That is not a bot's name.".to_owned()));
    }
    let tar = state.places.bring_bot(root, id, name).await?;
    state.bots.restore(root, name).await?;
    let home = bots_layout(state).home(name)?;
    let there = home.clone();
    let put = tokio::task::spawn_blocking(move || tar::Archive::new(tar.as_slice()).unpack(&there))
        .await
        .map_err(|e| crate::error::joined(&e))?;
    if let Err(e) = put {
        // restored but not refreshed: the archived copy it came from is what is here, and the server's copy stays
        return Err(Error::Io(e.to_string()));
    }
    state.places.drop_sent(root, id, name, true).await;
    Record::update(root, |r| {
        r.bots.insert(
            name.to_owned(),
            Assignment {
                place: crate::places::HERE.to_owned(),
                ..Assignment::default()
            },
        );
        Ok(())
    })
}

/// Put the bot `name` where `to` is: a server's bot comes home first, then goes on to a server or is placed here.
#[allow(clippy::missing_errors_doc)] // what `carry_bot` and `bring_home` say, and the placing's
pub async fn put_bot(state: &AppState, root: &Path, name: &str, to: &str) -> Result<()> {
    let record = Record::load(root);
    let at = record.bots.get(name).map(|a| a.place.clone());
    if let Some(from) = at.filter(|f| record.server(f).is_some()) {
        if from == to {
            return Ok(());
        }
        bring_home(state, root, name, &from).await?;
    }
    if record.server(to).is_some() {
        carry_bot(state, root, name, to).await
    } else {
        state.bots.set_place(&bots_layout(state), name, to).await
    }
}
