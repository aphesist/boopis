//! The commands of where bots work that came with This computer's containers (spec `docs/specs/bots-computer.md`, phase 1).

use tauri::State;

use crate::commands::{AppState, Json, bots_layout};
use crate::error::HostError;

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
    state
        .bots
        .set_place(&bots_layout(&state), &name, &want)
        .await?;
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
