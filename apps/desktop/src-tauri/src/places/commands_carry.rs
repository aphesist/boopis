//! The commands that carry a bot to a server and back (owner, 14 December 2026): everything that makes the bot goes over SSH, is
//! checked there, and only then is the bot here archived (so it can come back).

use std::path::Path;
use std::time::Duration;

use zeroize::Zeroizing;

use crate::commands::{AppState, bots_layout};
use crate::error::{Error, Result};
use crate::places::carry::{cwd_of, providers_of};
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

/// The keys of the bot as `NAME=value` lines: the ones its own `.env` holds, then the host's provider keys for the providers its
/// configuration names exactly ([`providers_of`]; the host's store wins). Nothing here is logged.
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
    let named = providers_of(&config);
    for (_, way) in crate::providers::catalogue().ways() {
        let (Some(engine), true) = (
            way.engine.as_deref(),
            way.config == crate::providers::Config::Builtin,
        ) else {
            continue;
        };
        if !named.contains(engine) {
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

/// Wait until `busy` says no: asked every `every`, for `wait` at most. A `busy` that cannot tell refuses (the move would lose
/// what the bot says meanwhile, so it fails closed).
pub async fn wait_quiet<F, Fut>(mut busy: F, wait: Duration, every: Duration) -> Result<()>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<bool>>,
{
    let mut waited = Duration::ZERO;
    while busy().await? {
        if waited >= wait {
            return Err(Error::Bots(
                "hx.places.refused",
                "The bot is still busy.".to_owned(),
            ));
        }
        tokio::time::sleep(every).await;
        waited += every;
    }
    Ok(())
}

/// Whether an engine's `session.active_list` answer has a turn under way: each row's `status` is `idle`, or `working`,
/// `waiting` or `starting` (both of the engine's listings [V v0.23.2]). A row without one, or another word, cannot tell: `None`.
#[must_use]
pub fn running_in(list: &serde_json::Value) -> Option<bool> {
    let rows = list.get("sessions")?.as_array()?;
    let mut busy = false;
    for r in rows {
        match r.get("status").and_then(serde_json::Value::as_str)? {
            "idle" => {}
            "working" | "waiting" | "starting" => busy = true,
            _ => return None,
        }
    }
    Some(busy)
}

/// Whether the bot `name` here has a conversation under way.
fn busy_here(state: &AppState, name: &str) -> bool {
    state
        .local_api
        .feed()
        .presence()
        .iter()
        .any(|p| p.profile == name && p.state.busy())
}

/// Whether the bot `name` that the server `id` runs has a conversation under way, asked of the server's engine; fails closed.
async fn busy_there(state: &AppState, id: &str, name: &str) -> Result<bool> {
    let ask = Duration::from_secs(30);
    let (_, hub) = state.hubs.hub_for(Some(&format!("{id}/{name}")))?;
    hub.ensure_ready(ask).await?;
    let list = hub
        .request("session.active_list", serde_json::json!({}), ask)
        .await?;
    running_in(&list)
        .ok_or_else(|| Error::Bots("hx.places.refused", "The bot is still busy.".to_owned()))
}

/// Whether `id` is a server whose own engine runs the bots (one boopis set up or joined). Only such a server takes a bot whole;
/// a computer of yours, and every other place, runs the bot's tools for the engine here.
#[must_use]
pub fn runs_bots(record: &Record, id: &str) -> bool {
    record.server(id).is_some_and(|s| s.set_up.is_some())
}

/// What putting a bot on a place takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Route {
    /// It is there already.
    Stay,
    /// Written into its configuration here (`set_place`).
    Place,
    /// Sent whole to a server that runs bots.
    Carry,
    /// Brought home from the server `from`, then placed here.
    Home(String),
    /// Brought home from the server `from`, then sent whole to another.
    HomeThenCarry(String),
}

/// The route of the bot `name` to `to`, by the record.
#[must_use]
pub fn route(record: &Record, name: &str, to: &str) -> Route {
    let from = record
        .bots
        .get(name)
        .map(|a| a.place.clone())
        .filter(|f| runs_bots(record, f));
    match (from, runs_bots(record, to)) {
        (Some(f), _) if f == to => Route::Stay,
        (Some(f), true) => Route::HomeThenCarry(f),
        (Some(f), false) => Route::Home(f),
        (None, true) => Route::Carry,
        (None, false) => Route::Place,
    }
}

/// Move the bot `name` to the server `id`: after its conversation ends, send, check there, archive here; a failure leaves it as it was.
/// Its working folder and project folder here stay in the record, to be given back when it comes home.
#[allow(clippy::missing_errors_doc)] // `hx.bots.exists` (the name is taken there), `hx.places.refused`, the archive's
pub async fn carry_bot(state: &AppState, root: &Path, name: &str, id: &str) -> Result<()> {
    if !plain(name) {
        return Err(Error::InvalidInput("That is not a bot's name.".to_owned()));
    }
    let layout = bots_layout(state);
    let home = layout.home(name)?;
    wait_quiet(
        || std::future::ready(Ok(busy_here(state, name))),
        WAIT,
        EVERY,
    )
    .await?;
    let was = Record::load(root)
        .bots
        .get(name)
        .cloned()
        .unwrap_or_default();
    let config = std::fs::read_to_string(home.join("config.yaml")).unwrap_or_default();
    let env = keys_of(state, &home);
    state.places.send_bot(root, id, name, &home, env).await?;
    let archived = match state.bots.archive(root, name).await {
        Ok(a) => a,
        // still here, not archived: the copy sent goes, so the bot never runs in two places and a try again is not refused
        Err(e) if layout.home(name).is_ok() => {
            if !state.places.drop_sent(root, id, name, true).await {
                return Err(Error::Bots(
                    "hx.places.refused",
                    "The bot is still here, and its copy on the server could not be taken away."
                        .to_owned(),
                ));
            }
            return Err(e);
        }
        // archived, and a later step of the archive failed: it went, so it is recorded as on the server
        Err(e) => {
            tracing::warn!(bot = %name, error = %e, "the bot was archived but the archive did not finish");
            crate::bots::engine::archived_as(&serde_json::Value::Null, name)
        }
    };
    Record::update(root, |r| {
        r.bots
            .insert(name.to_owned(), carried(&was, &config, id, archived));
        Ok(())
    })
}

/// The record of a bot sent to the server `id`: where it was keeps its project folder, and its working folder here (the one
/// kept from an earlier place elsewhere, else its configuration's) comes back with it.
#[must_use]
pub fn carried(was: &Assignment, config: &str, id: &str, archived: String) -> Assignment {
    let was_away = !was.place.is_empty()
        && was.place != crate::places::HERE
        && was.place != crate::places::CONTAINER;
    Assignment {
        place: id.to_owned(),
        local_cwd: if was_away {
            was.local_cwd.clone()
        } else {
            cwd_of(config)
        },
        follows_default: false,
        project: was.project.clone(),
        archived: Some(archived),
        landed: false,
        waiting: None,
        move_failed: None,
    }
}

/// Bring the bot `name` home from the server `id` once its conversation there ends: restored here (once), refreshed from the
/// server's copy, placed on `landing` with its folders given back, and only then the server's copy dropped.
#[allow(clippy::missing_errors_doc)] // `hx.bots.exists` (the name was taken here meanwhile), `hx.places.refused`
pub async fn bring_home(
    state: &AppState,
    root: &Path,
    name: &str,
    id: &str,
    landing: &str,
) -> Result<()> {
    if !plain(name) {
        return Err(Error::InvalidInput("That is not a bot's name.".to_owned()));
    }
    let was = Record::load(root)
        .bots
        .get(name)
        .cloned()
        .unwrap_or_default();
    wait_quiet(|| busy_there(state, id, name), WAIT, EVERY).await?;
    let tar = state.places.bring_bot(root, id, name).await?;
    restore_once(root, name, &was, async |archived: String| {
        state.bots.restore(root, &archived).await
    })
    .await?;
    let there = bots_layout(state).home(name)?;
    let put = tokio::task::spawn_blocking(move || tar::Archive::new(tar.as_slice()).unpack(&there))
        .await
        .map_err(|e| crate::error::joined(&e))?;
    // not refreshed: the server's copy stays, and a try again brings it again
    put.map_err(|e| Error::Io(e.to_string()))?;
    state
        .bots
        .set_place(&bots_layout(state), name, landing)
        .await?;
    // home and placed: a copy the server keeps is only told to Diagnostics (a later move there is refused until it goes)
    state.places.drop_sent(root, id, name, true).await;
    Ok(())
}

/// Put the bot `name` where `to` is: a server that runs bots takes it whole; a bot such a server runs comes home first.
#[allow(clippy::missing_errors_doc)] // what `carry_bot` and `bring_home` say, and the placing's
pub async fn put_bot(state: &AppState, root: &Path, name: &str, to: &str) -> Result<()> {
    match route(&Record::load(root), name, to) {
        Route::Stay => Ok(()),
        Route::Place => state.bots.set_place(&bots_layout(state), name, to).await,
        Route::Carry => carry_bot(state, root, name, to).await,
        Route::Home(from) => bring_home(state, root, name, &from, to).await,
        Route::HomeThenCarry(from) => {
            bring_home(state, root, name, &from, crate::places::HERE).await?;
            carry_bot(state, root, name, to).await
        }
    }
}

/// The bots `names` that work on the place `id` work on this computer again, before it is removed: a server that runs them
/// brings each home whole; any other place is only written out of their configuration.
#[allow(clippy::missing_errors_doc)] // the first bot's that could not come home; those before it are home
pub async fn all_home(state: &AppState, root: &Path, id: &str, names: &[String]) -> Result<()> {
    let whole = runs_bots(&Record::load(root), id);
    for name in names {
        if whole {
            bring_home(state, root, name, id, crate::places::HERE).await?;
        } else {
            let layout = bots_layout(state);
            state
                .bots
                .set_place(&layout, name, crate::places::HERE)
                .await?;
        }
    }
    Ok(())
}

/// Restore the archived copy of `name` here unless an earlier try did (`landed`), and mark it so at once: the archived name is gone
/// after a restore, so a try again after a later step failed must not restore again.
#[allow(clippy::missing_errors_doc)] // what `restore` says; the record's
pub async fn restore_once(
    root: &Path,
    name: &str,
    was: &Assignment,
    restore: impl AsyncFnOnce(String) -> Result<()>,
) -> Result<()> {
    if was.landed {
        return Ok(());
    }
    let archived = was
        .archived
        .clone()
        .unwrap_or_else(|| format!("{}{name}", crate::bots::ARCHIVE_PREFIX));
    restore(archived).await?;
    Record::update(root, |r| {
        if let Some(a) = r.bots.get_mut(name) {
            a.archived = None;
            a.landed = true;
        }
        Ok(())
    })
}
