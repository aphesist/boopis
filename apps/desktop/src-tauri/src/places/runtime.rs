//! The container runtime as a place: what it is now, installing one, and where new bots go.

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};

use super::{
    AUTO, CONTAINER, ContainerState, HERE, Places, Record, container, install, not_found, refused,
    view,
};
use crate::error::Result;

impl Places {
    pub(super) fn setup_now(&self) -> install::Setup {
        self.setup
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    pub(super) async fn view_now(&self, root: &Path) -> Vec<Value> {
        // a runtime that answers settles whatever an earlier try left behind
        if self.container().await.answers()
            && !matches!(
                self.setup_now(),
                install::Setup::Running | install::Setup::Idle
            )
        {
            self.set_setup(install::Setup::Idle);
        }
        let mut out = view(
            &Record::load(root),
            &self.container().await,
            &self.setup_now(),
            self.installer.plan().name(),
        );
        self.wake_states(root, &mut out).await;
        // what the plugin on a set-up server needs, from the version boopis last put there and the app's own
        if let Some(wanted) = self.wanted() {
            for p in out.iter_mut().filter(|p| p["set_up"] == true) {
                let have = p["plugin"].as_str().map(str::to_owned);
                p["needs"] = json!(super::engine::need_of(have.as_deref(), &wanted).word());
            }
        }
        out
    }

    /// The place new bots go to now: the person's choice, else containers while a runtime answers, else this computer.
    pub async fn effective_default(&self, root: &Path) -> String {
        let runtime = self.container().await.answers();
        Record::load(root).default_place(runtime).to_owned()
    }

    /// Where `name` works, what it keeps and where new bots go: `{default, runtime, bot: {place, uses_default, project}}`.
    /// `runtime` is the name of the runtime that answers (for the details only), or null.
    pub async fn bot_state(&self, root: &Path, name: &str) -> Value {
        let state = self.container().await;
        let record = Record::load(root);
        let runtime = match &state {
            ContainerState::Present { runtime, .. } | ContainerState::Stopped { runtime } => {
                json!(runtime)
            }
            ContainerState::Absent => Value::Null,
        };
        json!({
            "default": record.default_place(state.answers()),
            "runtime": runtime,
            "bot": record.bot_view(name, state.answers()),
            // an apply began to make it and did not finish (`team::making`): half-made until a retry finishes it or it is removed
            "unfinished": crate::team::making::is(root, name),
        })
    }

    pub(super) fn set_setup(&self, now: install::Setup) {
        *self
            .setup
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = now;
    }

    /// Install a container runtime when none answers: the system asks for the password, boopis never sees it. Returns at once.
    pub async fn install_runtime(self: &Arc<Self>) -> Result<()> {
        match self.containers.runtime().await {
            container::Detected::Ready(_) => {
                return Err(refused("Containers are ready already."));
            }
            container::Detected::Stopped(_) => {
                return Err(refused("Start your containers, then check again."));
            }
            container::Detected::None => {}
        }
        let plan = self.installer.plan();
        // the check and the change are one step: two presses start one install
        let mut now = self
            .setup
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if matches!(*now, install::Setup::Running) {
            return Ok(());
        }
        match plan {
            install::Plan::Manual { how, page, .. } => {
                *now = install::Setup::Manual { how, page };
                drop(now);
                self.tell(CONTAINER, "manual");
            }
            install::Plan::Run { steps, .. } => {
                *now = install::Setup::Running;
                drop(now);
                self.tell(CONTAINER, "installing");
                let me = self.clone();
                tauri::async_runtime::spawn(async move {
                    let _ends = Ends(me.clone());
                    let done = me.installer.run(&steps).await;
                    me.after_install(done).await;
                });
            }
        }
        Ok(())
    }

    async fn after_install(self: &Arc<Self>, done: std::result::Result<(), String>) {
        let (setup, state) = match done {
            Err(reason) => (install::Setup::Failed(reason), "install_failed"),
            Ok(()) => match self.containers.runtime().await {
                container::Detected::Ready(_) => (install::Setup::Idle, "ready"),
                // Linux: the group the install added the person to is not active until they log in again
                _ if install::Os::here() == install::Os::Linux => (
                    install::Setup::Restart("Log out and back in to finish, then check again."),
                    "restart",
                ),
                _ if install::Os::here() == install::Os::Windows => (
                    install::Setup::Restart("Restart this computer to finish, then check again."),
                    "restart",
                ),
                // the install runs in the Terminal window the person was given: they finish it there
                container::Detected::None if install::Os::here() == install::Os::Mac => (
                    install::Setup::Manual {
                        how: "Finish the install in the Terminal window, then check again."
                            .to_owned(),
                        page: None,
                    },
                    "manual",
                ),
                // Docker Desktop's first run has to be opened
                container::Detected::Stopped(_) => (install::Setup::Idle, "stopped"),
                container::Detected::None => (
                    install::Setup::Failed(
                        "The install finished but nothing answers yet.".to_owned(),
                    ),
                    "install_failed",
                ),
            },
        };
        self.set_setup(setup);
        self.tell(CONTAINER, state);
        if state == "ready" {
            let _ = self.prepare_container().await;
        }
    }

    /// Look again for a runtime (after the person installed one, started it or restarted), and begin fetching the image
    /// when one answers. Returns the container place's state.
    pub async fn check_runtime(self: &Arc<Self>, root: &Path) -> String {
        if matches!(self.setup_now(), install::Setup::Running) {
            return "installing".to_owned();
        }
        let state = self.container().await;
        if state.answers() {
            self.set_setup(install::Setup::Idle);
            let _ = self.prepare_container().await;
        }
        let now = self
            .view_now(root)
            .await
            .into_iter()
            .find(|p| p["id"] == CONTAINER)
            .and_then(|p| p["state"].as_str().map(str::to_owned))
            .unwrap_or_default();
        self.tell(CONTAINER, &now);
        now
    }

    /// Keep `target` as where new bots work (`auto`: no choice); refused or not found when it cannot be.
    /// # Errors
    pub async fn set_default(self: &Arc<Self>, root: &Path, target: &str) -> Result<()> {
        match target {
            // no choice: containers while a runtime answers, else this computer
            AUTO => {
                Record::update(root, |r| {
                    r.default = None;
                    Ok(())
                })?;
                if self.container().await.answers() {
                    let _ = self.prepare_container().await;
                }
                return Ok(());
            }
            // never the default once a runtime answers (owner, 13 December 2026); a bot may still be put there one by one
            HERE if self.container().await.answers() => {
                return Err(refused("Containers are ready, so bots work in them."));
            }
            HERE => {}
            CONTAINER => self.prepare_container().await?,
            id => {
                if Record::load(root).server(id).is_none() {
                    return Err(not_found());
                }
            }
        }
        Record::update(root, |r| {
            r.default = Some(target.to_owned());
            Ok(())
        })
    }

    /// The ids of the places the onboarding offers.
    pub async fn offered_ids(&self, root: &Path) -> Vec<String> {
        let list = self.list(root).await;
        let offered = crate::onboarding::offered(&list);
        offered
            .iter()
            .filter_map(|p| p["id"].as_str().map(str::to_owned))
            .collect()
    }

    /// The person's choice of where new bots work, none when they made none.
    #[must_use]
    pub fn default_now(&self, root: &Path) -> Option<String> {
        Record::load(root).default
    }

    /// Put the choice back as it was (an answer that came with it was refused).
    pub fn put_default_back(&self, root: &Path, before: Option<String>) {
        let _ = Record::update(root, |r| {
            r.default = before;
            Ok(())
        });
    }

    /// At start: when the person chose containers or a bot works in one, and the image is not here, begin fetching it, so a bot's first
    /// call does not wait for the engine to.
    pub async fn settle(self: &Arc<Self>, root: &Path) {
        // only for a person who chose containers, or has a bot in one: nothing is fetched for anyone else
        let record = Record::load(root);
        let opted =
            record.default.as_deref() == Some(CONTAINER) || !record.bots_on(CONTAINER).is_empty();
        if opted && self.container().await.answers() {
            let _ = self.prepare_container().await;
        }
    }

    /// At start: the screens remember their leases under the root, the keys boopis made are written again, then `settle`.
    pub async fn start(self: &Arc<Self>, root: &Path) {
        self.screens
            .set_marks(root.join("boopis").join("screen-control.json"));
        self.restore_keys(root).await;
        self.lend.resume(root).await;
        self.settle(root).await;
    }
}

/// Ends an install task however it ends: a panic must not leave the setup `Running` for good.
struct Ends(Arc<Places>);

impl Drop for Ends {
    fn drop(&mut self) {
        if matches!(self.0.setup_now(), install::Setup::Running) {
            self.0.set_setup(install::Setup::Failed(
                "The install stopped before it finished.".to_owned(),
            ));
            self.0.tell(CONTAINER, "install_failed");
        }
    }
}
