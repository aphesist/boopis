//! Setting up a bare server over SSH (ADR-0070, spec `bots-computer.md` 2c, phase 5): two files go up, each checked by its
//! SHA-256 there, then the script runs under `sudo -S` with the password on the session's input and nowhere else.

pub(in crate::places) mod args;
pub(in crate::places) mod plugin;
pub(in crate::places) mod progress;
pub(in crate::places) mod run;
pub(in crate::places) mod secret;
pub(in crate::places) mod session;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

pub use args::ENGINE_TAG;
pub use progress::{Line, Progress, parse};
pub use run::{OpenSsh, Remote};
pub use secret::Password;

use super::{Places, Record, known_hosts, not_found, now, refused};
use crate::error::{Error, Result};

/// A short command (an upload, the cleanup).
const SHORT: Duration = Duration::from_mins(2);
/// The whole script: an engine, its dependencies, Docker and an image.
const LONG: Duration = Duration::from_hours(1);

/// The runs of this process, by server: where each is, and how to stop it.
#[derive(Default)]
pub struct Runs(Mutex<BTreeMap<String, (Progress, Option<tokio::task::AbortHandle>)>>);

impl Runs {
    fn lock(
        &self,
    ) -> std::sync::MutexGuard<'_, BTreeMap<String, (Progress, Option<tokio::task::AbortHandle>)>>
    {
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn set(&self, id: &str, now: Progress) {
        self.lock()
            .entry(id.to_owned())
            .and_modify(|e| e.0 = now)
            .or_insert((now, None));
    }

    fn running(&self) -> bool {
        self.lock().values().any(|(p, _)| p.state == "running")
    }
}

impl Places {
    /// The same, running `ssh` through `remote` (the tests').
    #[must_use]
    pub fn with_remote(mut self, remote: Arc<dyn Remote>) -> Self {
        self.remote = remote;
        self
    }

    /// Where the setup of `id` is: `{state, stage, done, total, reason}`; `idle` when none ran in this process.
    #[must_use]
    pub fn setup_progress(&self, id: &str) -> Value {
        let p = self.runs.lock().get(id).map_or(Progress::IDLE, |e| e.0);
        json!(p)
    }

    /// Stop the setup of `id`: its `ssh` closes; nothing is rolled back (the next run finds what is there).
    pub fn cancel_setup(&self, id: &str) {
        let abort = self.runs.lock().get_mut(id).and_then(|e| e.1.take());
        if let Some(a) = abort {
            a.abort();
            self.runs.set(id, Progress::IDLE);
            self.tell(id, "ok");
        }
    }

    /// Set the server `id` up with `password` (overwritten when the run ends); returns at once, events say `setting_up`,
    /// then `ok` or `setup_failed`. Refused when untested, busy, no plugin, or a user the script would refuse.
    #[allow(clippy::missing_errors_doc)] // `hx.places.not_found`, `hx.places.refused`, `hx.invalid_params`
    pub async fn set_up_server(
        self: &Arc<Self>,
        root: &Path,
        id: &str,
        password: Password,
        bundle: Option<PathBuf>,
    ) -> Result<()> {
        let server = Record::load(root)
            .server(id)
            .cloned()
            .ok_or_else(not_found)?;
        if !args::user_ok(&server.user) {
            return Err(Error::InvalidInput(
                "That user name cannot set a server up.".to_owned(),
            ));
        }
        if !server.tested.as_ref().is_some_and(|t| t.ok) || server.trusted.is_empty() {
            return Err(refused("Test the server first."));
        }
        let tar = bundle
            .filter(|b| b.join("plugin.yaml").is_file())
            .ok_or_else(|| refused("boopis has no plugin to put on a server."))?;
        let bytes = tokio::task::spawn_blocking(move || plugin::tar_of(&tar))
            .await
            .map_err(|e| crate::error::joined(&e))?
            .map_err(|e| Error::Io(e.to_string()))?;
        if self.runs.running() {
            return Err(refused("A server is being set up already."));
        }
        self.restore_keys(root).await;
        self.runs.set(id, Progress::started());
        self.tell(id, "setting_up");
        let (me, root, id) = (Arc::clone(self), root.to_owned(), id.to_owned());
        let key = id.clone();
        let task = tokio::spawn(async move {
            let end = me.run_setup(&root, &server, &password, &bytes).await;
            drop(password);
            let mut progress = me.runs.lock().get(&id).map_or(Progress::IDLE, |e| e.0);
            if let Err(why) = &end {
                tracing::warn!(server = %id, reason = %why, "a server could not be set up");
                progress.state = "failed";
            }
            me.runs.set(&id, progress);
            me.cleanup(&root, &server).await;
            me.tell(&id, if end.is_ok() { "ok" } else { "setup_failed" });
        });
        if let Some(e) = self.runs.lock().get_mut(&key) {
            e.1 = Some(task.abort_handle());
        }
        Ok(())
    }
}
