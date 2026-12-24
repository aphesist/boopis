use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Manager};

use super::update::{Notice, Waits};
use super::{Check, Setup};
use crate::commands::{AppState, EngineUpdateEvent, bots_layout, setup_engine};
use crate::endpoint::{Closed, Gate};
use crate::error::Result;

pub(crate) struct FirstLook(Mutex<Option<Closed>>);

impl FirstLook {
    pub(crate) fn at(gate: &Gate) -> Self {
        Self(Mutex::new(Some(gate.close())))
    }

    pub(crate) fn take(&self) -> Option<Closed> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }

    pub(super) async fn look(&self, setup: &Setup) {
        let started = std::time::Instant::now();
        let outdated = !setup.outdated().await.is_empty();
        tracing::info!(outdated, took = ?started.elapsed(), "looked whether the engine's code is this app's");
        if !outdated {
            drop(self.take());
        }
    }
}

pub(crate) fn begin(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        if let Ok(setup) = setup_engine(&app, &state, None) {
            state.first_look.look(&setup).await;
        }
    });
}

fn say(app: &AppHandle, notice: Notice) {
    let event = EngineUpdateEvent::from(notice);
    if let Err(e) = tauri_specta::Event::emit(&event, app) {
        tracing::debug!(error = %e, "could not emit the engine update notice");
    }
}

pub(crate) async fn check(
    app: &AppHandle,
    state: &AppState,
    profile: Option<String>,
) -> Result<Check> {
    use std::sync::atomic::{AtomicBool, Ordering};
    let _held = state.first_look.take();
    let setup = setup_engine(app, state, profile)?;
    let (check, update) = setup.assess().await?;
    if !update || state.updating.swap(true, Ordering::SeqCst) {
        return Ok(check);
    }
    let closed = state.update_gate.close();
    let waits = Waits {
        every: state.limits.update_poll_every,
        longest: state.limits.restart_wait_max,
    };
    if setup.engine_pending() {
        if let Some(Notice::Done(line)) = setup.update(closed, waits, &|_| {}).await {
            say(app, Notice::Done(line));
        }
        return Ok(setup.assess().await?.0);
    }
    let events = app.clone();
    let (bots, layout) = (state.bots.clone(), bots_layout(state));
    tauri::async_runtime::spawn(async move {
        let waited = AtomicBool::new(false);
        let said = |notice: Notice| {
            if matches!(notice, Notice::Waiting(_)) {
                waited.store(true, Ordering::SeqCst);
            }
            say(&events, notice);
        };
        if let Some(notice) = setup.update(closed, waits, &said).await {
            let done = matches!(notice, Notice::Done(_));
            said(notice);
            if done && waited.load(Ordering::SeqCst) {
                bots.repair_again(layout);
            }
        }
    });
    Ok(check)
}
