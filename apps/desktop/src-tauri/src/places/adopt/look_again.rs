//! While bots wait for the container and its runtime does not answer, the runtime is looked at again by itself, calmly (the
//! wait doubles to five minutes), so starting it is enough; once it answers, the image's download and the move take over.

use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use crate::places::{CONTAINER, Places, Record};

/// The first wait, doubled after each look up to [`LONGEST`].
pub const FIRST: Duration = Duration::from_secs(15);
/// The longest wait between two looks.
pub const LONGEST: Duration = Duration::from_mins(5);
/// How many looks at most (about eight hours at the longest wait); a later bot or a press of "Check again" starts again.
pub const LOOKS: u32 = 100;

/// One timer in this process.
static WATCHING: AtomicBool = AtomicBool::new(false);

/// Look again ("Check again": an answering runtime starts the download, whose `ready` moves the bots) until it answers, nobody
/// waits for the container, `alive` says the app is going, or [`LOOKS`] ran out. Returns the waits it slept.
pub async fn look_again<S, F>(
    places: &Arc<Places>,
    root: &Path,
    alive: &(dyn Fn() -> bool + Sync),
    sleep: S,
) -> Vec<Duration>
where
    S: Fn(Duration) -> F,
    F: Future<Output = ()>,
{
    let mut waits = Vec::new();
    let mut wait = FIRST;
    for _ in 0..LOOKS {
        sleep(wait).await;
        waits.push(wait);
        if !alive() || Record::load(root).waiting_for(CONTAINER).is_empty() {
            break;
        }
        let now = places.check_runtime(root).await;
        if places.container().await.answers() {
            tracing::info!(state = %now, "the containers answer now: the bots that waited for them follow");
            break;
        }
        wait = (wait * 2).min(LONGEST);
    }
    waits
}

/// Start [`look_again`] in the background unless it runs already.
pub fn start(places: Arc<Places>, root: PathBuf) {
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        look_again(&places, &root, &|| true, tokio::time::sleep).await;
        WATCHING.store(false, Ordering::SeqCst);
    });
}
