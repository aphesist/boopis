//! Steps 0 to 4 of setup (the runtime, the engine, boopis's plugin, `hx`, its settings) once per change: an answer moments
//! later in the same run reuses what a full pass settled, unless a file those steps read or write changed since.

use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::{ENGINE_TITLE, Error, Run, Setup, State, Step, StepState, install, ops};

/// How long a settled pass is reused; past it, a full pass runs again.
const FRESH: Duration = Duration::from_mins(10);

/// What a full pass settled for a home: its lines, when, and what the files were then.
struct Seen {
    steps: Vec<Step>,
    at: Instant,
    files: u64,
}

static SEEN: Mutex<Option<HashMap<PathBuf, Seen>>> = Mutex::new(None);

impl Setup {
    /// Steps 0 to 4, or the lines a full pass of this run settled for this home when nothing they depend on changed: the
    /// home's `config.yaml` (every key they read or write is in it) and the code they put in place, by content. False on a stop.
    pub(super) async fn base(&self, run: &mut Run, state: &mut State) -> bool {
        let home = self.ops.home();
        let files = self.files(&home).await;
        let reused = files.and_then(|now| {
            let seen = SEEN.lock().ok()?;
            let s = seen.as_ref()?.get(&home)?;
            (s.files == now && s.at.elapsed() < FRESH).then(|| s.steps.clone())
        });
        if let Some(steps) = reused {
            tracing::info!(
                "setup: the engine, the plugin, hx and the settings were settled by this run moments ago"
            );
            run.steps.extend(steps);
            return true;
        }
        let first = run.steps.len();
        if !self.full_base(run, state).await {
            return false;
        }
        if !run.later.is_empty() {
            return true;
        }
        if let (Some(files), Ok(mut seen)) = (self.files(&home).await, SEEN.lock()) {
            let steps = run.steps[first..].to_vec();
            seen.get_or_insert_with(HashMap::new).insert(
                home,
                Seen {
                    steps,
                    at: Instant::now(),
                    files,
                },
            );
        }
        true
    }

    /// What steps 0 to 4 depend on, as one number: `None` when any of it is not in place (then they run in full).
    async fn files(&self, home: &Path) -> Option<u64> {
        let (home, bundle) = (home.to_path_buf(), self.bundle.clone());
        let runtime = self
            .runtime
            .as_ref()
            .map(|p| (p.runtime.clone(), p.runtimes_dir()));
        tokio::task::spawn_blocking(move || {
            if let Some((rt, dir)) = &runtime
                && (!rt.is_installed(dir)
                    || !install::runtime_plugins_pending(&rt.layout(dir).root, &home).is_empty())
            {
                return None;
            }
            if bundle
                .plugin_dir
                .as_deref()
                .is_none_or(|d| install::needs_install(d, &home, "boopis"))
                || bundle
                    .hx
                    .as_deref()
                    .is_some_and(|hx| install::hx_outdated(hx, &home))
            {
                return None;
            }
            let mut h = std::collections::hash_map::DefaultHasher::new();
            std::fs::read(home.join("config.yaml")).ok()?.hash(&mut h);
            ops::plugins_dir(&home).hash(&mut h);
            Some(h.finish())
        })
        .await
        .ok()
        .flatten()
    }

    async fn full_base(&self, run: &mut Run, state: &mut State) -> bool {
        // 0. the bundled runtime, when the app carries one: unpacked, hash-checked, then the private home is configured
        if let Some(plan) = &self.runtime {
            self.runtime_step(plan, run, state).await;
            if run.stop {
                return false;
            }
        }
        // 1. Hermes
        match self.ops.version().await {
            Ok(v) => run.done(
                "hermes",
                ENGINE_TITLE,
                format!("version {}", v.unwrap_or_else(|| "unknown".into())),
            ),
            Err(Error::HermesMissing) => {
                // Only with `--engine existing` (a build that carries its engine never gets here): the command stays in
                // the status for the command line and the docs, and the step says what to do in boopis's words.
                run.install_command = Some(self.install_command.clone());
                run.push(
                    "hermes",
                    ENGINE_TITLE,
                    StepState::Blocked,
                    "No engine was found on this computer.",
                    Some("hx.setup.engine_missing"),
                );
                return false;
            }
            Err(e) => {
                run.blocked("hermes", ENGINE_TITLE, "hx.setup.engine_missing", &e);
                return false;
            }
        }
        self.plugin_step(run, state).await;
        if run.stop {
            return false;
        }
        self.hx_step(run, state).await;
        if run.stop {
            return false;
        }
        self.config_step(run, state).await;
        if run.stop {
            return false;
        }
        if self.ops.start_print().is_none() {
            return self.write_later(run, state).await;
        }
        true
    }
}

/// The unpack's reports among what a sink was told (the steps' stage reports left out).
#[cfg(test)]
pub(super) fn runtime_events(all: &[super::SetupProgress]) -> Vec<super::SetupProgress> {
    all.iter()
        .filter(|e| e.step == "runtime")
        .cloned()
        .collect()
}
