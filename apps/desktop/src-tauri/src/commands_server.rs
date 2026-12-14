//! The commands of a server you rent that runs the engine (ADR-0070; `places/engine.rs`).
use tauri::State;

use crate::commands::{AppState, Json};
use crate::error::HostError;

/// Put boopis on a server boopis set up, or update it there, over SSH. A server reached by access key refuses it.
#[tauri::command]
#[specta::specta]
pub async fn server_install_plugin(
    state: State<'_, AppState>,
    id: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let bundle = state.bundle.plugin_dir.as_deref();
    Ok(Json(state.places.install_plugin(&root, &id, bundle).await?))
}

/// The roster of a server that runs the engine: `{profiles, bots}` as its engine and its plugin report them.
#[tauri::command]
#[specta::specta]
pub async fn server_roster(
    state: State<'_, AppState>,
    id: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    Ok(Json(state.places.engine_roster(&root, &id).await?))
}

/// Before a bot of a server connects (`server-<slug>/<profile>`): the server's H7 check, which fails closed. Other keys pass.
pub async fn guarded(
    state: &AppState,
    profile: Option<String>,
) -> std::result::Result<Option<String>, HostError> {
    if let Some((id, _)) = profile.as_deref().and_then(|p| p.split_once('/')) {
        let root = state.supervisor.environment().hermes_root();
        state.places.engine_guard(&root, id).await?;
    }
    Ok(profile)
}

/// Forget a place, and let go of the hubs of a server that was one.
pub async fn forget(
    state: &AppState,
    root: &std::path::Path,
    id: &str,
) -> std::result::Result<bool, HostError> {
    let reached = state.places.forget(root, id).await?;
    state.hubs.evict_server(id);
    Ok(reached)
}

/// Connect to a server by its address (`host`, `user@host` or `host:port`; the user is root unless given). The one flow for every
/// server: the host key is pinned on first use, boopis logs in with the person's own keys and asks for `password` only when they are
/// refused (or `sudo` needs it), `key_file` replaces boopis's own key. Returns `{id, step}`: `password`, `working` or `ready`.
#[tauri::command]
#[specta::specta]
pub async fn server_connect(
    state: State<'_, AppState>,
    address: String,
    password: Option<String>,
    key_file: Option<String>,
) -> std::result::Result<Json, HostError> {
    let password = password
        .filter(|p| !p.is_empty())
        .map(crate::places::setup::Password::take)
        .transpose()?;
    let root = state.supervisor.environment().hermes_root();
    let place = state
        .places
        .connect_server(
            &root,
            &address,
            password,
            key_file.filter(|k| !k.trim().is_empty()),
            state.bundle.plugin_dir.clone(),
        )
        .await?;
    // a hub of an earlier setup would dial a forward that is about to go
    if let Some(id) = place["id"].as_str() {
        state.hubs.evict_server(id);
    }
    Ok(Json(place))
}

/// Where the setup of a server is: `{state: idle|running|failed|done, stage, done, total, reason}`.
#[tauri::command]
#[specta::specta]
#[allow(clippy::needless_pass_by_value)]
#[must_use]
pub fn server_setup_state(state: State<'_, AppState>, id: String) -> Json {
    Json(state.places.setup_progress(&id))
}

/// Stop a setup under way (6g's Cancel).
#[tauri::command]
#[specta::specta]
#[allow(clippy::needless_pass_by_value)]
pub fn server_setup_cancel(state: State<'_, AppState>, id: String) {
    state.places.cancel_setup(&id);
}
