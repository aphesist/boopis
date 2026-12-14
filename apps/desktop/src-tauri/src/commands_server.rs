//! The commands of a server you rent that runs the engine (ADR-0070; `places/engine.rs`).
use tauri::State;

use crate::commands::{AppState, Json};
use crate::error::HostError;

/// Is there an engine at `address` with its gate on? Only a public probe is sent. Returns `{address, engine}`.
#[tauri::command]
#[specta::specta]
pub async fn server_check(
    state: State<'_, AppState>,
    address: String,
) -> std::result::Result<Json, HostError> {
    Ok(Json(state.places.check_engine(&address).await?))
}

/// Add a server that runs the engine, by access key (kept in the secret store, never returned); the place carries `needs`.
#[tauri::command]
#[specta::specta]
pub async fn server_add_engine(
    state: State<'_, AppState>,
    name: String,
    address: String,
    key: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let wanted = state
        .bundle
        .plugin_dir
        .as_deref()
        .and_then(crate::setup::install::plugin_version)
        .unwrap_or_default();
    Ok(Json(
        state
            .places
            .add_engine(&root, &name, &address, &key, &wanted)
            .await?,
    ))
}

/// Put boopis on a server, or update it: not built yet, always `hx.places.refused` (spec question 12).
#[tauri::command]
#[specta::specta]
pub async fn server_install_plugin(
    state: State<'_, AppState>,
    id: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    Ok(Json(state.places.install_plugin(&root, &id)?))
}

/// Give a server whose key was refused a new one: tried, kept in the secret store, and the parked link asked to dial again.
#[tauri::command]
#[specta::specta]
pub async fn server_rekey(
    state: State<'_, AppState>,
    id: String,
    key: String,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let place = state.places.rekey_engine(&root, &id, &key).await?;
    if let Ok((_, hub)) = state.hubs.hub_for(Some(&id)) {
        hub.retry();
    }
    Ok(Json(place))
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
