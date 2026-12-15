//! Setting up a bare server over SSH (ADR-0070, spec `bots-computer.md` 2c, phase 5): two files go up, each checked by its
//! SHA-256 there, then the script runs under `sudo -S` with the password on the session's input and nowhere else.

pub(in crate::places) mod args;
pub(in crate::places) mod plugin;
pub(in crate::places) mod progress;
pub(in crate::places) mod put;
pub(in crate::places) mod run;
pub(in crate::places) mod secret;
pub(in crate::places) mod session;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;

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

/// The runs of this process, by server: where each is, and the token that stops it.
#[derive(Default)]
pub struct Runs(Mutex<BTreeMap<String, (Progress, Option<CancellationToken>)>>);

impl Runs {
    fn lock(
        &self,
    ) -> std::sync::MutexGuard<'_, BTreeMap<String, (Progress, Option<CancellationToken>)>> {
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

    /// Start `id`'s run unless one is going: the check and the start are one step, with its token.
    fn start(&self, id: &str) -> Option<CancellationToken> {
        let mut runs = self.lock();
        if runs.values().any(|(p, _)| p.state == "running") {
            return None;
        }
        let token = CancellationToken::new();
        runs.insert(id.to_owned(), (Progress::started(), Some(token.clone())));
        Some(token)
    }
}

impl Places {
    /// The same, running `ssh` through `remote` (the tests').
    #[must_use]
    pub fn with_remote(mut self, remote: Arc<dyn Remote>) -> Self {
        self.remote = remote;
        self
    }

    /// A joined engine is all there is to do: the run is done.
    fn adopted(&self, id: &str) {
        let now = self.runs.lock().get(id).map_or(Progress::IDLE, |e| e.0);
        self.runs.set(id, now.after(&Line::Done));
    }

    /// Where the setup of `id` is: `{state, stage, done, total, reason}`; `idle` when none ran in this process.
    #[must_use]
    pub fn setup_progress(&self, id: &str) -> Value {
        let p = self.runs.lock().get(id).map_or(Progress::IDLE, |e| e.0);
        json!(p)
    }

    /// Stop the setup of `id`: its `ssh` closes, the script on the server ends itself, and the two files are taken away. The
    /// state stays `running` until the script has really stopped; then `idle` (or `failed` if it would not).
    pub fn cancel_setup(&self, id: &str) {
        let token = self.runs.lock().get(id).and_then(|e| e.1.clone());
        if let Some(t) = token {
            t.cancel();
        }
    }

    /// Set the server `id` up as `plan` says, with `password` for `sudo` when the login is not root (overwritten when the run
    /// ends); returns at once, events say `setting_up`, then `ok` or `setup_failed`. Refused when untested, busy or no plugin.
    #[allow(clippy::missing_errors_doc)] // `hx.places.not_found`, `hx.places.refused`, `hx.invalid_params`
    pub(in crate::places) async fn set_up_server(
        self: &Arc<Self>,
        root: &Path,
        id: &str,
        plan: super::connect::Plan,
        password: Option<Password>,
        bundle: Option<PathBuf>,
    ) -> Result<()> {
        let server = Record::load(root)
            .server(id)
            .cloned()
            .ok_or_else(not_found)?;
        if !server.tested.as_ref().is_some_and(|t| t.ok) || server.trusted.is_empty() {
            return Err(refused("Test the server first."));
        }
        let tar = bundle
            .filter(|b| b.join("plugin.yaml").is_file())
            .ok_or_else(|| refused("boopis has no plugin to put on a server."))?;
        let version = crate::setup::install::plugin_version(&tar);
        let bytes = tokio::task::spawn_blocking(move || plugin::tar_of(&tar))
            .await
            .map_err(|e| crate::error::joined(&e))?
            .map_err(|e| Error::Io(e.to_string()))?;
        self.restore_keys(root).await;
        // a forward of an earlier setup leads nowhere any more
        self.tunnels.stop(id).await;
        // nothing is awaited between the check and the start
        let Some(token) = self.runs.start(id) else {
            return Err(refused("A server is being set up already."));
        };
        self.tell(id, "setting_up");
        let (me, root, id) = (Arc::clone(self), root.to_owned(), id.to_owned());
        tokio::spawn(async move {
            let end = match &plan {
                super::connect::Plan::Own => {
                    let run = me.run_setup(&root, &server, password.as_ref(), &bytes, version);
                    tokio::select! {
                        end = run => Some(end),
                        () = token.cancelled() => None,
                    }
                }
                // a join is never dropped half way: it stops between its steps and takes off what it put there
                super::connect::Plan::Existing(u) => match me
                    .run_adopt(
                        &root,
                        &server,
                        u,
                        password.as_ref(),
                        &bytes,
                        version,
                        &token,
                    )
                    .await
                {
                    Err(why) if why == super::connect::CANCELLED => None,
                    end => Some(end.map(|()| me.adopted(&id))),
                },
            };
            drop(password);
            let mut progress = me.runs.lock().get(&id).map_or(Progress::IDLE, |e| e.0);
            match &end {
                Some(Err(why)) => {
                    tracing::warn!(server = %id, reason = %why, "a server could not be set up");
                    progress.state = "failed";
                    // the one word the window reads: the password was wrong (Diagnostics keeps the rest)
                    if why == "wrong_password" {
                        progress.reason = Some("wrong_password");
                    }
                }
                // a Cancel: the script ends itself; this waits for it before another run may start
                None if !me.wait_stopped(&root, &server).await => progress.state = "failed",
                None => progress = Progress::IDLE,
                Some(Ok(())) => {}
            }
            me.cleanup(&root, &server).await;
            // the administrator's login was for the setup or the join only: once the engine's user gets in, boopis's key
            // leaves the login user (after the cleanup, which still logs in as it)
            if matches!(end, Some(Ok(())))
                && let Some(now) = Record::load(&root).server(&id).cloned()
            {
                me.let_go_of_login(&root, &now).await;
            }
            me.runs.set(&id, progress);
            me.tell(
                &id,
                if progress.state == "failed" {
                    "setup_failed"
                } else {
                    "ok"
                },
            );
        });
        Ok(())
    }
}
