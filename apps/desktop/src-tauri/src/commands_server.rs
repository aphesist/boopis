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
    let place = state
        .places
        .add_engine(&root, &name, &address, &key, &wanted)
        .await?;
    if let Some(id) = place["id"].as_str() {
        state.hubs.evict_server(id);
    }
    Ok(Json(place))
}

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
    // a hub made with the old key is let go: the next connection dials with the new one
    state.hubs.evict_server(&id);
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
) -> std::result::Result<(), HostError> {
    state.places.forget(root, id).await?;
    state.hubs.evict_server(id);
    Ok(())
}

/// The host key the server at `address` shows (stories 6a, 6b): `{host, port, fingerprint}`. Nothing is kept.
#[tauri::command]
#[specta::specta]
pub async fn server_hostkey(
    state: State<'_, AppState>,
    address: String,
) -> std::result::Result<Json, HostError> {
    Ok(Json(state.places.probe_hostkey(&address).await?))
}

/// Make the SSH key the form shows (6f) before the server is added: `{public}`.
#[tauri::command]
#[specta::specta]
pub async fn server_new_key(state: State<'_, AppState>) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    Ok(Json(state.places.new_key(&root).await?))
}

/// Add a bare server over SSH with the host key the person confirmed (`fingerprint`), and the key `server_new_key` made, or a
/// key file. Its key is trusted at once; `place_test` comes next. Returns the server's place.
#[tauri::command]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn server_add_ssh(
    state: State<'_, AppState>,
    name: String,
    host: String,
    port: Option<u16>,
    user: String,
    key_path: Option<String>,
    fingerprint: String,
    pending_key: bool,
) -> std::result::Result<Json, HostError> {
    let root = state.supervisor.environment().hermes_root();
    let new = crate::places::NewServer {
        name,
        host,
        port,
        user,
        key_path: key_path.filter(|k| !k.trim().is_empty()),
        fingerprint: Some(fingerprint),
        pending_key,
        ..Default::default()
    };
    Ok(Json(state.places.add_server(&root, &new).await?))
}

/// Set a bare server up (6k, 6g): the admin password is used once for this run, over the open SSH session, and never kept.
/// Returns at once; `place-changed-event` follows, and `server_setup_state` says where it is.
#[tauri::command]
#[specta::specta]
pub async fn server_set_up(
    state: State<'_, AppState>,
    id: String,
    password: String,
) -> std::result::Result<(), HostError> {
    let password = crate::places::setup::Password::take(password)?;
    let root = state.supervisor.environment().hermes_root();
    // a hub of an earlier setup would dial a forward that is about to go
    state.hubs.evict_server(&id);
    Ok(state
        .places
        .set_up_server(&root, &id, password, state.bundle.plugin_dir.clone())
        .await?)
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
