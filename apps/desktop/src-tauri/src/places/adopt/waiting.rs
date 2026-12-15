//! Bots made while their place could not take them work on this computer and wait for it (`Assignment::waiting`); once it
//! takes bots each one is moved there once, the way a change of the default moves bots, and marked as using the default.

use std::future::Future;
use std::path::Path;

use super::{Moved, follow, move_all};
use crate::error::Result;
use crate::places::{CONTAINER, ContainerState, HERE, Places, Record, Server};

/// One settling at a time in this process, so a bot is never moved twice.
static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Move every bot that waits for `place` there with `put` (the app's `put_bot`); each is read again first, so one that moved
/// or was told otherwise meanwhile is left alone. A bot that cannot move keeps working where it did, still waiting.
pub async fn move_waiting<F, Fut>(root: &Path, place: &str, mut put: F) -> Moved
where
    F: FnMut(String) -> Fut,
    Fut: Future<Output = Result<()>>,
{
    let _one = ONE.lock().await;
    let names = Record::load(root).waiting_for(place);
    if names.is_empty() {
        return Moved::default();
    }
    move_all(&names, Ok(()), place, |name| {
        let still = Record::load(root)
            .bots
            .get(&name)
            .and_then(|a| a.waiting.clone());
        let go = (still.as_deref() == Some(place)).then(|| put(name.clone()));
        async move {
            let Some(go) = go else { return Ok(false) };
            if let Err(e) = go.await {
                crate::error::keep(e.code(), &format!("{name} could not move to {place}: {e}"));
                // the window says so: the bot stays waiting, with why its move failed
                let code = e.code().to_owned();
                let _ = Record::update(root, |r| {
                    if let Some(a) = r.bots.get_mut(&name) {
                        a.move_failed = Some(code);
                    }
                    Ok(())
                });
                return Err(e);
            }
            follow(root, &name)?;
            Ok(true)
        }
    })
    .await
}

impl Places {
    /// Whether `place` takes bots now: this computer always; the container once a runtime answers and its image is here; a
    /// server that is tested and passing.
    pub async fn takes_bots_now(&self, root: &Path, place: &str) -> bool {
        match place {
            HERE => true,
            CONTAINER => matches!(
                self.container().await,
                ContainerState::Present { image: true, .. }
            ),
            id => Record::load(root)
                .server(id)
                .is_some_and(Server::takes_bots),
        }
    }
}

/// In the app: the bots that wait for a place that takes bots now go there; for a container whose runtime answers without its
/// image, the image is fetched first and its `ready` comes back here; one that does not answer is looked at again by itself.
pub async fn settle(state: &crate::commands::AppState) {
    let root = state.supervisor.environment().hermes_root();
    let record = Record::load(&root);
    let mut places: Vec<String> = record
        .bots
        .values()
        .filter_map(|a| a.waiting.clone())
        .collect();
    places.sort();
    places.dedup();
    for place in places {
        if !state.places.takes_bots_now(&root, &place).await {
            if place == CONTAINER && state.places.container().await.answers() {
                let _ = state.places.prepare_container().await;
            } else if place == CONTAINER {
                // a runtime that is there but stopped, or not there yet: it is looked at again by itself
                super::look_again::start(state.places.clone(), root.clone());
            }
            continue;
        }
        let done = move_waiting(&root, &place, |name| {
            let (root, place) = (root.clone(), place.clone());
            async move { crate::places::commands_carry::put_bot(state, &root, &name, &place).await }
        })
        .await;
        if !done.moved.is_empty() || !done.left.is_empty() {
            tracing::info!(%place, moved = ?done.moved, left = ?done.left, "the bots that waited for their place");
            state.places.tell(
                &place,
                if done.left.is_empty() {
                    "moved"
                } else {
                    "move_failed"
                },
            );
        }
    }
}

/// [`settle`] in the background, for a place that changed or a bot that appeared.
pub fn settle_soon(app: &tauri::AppHandle) {
    use tauri::Manager as _;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(state) = app.try_state::<crate::commands::AppState>() {
            settle(&state).await;
        }
    });
}
