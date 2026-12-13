//! The container runtime as a place: what it is now, installing one, and where new bots go.

use std::path::Path;
use std::sync::Arc;

use serde_json::{Value, json};

use super::{CONTAINER, ContainerState, Places, Record, container, install, refused, view};
use crate::error::Result;

impl Places {
    pub(super) fn setup_now(&self) -> install::Setup {
        self.setup
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    pub(super) async fn view_now(&self, root: &Path) -> Vec<Value> {
        view(
            &Record::load(root),
            &self.container().await,
            &self.setup_now(),
            self.installer.plan().name(),
        )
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
        if self.containers.runtime().await.answering().is_some() {
            return Err(refused("Containers are ready already."));
        }
        if matches!(self.setup_now(), install::Setup::Running) {
            return Ok(());
        }
        match self.installer.plan() {
            install::Plan::Manual { how, page, .. } => {
                self.set_setup(install::Setup::Manual { how, page });
                self.tell(CONTAINER, "manual");
            }
            install::Plan::Run { steps, .. } => {
                self.set_setup(install::Setup::Running);
                self.tell(CONTAINER, "installing");
                let me = self.clone();
                tauri::async_runtime::spawn(async move {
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

    /// At start: when containers are where new bots go and the image is not here, begin fetching it, so a bot's first
    /// call does not wait for the engine to.
    pub async fn settle(self: &Arc<Self>, root: &Path) {
        if self.effective_default(root).await == CONTAINER {
            let _ = self.prepare_container().await;
        }
    }

    /// At start: the keys boopis made are written again, then `settle`.
    pub async fn start(self: &Arc<Self>, root: &Path) {
        self.restore_keys(root).await;
        self.settle(root).await;
    }
}
