//! The commands of where bots work that came with This computer's containers (spec `docs/specs/bots-computer.md`, phase 1).

use crate::gateway::Hub;
use std::sync::Arc;

use tauri::State;

use crate::commands::{AppState, Json, bots_layout};
use crate::error::HostError;
use crate::places::screen::control::{Control, OverHub};
use crate::places::screen::{ScreenEvent, Sink, Stays};

/// Make `place` where new bots work; it moves no bot that works somewhere already. Returns the places.
#[tauri::command]
#[specta::specta]
pub async fn places_set_default(
    state: State<'_, AppState>,
    place: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    state.places.set_default(&root, &place).await?;
    Ok(Json(serde_json::Value::Array(
        state.places.list(&root).await,
    )))
}

/// The names of the bots that work on `place` now, a bot the record does not list counting as on this computer. A change of
/// the default asks about them.
#[tauri::command]
#[specta::specta]
pub async fn places_bots_on(
    state: State<'_, AppState>,
    place: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let names = bots_layout(&state).bots();
    Ok(Json(serde_json::json!(crate::places::bots_on(
        &crate::places::Record::load(&root),
        &names,
        &place
    ))))
}

/// Move the bots that work on `from` to `to`, each from its next conversation (one already running is not cut). A bot that cannot
/// move stays where it is and is kept for Diagnostics, as all of them are when `to` cannot take bots now. Returns `{moved, left}`.
#[tauri::command]
#[specta::specta]
pub async fn places_move_bots(
    state: State<'_, AppState>,
    from: String,
    to: String,
) -> std::result::Result<Json, HostError> {
    crate::places::check_move(&from, &to)?;
    let root = state.supervisor.environment().hermes_root();
    let layout = bots_layout(&state);
    let record = crate::places::Record::load(&root);
    let mut names = crate::places::bots_on(&record, &layout.bots(), &from);
    if record.server(&from).is_some() {
        // a bot a server runs is archived here, so it is not among the folders: the record lists it
        let more: Vec<String> = record
            .bots_on(&from)
            .into_iter()
            .filter(|n| !names.contains(n))
            .collect();
        names.extend(more);
    }
    let follows: std::collections::BTreeSet<String> = names
        .iter()
        .filter(|n| record.bots.get(*n).is_none_or(|a| a.follows_default))
        .cloned()
        .collect();
    let ready = state.places.ready_for(&root, &to).await;
    let done = crate::places::move_all(&names, ready, &to, |name| {
        let (root, to, from) = (&root, &to, &from);
        let state = &*state;
        let follow = follows.contains(&name);
        async move {
            // read again: a bot moved by someone else since the list was made is not moved a second time
            if !crate::places::still_on(root, &name, from) {
                return Ok(false);
            }
            super::commands_carry::put_bot(state, root, &name, to).await?;
            // the bot has moved; a failure to mark it as following the default does not undo that
            if follow && let Err(e) = crate::places::follow(root, &name) {
                tracing::warn!(bot = %name, error = %e, "a bot moved but could not be marked as following the default");
            }
            Ok(true)
        }
    })
    .await;
    Ok(Json(
        serde_json::json!({"moved": done.moved, "left": done.left}),
    ))
}

/// Install a container runtime when none answers (the system asks for the password); `place-changed-event` for `container`
/// follows with `installing`, then `ready`, `stopped`, `restart`, `install_failed` or `manual`. Returns the places.
#[tauri::command]
#[specta::specta]
pub async fn place_install_runtime(
    state: State<'_, AppState>,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    state.places.install_runtime().await?;
    Ok(Json(serde_json::Value::Array(
        state.places.list(&root).await,
    )))
}

/// Look again for a container runtime (after the person installed one, started it or restarted). Returns the places.
#[tauri::command]
#[specta::specta]
pub async fn place_check_runtime(
    state: State<'_, AppState>,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    state.places.check_runtime(&root).await;
    Ok(Json(serde_json::Value::Array(
        state.places.list(&root).await,
    )))
}

/// The lent computers on this network now: `[{name, address, port}]`, after a few seconds of listening.
#[tauri::command]
#[specta::specta]
pub async fn place_discover(state: State<'_, AppState>) -> std::result::Result<Json, HostError> {
    Ok(Json(serde_json::Value::Array(
        state.places.discover().await,
    )))
}

/// Pair with a lent computer, at `address` or the one found on the network, under `name` when the person gave one: `start` runs it
/// until it ends and returns its place; `state` (`{step, code}`), `yes` and `no` (the codes match or not), `cancel` answer at once.
#[tauri::command]
#[specta::specta]
pub async fn place_pair(
    state: State<'_, AppState>,
    action: String,
    address: Option<String>,
    name: Option<String>,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let pairing = state.places.pairing();
    Ok(Json(match action.as_str() {
        "start" => {
            state
                .places
                .pair(&root, address.as_deref(), name.as_deref())
                .await?
        }
        "yes" | "no" => {
            pairing.answer(action == "yes");
            pairing.state()
        }
        "cancel" => {
            pairing.cancel();
            pairing.state()
        }
        _ => pairing.state(),
    }))
}

/// This computer's lend screen: `open`, `state`, `yes` and `no` (to the attempt that shows `code`), `close`, `off` (every key out).
/// Returns `{on, open, code, peer, ended, paired, ssh}`.
#[tauri::command]
#[specta::specta]
pub async fn place_lend(
    state: State<'_, AppState>,
    action: String,
    code: Option<String>,
    docker: Option<bool>,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let lend = state.places.lend();
    let now = match action.as_str() {
        "open" => lend.open(&root, docker.unwrap_or(false)).await?,
        "yes" | "no" => {
            lend.answer(code.as_deref().unwrap_or_default(), action == "yes");
            lend.state(&root)
        }
        "close" => lend.close(&root, false).await?,
        "off" => lend.close(&root, true).await?,
        _ => lend.state(&root),
    };
    Ok(Json(state.places.lend_offers(now).await))
}

/// Wake the computer of yours `id` (the packet from this computer, or through an awake computer paired with this one) and wait
/// for it; returns its place once it answers. The place's `power` says `awake`, `asleep` or `off` meanwhile.
#[tauri::command]
#[specta::specta]
pub async fn place_wake(
    state: State<'_, AppState>,
    id: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    Ok(Json(state.places.wake(&root, &id).await?))
}

/// The computers on the person's tailnet that are on now, `[{name, address}]`, read from the Tailscale command where it is on the
/// path; none when it is not.
#[tauri::command]
#[specta::specta]
pub async fn place_tailnet() -> std::result::Result<Json, HostError> {
    let names = crate::places::tailnet_names().await;
    Ok(Json(serde_json::Value::Array(
        names
            .into_iter()
            .map(|n| serde_json::json!({"name": n.name, "address": n.address}))
            .collect(),
    )))
}

/// Put the bot `name` where new bots work, from its next new conversation, and mark it as using the default.
#[tauri::command]
#[specta::specta]
pub async fn bot_use_default(
    state: State<'_, AppState>,
    name: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let want = state.places.effective_default(&root).await;
    state.places.ready_for(&root, &want).await?;
    // the same way as any move: a server that runs bots takes it whole, and one it runs comes home first
    super::commands_carry::put_bot(&state, &root, &name, &want).await?;
    crate::places::follow(&root, &name)?;
    Ok(Json(state.places.bot_state(&root, &name).await))
}

/// Where the bot `name` works and what it keeps: `{default, runtime, bot: {place, uses_default, project}}`. `runtime` names
/// the container program that answers (for the details), null when none does.
#[tauri::command]
#[specta::specta]
pub async fn bot_place_state(
    state: State<'_, AppState>,
    name: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    Ok(Json(state.places.bot_state(&root, &name).await))
}

/// Give the bot `name` one folder of this computer in its container, or none; off until added. Returns `bot_place_state`.
#[tauri::command]
#[specta::specta]
pub async fn bot_set_project(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    name: String,
    folder: Option<String>,
) -> std::result::Result<Json, HostError> {
    use tauri::Manager;
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| crate::error::Error::Io(e.to_string()))?;
    Ok(Json(
        state
            .bots
            .set_project(
                &state.places,
                &bots_layout(&state),
                &name,
                folder.as_deref(),
                &data_dir,
            )
            .await?,
    ))
}

/// Watch the screen of the bot `name`, which works in a container here; what it shows and its picture arrive on `events`. The
/// answer is this watch's token. Nothing the window sends back moves the screen: only the handshake and asks for a picture pass.
#[tauri::command]
#[specta::specta]
pub async fn screen_watch(
    state: State<'_, AppState>,
    name: String,
    events: tauri::ipc::Channel<ScreenEvent>,
) -> std::result::Result<String, HostError> {
    let layout = bots_layout(&state);
    let home = layout.home(&name)?;
    let on = state.places.bot_state(&layout.root, &name).await;
    if on["bot"]["place"] != crate::places::CONTAINER {
        return Err(crate::error::Error::InvalidInput(format!(
            "{name} does not work in a container, so it has no screen to watch"
        ))
        .into());
    }
    // a lease an earlier run took and never gave back would keep the engine from using the screen: given back first
    if let Some(viewer) = state.places.screens().left_over(&name)
        && let Ok((_, hub)) = state.hubs.hub_for(None)
        && OverHub(hub).unlease(&name, &viewer, true).await.is_ok()
    {
        state.places.screens().forget(&name);
    }
    let sink: Sink = Arc::new(move |e| events.send(e).is_ok());
    let (root, bot) = (layout.root.clone(), name.clone());
    let stays: Stays = Arc::new(move || {
        crate::places::Record::load(&root)
            .bots
            .get(&bot)
            .is_some_and(|a| a.place == crate::places::CONTAINER)
    });
    Ok(state.places.screens().watch(home, &name, sink, stays)?)
}

/// The person takes the screen of the watch `token`: its bot is held and the engine's lease taken first, then that watch's
/// keys, pointer and clipboard reach the screen. Refused, nothing changed, when the bot cannot be held.
#[tauri::command]
#[specta::specta]
pub async fn screen_take_over(
    state: State<'_, AppState>,
    token: String,
) -> std::result::Result<(), HostError> {
    let (_, hub) = state.hubs.hub_for(None)?;
    Ok(state
        .places
        .screens()
        .take(&token, Arc::new(OverHub(hub)))
        .await?)
}

/// The person is done: input stops, the engine's control is given back, and the bot goes on.
#[tauri::command]
#[specta::specta]
pub async fn screen_hand_back(
    state: State<'_, AppState>,
    token: String,
) -> std::result::Result<(), HostError> {
    state.places.screens().give_back(&token, "done").await;
    Ok(())
}

/// The bots whose take over ended with its window since a window last looked: a call of each may still wait at the engine's gate.
#[tauri::command]
#[specta::specta]
pub async fn screen_left(
    state: State<'_, AppState>,
) -> std::result::Result<Vec<String>, HostError> {
    Ok(state.places.screens().orphans())
}

/// The window has looked at these bots' held calls.
#[tauri::command]
#[specta::specta]
pub async fn screen_swept(
    state: State<'_, AppState>,
    bots: Vec<String>,
) -> std::result::Result<(), HostError> {
    state.places.screens().swept(bots);
    Ok(())
}

/// What the window's viewer sent for a watch's screen. Only the handshake and the asks for a picture reach it.
#[tauri::command]
#[specta::specta]
#[allow(clippy::needless_pass_by_value)]
pub fn screen_send(
    state: State<'_, AppState>,
    token: String,
    bytes: Vec<u8>,
) -> std::result::Result<(), HostError> {
    Ok(state.places.screens().send(&token, bytes)?)
}

/// Stop watching.
#[tauri::command]
#[specta::specta]
#[allow(clippy::needless_pass_by_value)]
pub fn screen_stop(state: State<'_, AppState>, token: String) {
    state.places.screens().stop(&token);
}

/// A gateway proxy was made: the local API listens to it, and when it is the root's and an earlier run left a screen's lease
/// (the app crashed with a person in control), the lease is given back as soon as the engine answers.
pub fn hub_made(
    feed: &Arc<crate::local_api::Feed>,
    places: &Arc<super::Places>,
    profile: &str,
    hub: &Arc<Hub>,
) {
    crate::local_api::forward(feed, profile, hub);
    if profile != "default" || !places.screens().has_left_over() {
        return;
    }
    let (places, hub) = (Arc::clone(places), Arc::clone(hub));
    tokio::spawn(async move {
        if hub
            .ensure_ready(std::time::Duration::from_mins(1))
            .await
            .is_ok()
        {
            places.screens().release_left_over(&OverHub(hub)).await;
        }
    });
}
