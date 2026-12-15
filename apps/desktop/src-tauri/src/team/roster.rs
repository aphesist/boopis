//! The app's side of a bot's making: a bot a team's apply began to make and did not finish (`making`) is not prepared by the
//! roster as well (the apply, or its retry, finishes it); the roster is told it is half-made instead.

use serde::Serialize;
use specta::Type;

use crate::commands::{AppState, bots_layout};
use crate::error::HostError;

/// What preparing a bot did: whether anything changed, and each step that could not be done, in plain words.
#[derive(Debug, Clone, Serialize, Type)]
pub struct BotPrepared {
    /// Its home changed (a plugin placed, a setting written, its seat in groups).
    pub changed: bool,
    /// What could not be done; the other steps were.
    pub problems: Vec<String>,
    /// A team's apply began to make it and has not finished: it is half-made until a retry finishes it or it is removed.
    pub unfinished: bool,
}

/// Prepare `name` for the app (`bots_prepare`), unless it is half-made; the errors are `Service::prepare`'s.
#[allow(clippy::missing_errors_doc)] // `Service::prepare`'s
pub async fn prepare(state: &AppState, name: &str, fresh: bool) -> Result<BotPrepared, HostError> {
    let layout = bots_layout(state);
    if super::making::is(&layout.root, name) {
        return Ok(BotPrepared {
            changed: false,
            problems: Vec::new(),
            unfinished: true,
        });
    }
    let done = state.bots.prepare(&layout, name, fresh).await?;
    crate::places::adopt::waiting::settle(state).await;
    Ok(BotPrepared {
        changed: done.changed(),
        problems: done.problems,
        unfinished: false,
    })
}
