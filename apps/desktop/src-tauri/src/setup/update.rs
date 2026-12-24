//! The update an install that has been set up gets by itself (owner decision, 23 November 2026): when the only thing setup
//! would do is put this app's code in place for the engine (a newer plugin, or a newer `hx`), there is nothing to ask, so
//! there is no setup screen. `Setup::assess` says when; the host runs this once per start, and the app shows one line when
//! it is done (`commands::EngineUpdateEvent`).
//!
//! **Order.** The app's own links wait at a gate (`endpoint::Gate`) that the host closes before its answer to `setup_check`
//! reaches the UI, so the app's first link cannot reach a gateway still running the old plugin: the start-up repair that
//! link starts (`bots::repair`) would ask `plugin.boopis.bots.guide` of a plugin that does not have it. The window opens and
//! draws meanwhile; only the link waits. The gate opens again however the update ends. An update that waits (for the bots,
//! or for a gateway this run did not start; both below) opens the gate meanwhile, so once it is done the host repairs the
//! bots again (`commands::setup_check`, `bots::engine::Service::repair_again`).
//!
//! **Never over running work** (owner decision, 23 November 2026). The gateway is stopped only when nothing is working, by
//! the engine's own accounts (`HermesOps::working`: the gateway's live work, which covers chat, room and cron turns and
//! background delegations, and the kanban workers, which are separate processes), and without `--yes`, so the engine itself
//! refuses if work started since the look. While anything works the gate is open and the app runs on the earlier plugin;
//! the app says "Updating once the bots are done", and the one "when idle" wait (`hermes::idle`, the same one a connector's
//! key uses) updates as soon as nothing is. A wait that never sees such a moment ends after `Limits::restart_wait_max`
//! without touching anything, and the next start tries again.
//!
//! **Only a gateway boopis started.** The update stops a gateway only when boopis launched it (`Supervisor::gateway_owner`):
//! in this run (started with this run's secret-channel token), or in an earlier session of this install for its bundled
//! engine (started with the app's own lock folder, which only boopis sets; the gateway outlives the app, so this is the usual
//! case after an upgrade, and boopis's `ensure` brings it back with the same allowlisted environment). It never stops one
//! boopis did not start: the end-to-end stack's, the user's own with `--engine existing`, or one whose start cannot be
//! shown. That one is left running with its files as they are, the app says so, and the update keeps looking: once boopis
//! starts the engine itself, or none runs at the next start, the code is put in place then.
//!
//! **Except one the channels refuse** (ADR-0061, addendum of 15 December 2026). A gateway an earlier run left up, with
//! that run's token, can get no secret and cannot reach the host, so it is of no use to this run: it is stopped (with
//! `--yes`, ending any work on it), the code is put in place, and this run starts the gateway again.
//!
//! **Fail closed.** A copy that cannot be replaced is put back (`install::install_named`), the gateway is started on what is
//! in place, the failure is recorded (`State::update_failed`) so the next check shows the setup screen, and the app says so
//! and offers that screen's Set up now.

use std::path::PathBuf;
use std::time::Duration;

use super::ops::Stop;
use super::{Setup, install, state};
use crate::endpoint::Closed;
use crate::error::{Error, Result};
use crate::hermes::GatewayOwner;
use crate::hermes::idle::{Waited, when_idle};

/// The line while the update waits for the bots.
pub const WAITING_LINE: &str = "Updating once the bots are done.";
/// The line while the gateway that runs is not one boopis started (the end-to-end stack's, the user's own Hermes with
/// `--engine existing`, or one whose start cannot be shown).
pub const NOT_OURS_LINE: &str = "The engine update applies the next time boopis starts it.";
/// The line when the gateway that ran was never one boopis started, the whole time the update could wait.
pub const NOT_OURS_LATER_LINE: &str =
    "The engine kept running and updates the next time boopis starts it.";
/// The line when the bots worked the whole time the update could wait.
pub const LATER_LINE: &str = "The bots kept working, and the engine updates when it next starts.";

pub(crate) const ENGINE_DONE_LINE: &str = "Updated the engine to this version.";
pub(crate) const ENGINE_FAILED_LINE: &str = "boopis could not update its engine.";
pub(crate) const ENGINE_ASKS_LINE: &str = "Setup has a question for you.";

/// What an automatic update came to, as the app shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Notice {
    /// Something is working, so the update waits and the app runs on the earlier code meanwhile: the line to show.
    Waiting(String),
    /// Something worked the whole time the update could wait: nothing was touched, and the next start tries again.
    Later(String),
    /// The code is in place and the gateway runs on it: the line to show.
    Done(String),
    /// It did not happen and the earlier code is still in use: the line to show, with Set up offered.
    Failed(String),
}

/// How often the update looks whether anything works, and how long it waits at most (`Limits::update_poll_every`,
/// `Limits::restart_wait_max`).
#[derive(Debug, Clone, Copy)]
pub struct Waits {
    /// Between two looks.
    pub every: Duration,
    /// In all.
    pub longest: Duration,
}

/// One try at putting the code in place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tried {
    /// Done.
    Replaced,
    /// Something works (or the engine refused to stop): not now.
    Busy,
    /// The gateway that runs is not one boopis started: never stopped, so not now either.
    NotOurs,
}

/// What is outdated, by content (`install::needs_install`, `install::hx_differs`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Outdated {
    pub(crate) engine: bool,
    /// The boopis plugin.
    pub plugin: bool,
    /// The plugins the runtime carries whose copy differs.
    pub carried: Vec<String>,
    /// `hx`.
    pub hx: bool,
}

impl Outdated {
    /// Nothing differs.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        !self.engine && !self.plugin && self.carried.is_empty() && !self.hx
    }

    /// The done line: what was updated, in the app's words.
    #[must_use]
    pub fn done_line(&self) -> String {
        if self.engine {
            return ENGINE_DONE_LINE.to_owned();
        }
        let plugins = usize::from(self.plugin) + self.carried.len();
        let what = match (plugins, self.hx) {
            (0, _) => "the hx tool".to_owned(),
            (1, false) => "the engine's plugin".to_owned(),
            (_, false) => "the engine's plugins".to_owned(),
            (1, true) => "the engine's plugin and the hx tool".to_owned(),
            (_, true) => "the engine's plugins and the hx tool".to_owned(),
        };
        format!("Updated {what} to this version.")
    }

    /// The failure line: what could not be updated, that the earlier code is still in use, and the way out.
    #[must_use]
    pub fn failed_line(&self) -> String {
        if self.engine {
            return ENGINE_FAILED_LINE.to_owned();
        }
        let what = if self.plugin || !self.carried.is_empty() {
            "the engine's plugin"
        } else {
            "the hx tool"
        };
        format!(
            "boopis could not update {what}, so it keeps using the earlier one. Choose Set up to try again."
        )
    }
}

/// The failed update's line: the catalog's `hx.setup.disk_full` sentence when the disk ran out of room, else what it could not do.
fn failed_line(outdated: &Outdated, e: &Error) -> String {
    let text = e.to_string();
    let full = matches!(e, Error::DiskFull(_))
        || text.contains("os error 28")
        || text.contains("os error 122");
    if full {
        crate::error::sentence("hx.setup.disk_full")
    } else {
        outdated.failed_line()
    }
}

const STEP_CODES: &[&str] = &[
    "hx.setup.runtime_missing",
    "hx.setup.runtime_manifest_invalid",
    "hx.setup.runtime_hash_mismatch",
    "hx.setup.runtime_corrupt",
    "hx.setup.runtime_unpack_failed",
    "hx.setup.plugin_install_failed",
    "hx.setup.config_failed",
    "hx.engine.unavailable",
];

enum Ended {
    Done,
    Asks,
    Failed(Error),
}

fn blocked(status: &super::Status) -> Option<Error> {
    let step = status
        .steps
        .iter()
        .find(|step| step.state == super::StepState::Blocked)?;
    if let Some(space) = step.space.clone() {
        return Some(Error::DiskFull(space));
    }
    let code = STEP_CODES
        .iter()
        .copied()
        .find(|code| step.code.as_deref() == Some(code))
        .unwrap_or("hx.setup.verify_failed");
    Some(Error::Setup(code, step.detail.clone()))
}

impl Setup {
    /// What differs from this app's code now.
    pub(super) async fn outdated(&self) -> Outdated {
        let (bundle, home) = (self.bundle.clone(), self.ops.home());
        let root = self
            .runtime
            .as_ref()
            .map(|plan| plan.runtime.layout(&plan.runtimes_dir()).root);
        let engine = self.engine_pending();
        tokio::task::spawn_blocking(move || Outdated {
            engine,
            plugin: bundle
                .plugin_dir
                .as_deref()
                .is_some_and(|dir| install::needs_install(dir, &home, "boopis")),
            carried: root
                .map(|r| install::runtime_plugins_pending(&r, &home))
                .unwrap_or_default(),
            hx: bundle
                .hx
                .as_deref()
                .is_some_and(|hx| install::hx_outdated(hx, &home)),
        })
        .await
        .unwrap_or_default()
    }

    /// Put this app's plugins and `hx` in place and start the gateway on them, without the setup screen (see the module).
    /// `closed` holds the app's link gate shut from before the UI could dial. It opens as soon as it is clear that something
    /// works (the app then runs on the earlier code, and `said` is told [`Notice::Waiting`]), and when the code is in place
    /// or this fails. `None` when there turned out to be nothing to do.
    pub async fn update(
        &self,
        closed: Closed,
        waits: Waits,
        said: &(dyn Fn(Notice) + Send + Sync),
    ) -> Option<Notice> {
        let outdated = self.outdated().await;
        if outdated.is_empty() {
            return None;
        }
        if outdated.engine {
            if !self.set_up_before() {
                return None;
            }
            return Some(self.engine_update(&outdated, closed).await);
        }
        self.stage("update");
        let gate = closed.gate().clone();
        let first = self.try_now(&outdated, closed).await;
        let last = std::sync::Mutex::new(first.as_ref().ok().copied());
        let result = match first {
            Ok(Tried::Replaced) => Ok(Waited::Done),
            Ok(blocked) => {
                let line = if blocked == Tried::NotOurs {
                    tracing::info!(
                        "the engine's code is outdated and the gateway is not one this run started; it is left running"
                    );
                    NOT_OURS_LINE
                } else {
                    tracing::info!(
                        "the engine's code is outdated and something is working; updating once nothing is"
                    );
                    WAITING_LINE
                };
                said(Notice::Waiting(line.to_owned()));
                when_idle(
                    waits.every,
                    waits.longest,
                    || async { self.ready().await },
                    || async {
                        let tried = self.try_now(&outdated, gate.close()).await?;
                        *last
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(tried);
                        Ok(tried == Tried::Replaced)
                    },
                )
                .await
            }
            Err(e) => Err(e),
        };
        let not_ours = *last
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            == Some(Tried::NotOurs);
        Some(self.finish(&outdated, result, not_ours).await)
    }

    pub(crate) fn engine_pending(&self) -> bool {
        self.runtime
            .as_ref()
            .is_some_and(|plan| !plan.runtime.is_installed(&plan.runtimes_dir()))
    }

    pub(super) fn engine_check(&self) -> Option<(super::Check, bool)> {
        if !self.engine_pending() {
            return None;
        }
        let update = self.set_up_before();
        let reason = if update {
            "this app's engine has not been unpacked yet"
        } else {
            "boopis's engine has not been unpacked yet"
        };
        let check = super::Check {
            hermes_installed: false,
            needed: !update,
            reason: reason.into(),
        };
        Some((check, update))
    }

    pub(super) fn set_up_before(&self) -> bool {
        state::load(&self.ops.home()).is_ok_and(|st| st.done_at.is_some() && !st.update_failed)
    }

    async fn engine_update(&self, outdated: &Outdated, closed: Closed) -> Notice {
        let ended = match self.advance(None).await {
            Ok(status) if status.done => Ended::Done,
            Ok(status) => blocked(&status).map_or(Ended::Asks, Ended::Failed),
            Err(e) => Ended::Failed(e),
        };
        if matches!(ended, Ended::Failed(_)) {
            let home = self.ops.home();
            match state::load(&home) {
                Ok(mut st) => {
                    st.update_failed = true;
                    if let Err(e) = state::save(&home, &st) {
                        tracing::warn!(error = %e, "could not record how the update ended");
                    }
                }
                Err(e) => tracing::warn!(error = %e, "could not record how the update ended"),
            }
        }
        drop(closed);
        match ended {
            Ended::Done => {
                tracing::info!("this app's engine was unpacked over an earlier one and started");
                Notice::Done(outdated.done_line())
            }
            Ended::Asks => {
                tracing::info!(
                    "this app's engine was unpacked; setup has a question its screen asks"
                );
                Notice::Failed(ENGINE_ASKS_LINE.to_owned())
            }
            Ended::Failed(e) => {
                crate::error::keep(e.code(), &e.to_string());
                tracing::warn!(error = %e, "this app's engine was not put in place; the setup screen is the way to try again");
                Notice::Failed(failed_line(outdated, &e))
            }
        }
    }

    /// Whether a try may succeed now: the gateway, if one runs, is boopis's own, and nothing works. The owner is asked
    /// first because it costs a socket round trip, while a look at the work may cost an engine command.
    async fn ready(&self) -> bool {
        self.ops.gateway_owner().await != GatewayOwner::Other
            && matches!(self.ops.working().await, Ok(0))
    }

    /// One try, holding the gate shut through it (`closed`, dropped on every way out). A gateway boopis did not start is never
    /// stopped (`GatewayOwner::Other`: the test stack's, the user's own). With none running the code is put in place at once;
    /// with boopis's own (this run's, or an earlier session's), once nothing works, it is stopped without ending anything.
    async fn try_now(&self, outdated: &Outdated, closed: Closed) -> Result<Tried> {
        let owner = self.ops.gateway_owner().await;
        if owner == GatewayOwner::Other {
            if self.ops.gateway_admitted().await {
                return Ok(Tried::NotOurs);
            }
            // an earlier run's gateway this run cannot admit serves it nothing: stop it now, work and all (ADR-0061)
            tracing::info!(
                "the engine's code is outdated and the gateway was started by an earlier run, so the channels refuse it; \
                 stopping it so the update applies now and this run starts it again"
            );
            if !self.ops.stop_gateway().await? {
                return Err(Error::Setup(
                    "hx.setup.plugin_install_failed",
                    "the engine did not stop, so the code it runs was not replaced".into(),
                ));
            }
            self.replace(outdated).await?;
            drop(closed);
            return Ok(Tried::Replaced);
        }
        // only an answer that says nothing works counts; one that cannot tell is "not now"
        if !matches!(self.ops.working().await, Ok(0)) {
            return Ok(Tried::Busy);
        }
        if owner == GatewayOwner::Nobody {
            self.replace(outdated).await?;
            drop(closed);
            return Ok(Tried::Replaced);
        }
        match self.ops.stop_gateway_when_idle().await? {
            Stop::Busy => Ok(Tried::Busy),
            Stop::StillUp => Err(Error::Setup(
                "hx.setup.plugin_install_failed",
                "the engine did not stop, so the code it runs was not replaced".into(),
            )),
            Stop::Gone => {
                self.replace(outdated).await?;
                drop(closed); // the app's links dial again; the first one finds the code now in place
                Ok(Tried::Replaced)
            }
        }
    }

    /// Record how it ended, start the gateway on what is in place (one that runs is left as it is), and say it. `not_ours`:
    /// the last try found a gateway this run did not start.
    async fn finish(&self, outdated: &Outdated, result: Result<Waited>, not_ours: bool) -> Notice {
        let home = self.ops.home();
        if !matches!(result, Ok(Waited::GaveUp)) {
            match state::load(&home) {
                Ok(mut st) => {
                    st.update_failed = result.is_err();
                    if let Err(e) = state::save(&home, &st) {
                        tracing::warn!(error = %e, "could not record how the update ended");
                    }
                }
                Err(e) => tracing::warn!(error = %e, "could not record how the update ended"),
            }
        }
        // only after a try that may have stopped this run's gateway: a wait that never got that far leaves the engine as it is
        if !matches!(result, Ok(Waited::GaveUp))
            && let Err(e) = self.ops.start_gateway().await
        {
            tracing::warn!(error = %e, "the gateway did not start after the update; the next link starts it");
        }
        match result {
            Ok(Waited::Done) => {
                tracing::info!(?outdated, "the engine's code was updated to this app's");
                Notice::Done(outdated.done_line())
            }
            Ok(Waited::GaveUp) if not_ours => {
                tracing::info!(
                    ?outdated,
                    "the gateway was never one this run started; the next start tries again"
                );
                Notice::Later(NOT_OURS_LATER_LINE.to_owned())
            }
            Ok(Waited::GaveUp) => {
                tracing::info!(
                    ?outdated,
                    "no moment came when nothing was working; the next start tries again"
                );
                Notice::Later(LATER_LINE.to_owned())
            }
            Err(e) => {
                crate::error::keep(e.code(), &e.to_string());
                tracing::warn!(error = %e, ?outdated, "the engine's code was not updated; the earlier code stays");
                Notice::Failed(failed_line(outdated, &e))
            }
        }
    }

    /// Put each outdated piece in place, with the gateway stopped (it loaded the code being replaced): the boopis plugin
    /// first, then the plugins the runtime carries, then `hx`. A copy that fails is put back; one already replaced stays.
    async fn replace(&self, outdated: &Outdated) -> Result<()> {
        let (bundle, home, outdated) = (self.bundle.clone(), self.ops.home(), outdated.clone());
        let root: Option<PathBuf> = self
            .runtime
            .as_ref()
            .map(|plan| plan.runtime.layout(&plan.runtimes_dir()).root);
        tokio::task::spawn_blocking(move || -> Result<()> {
            if outdated.plugin
                && let Some(dir) = &bundle.plugin_dir
            {
                install::install_plugin(dir, &home)?;
            }
            if !outdated.carried.is_empty()
                && let Some(root) = &root
            {
                install::install_runtime_plugins(root, &home)?;
            }
            if outdated.hx
                && let Some(hx) = &bundle.hx
            {
                install::place_hx(hx, &home)?;
            }
            Ok(())
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }
}

#[cfg(test)]
mod disk_tests {
    use super::*;

    #[test]
    fn an_update_that_ran_out_of_room_says_to_free_space() {
        let plugin = Outdated {
            plugin: true,
            ..Outdated::default()
        };
        let sentence = "Free some disk space, then try again.";
        let full = Error::Io("copying the plugin: No space left on device (os error 28)".into());
        assert_eq!(failed_line(&plugin, &full), sentence);
        let space = crate::setup::Space::of(3_000_000, Some(0), std::path::Path::new("/d"));
        assert_eq!(failed_line(&plugin, &Error::DiskFull(space)), sentence);
        // any other failure keeps its own line
        assert_eq!(
            failed_line(&plugin, &Error::Io("denied".into())),
            plugin.failed_line()
        );
    }
}
