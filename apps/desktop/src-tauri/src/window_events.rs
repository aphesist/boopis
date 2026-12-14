//! The main window's events the UI needs.

use tauri::Manager;
use tauri_specta::Event;

use crate::{commands, window};

/// The last window state the UI was told, so a resize that changes neither flag says nothing.
#[derive(Default)]
pub struct Last(std::sync::Mutex<Option<commands::WindowStateEvent>>);

/// The main window's events the UI needs: its maximised and full-screen state, and files dragged over it or dropped on it.
pub fn on(window: &tauri::Window, event: &tauri::WindowEvent) {
    use tauri::DragDropEvent;
    let app = window.app_handle();
    match event {
        tauri::WindowEvent::Resized(_) => {
            let now = commands::WindowStateEvent {
                maximized: window.is_maximized().unwrap_or(false),
                fullscreen: window.is_fullscreen().unwrap_or(false),
            };
            let Some(last) = window.try_state::<Last>() else {
                return;
            };
            let Ok(mut last) = last.0.lock() else { return };
            if *last != Some(now) {
                *last = Some(now);
                if let Err(e) = now.emit(app) {
                    tracing::debug!(error = %e, "could not emit the window state");
                }
            }
        }
        tauri::WindowEvent::DragDrop(drag) => {
            let scale = window.scale_factor().unwrap_or(1.0).max(0.1);
            let css = |p: &tauri::PhysicalPosition<f64>| (p.x / scale, p.y / scale);
            let (phase, (x, y), attachments) = match drag {
                DragDropEvent::Enter { position, .. } => ("enter", css(position), Vec::new()),
                DragDropEvent::Over { position } => ("over", css(position), Vec::new()),
                DragDropEvent::Drop { paths, position } => (
                    "drop",
                    css(position),
                    window::describe_all(paths.iter().map(std::path::PathBuf::as_path)),
                ),
                _ => ("leave", (0.0, 0.0), Vec::new()),
            };
            let event = commands::FileDragEvent {
                phase: phase.into(),
                x,
                y,
                attachments,
            };
            if let Err(e) = event.emit(app) {
                tracing::debug!(error = %e, "could not emit the drag");
            }
        }
        _ => {}
    }
}

/// The page that opened a dictation or a screen watch is going away or loading again: the microphone closes, the watches end.
pub fn gone(state: &commands::AppState) {
    crate::dictation::stop_for_window(&state.dictation);
    state.places.screens().stop_all();
}

/// The app is closing: the same, for good.
pub fn exit(state: &commands::AppState) {
    state.dictation.stop_all();
    // a person in control of a screen gives it back (and the bot goes on) before the process ends, for a moment at most
    tauri::async_runtime::block_on(
        state
            .places
            .screens()
            .give_back_all(std::time::Duration::from_secs(4)),
    );
    state.places.screens().stop_all();
    // every way of quitting ends here: the forwards end, waited for a moment at most
    let (places, done) = (state.places.clone(), std::sync::mpsc::channel::<()>());
    tauri::async_runtime::spawn(async move {
        places.shutdown(std::time::Duration::from_secs(4)).await;
        let _ = done.0.send(());
    });
    let _ = done.1.recv_timeout(std::time::Duration::from_secs(5));
}

/// boopis was launched again while it runs: its window comes forward and no second app starts (B28; the second
/// launch's arguments are not acted on, a command never gets this far).
pub fn bring_forward(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        tracing::info!("boopis was launched again, and has no main window to show");
        return;
    };
    tracing::info!("boopis was launched again; showing the running window");
    for (what, done) in [
        ("unminimize", window.unminimize()),
        ("show", window.show()),
        ("focus", window.set_focus()),
    ] {
        if let Err(e) = done {
            tracing::debug!(error = %e, what, "could not bring the window forward");
        }
    }
}
