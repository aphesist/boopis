use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock};

use serde_json::Value;
use tokio::sync::Mutex;

use super::providers::LATER;
use super::watched::{runs_on_what_is_there, taken_at_start, vouch};
use super::{Run, SETTINGS_TITLE, Setup, State, StepState};
use crate::endpoint::Gate;
use crate::hermes::GatewayOwner;

const START_TITLE: &str = "Start with boopis";

pub(crate) const READ_WHEN_USED: &[&str] = &[
    "updates.check",
    "security.allow_lazy_installs",
    "tools.tool_search.enabled",
    "delegation.backend",
    "plugins.entries.boopis.allow_gateway_injection",
    "plugins.entries.boopis.settings.ladder",
    "model.provider",
    "model.default",
];

type Slot = Arc<Mutex<Option<Early>>>;

pub(super) struct Early {
    owed: bool,
}

static STARTED: LazyLock<std::sync::Mutex<HashMap<PathBuf, Slot>>> =
    LazyLock::new(Default::default);

pub(super) fn slot(home: PathBuf) -> Slot {
    STARTED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .entry(home)
        .or_default()
        .clone()
}

pub(super) fn pass(home: PathBuf) -> Arc<Mutex<()>> {
    static PASSES: LazyLock<std::sync::Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> =
        LazyLock::new(Default::default);
    PASSES
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .entry(home)
        .or_default()
        .clone()
}

pub(crate) fn start_print(tree: &Value, env: &[u8], child: &[(String, String)]) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut tree = tree.clone();
    for key in READ_WHEN_USED {
        drop_key(&mut tree, key);
    }
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    tree.to_string().hash(&mut hash);
    env.hash(&mut hash);
    child.hash(&mut hash);
    hash.finish()
}

fn drop_key(at: &mut Value, key: &str) {
    let Some(section) = at.as_object_mut() else {
        return;
    };
    match key.split_once('.') {
        None => {
            section.remove(key);
        }
        Some((head, rest)) => {
            if let Some(inner) = section.get_mut(head) {
                drop_key(inner, rest);
                if inner.as_object().is_some_and(serde_json::Map::is_empty) {
                    section.remove(head);
                }
            }
        }
    }
}

impl Setup {
    #[must_use]
    pub(crate) fn with_links(mut self, links: Gate) -> Self {
        self.links = Some(links);
        self
    }

    pub(super) async fn steps(&self, run: &mut Run, state: &mut State) {
        let held = self.links.as_ref().map(Gate::close);
        if state.choice.is_some() {
            drop(slot(self.ops.home()).lock().await);
        }
        if !self.base(run, state).await {
            return;
        }
        self.stage("models");
        if state.choice.is_some() {
            self.early_start_is_over(state).await;
            if !self.write_later(run, state).await {
                return;
            }
        }
        if state.choice.as_deref() == Some(LATER) {
            if !self.settle_engine(run, state).await {
                return;
            }
            drop(held);
        }
        self.models_step(run, state).await;
        if run.form.is_some() {
            self.start_early(run, state).await;
        }
        if run.stop || !self.write_later(run, state).await {
            return;
        }
        self.restart_step(run, state).await;
    }

    async fn settle_engine(&self, run: &mut Run, state: &mut State) -> bool {
        let (ops, secrets) = (self.ops.as_ref(), self.secrets.as_ref());
        if state.restart_pending
            || (run.engine.touched
                && !run.engine.settled
                && !runs_on_what_is_there(ops, secrets).await)
            || run
                .engine
                .lacks_the_key_of_the_choice(state.choice.as_deref(), ops, secrets)
                .await
        {
            tracing::info!(
                pending = state.restart_pending,
                touched = run.engine.touched,
                "setup restarts the engine"
            );
            self.stage("restart");
            let taken = taken_at_start(ops, secrets);
            if let Err(e) = self.ops.restart_gateway().await {
                state.restart_pending = true;
                run.blocked("restart", START_TITLE, "hx.engine.unavailable", &e);
                return false;
            }
            vouch(ops, taken).await;
            state.restart_pending = false;
        }
        run.engine.settled = true;
        true
    }

    async fn restart_step(&self, run: &mut Run, state: &mut State) {
        let (id, title) = ("restart", START_TITLE);
        if !self.settle_engine(run, state).await {
            return;
        }
        self.stage("verify");
        match self.verify().await {
            Ok(()) => {
                if let Some(plan) = &self.runtime {
                    let (dir, keep) = (
                        plan.runtimes_dir(),
                        plan.runtime.layout(&plan.runtimes_dir()).root,
                    );
                    let pycache = plan.bundled().pycache;
                    let removed = tokio::task::spawn_blocking(move || {
                        let removed = crate::runtime::remove_old(&dir, &keep);
                        for root in &removed {
                            crate::runtime::bytecode::forget(root, &pycache);
                        }
                        removed
                    })
                    .await
                    .unwrap_or_default();
                    if !removed.is_empty() {
                        tracing::info!(count = removed.len(), "removed older Hermes runtimes");
                    }
                }
                run.done(id, title, "boopis is ready");
            }
            Err(e) => run.blocked(id, title, "hx.setup.verify_failed", &e),
        }
    }

    pub(super) async fn start_early(&self, run: &Run, state: &mut State) {
        if self.ops.start_print().is_none()
            || self.ops.gateway_owner().await != GatewayOwner::Nobody
        {
            return;
        }
        let Ok(mut started) = slot(self.ops.home()).try_lock_owned() else {
            return;
        };
        let owed = std::mem::take(&mut state.restart_pending);
        let first: Vec<_> = run
            .later
            .iter()
            .filter(|(key, _)| !READ_WHEN_USED.contains(&key.as_str()))
            .cloned()
            .collect();
        let (ops, secrets) = (self.ops.clone(), self.secrets.clone());
        tokio::spawn(async move {
            *started = Some(Early { owed });
            let lists = ops.clone();
            tokio::spawn(async move {
                if let Err(e) = lists.plugins().await {
                    tracing::debug!(error = %e, "the engine's plugins could not be listed ahead");
                }
            });
            if let Err(e) = ops.config_set_all(&first).await {
                tracing::warn!(error = %e, "what the engine reads as it starts could not be written; setup starts it");
                return;
            }
            let taken = taken_at_start(ops.as_ref(), secrets.as_ref());
            match ops.start_gateway().await {
                Ok(()) => vouch(ops.as_ref(), taken).await,
                Err(e) => {
                    tracing::warn!(error = %e, "the engine did not start ahead of the answer; setup starts it");
                }
            }
        });
    }

    pub(super) async fn early_start_is_over(&self, state: &mut State) {
        let early = slot(self.ops.home()).lock().await.take();
        let (ops, secrets) = (self.ops.as_ref(), self.secrets.as_ref());
        if early.is_some_and(|e| e.owed) && !runs_on_what_is_there(ops, secrets).await {
            state.restart_pending = true;
        }
    }

    pub(super) async fn write_later(&self, run: &mut Run, state: &mut State) -> bool {
        if run.later.is_empty() {
            return true;
        }
        let writes = std::mem::take(&mut run.later);
        let wanted = super::wanted();
        let asked = |(key, _): &&(String, Value)| wanted.iter().any(|(k, ..)| k == key);
        let changed = writes.iter().filter(asked).count();
        match self.ops.config_set_all(&writes).await {
            Ok(()) => {
                let waits = |(key, _): &(String, _)| READ_WHEN_USED.contains(&key.as_str());
                if self.ops.start_print().is_some() && writes.iter().all(waits) {
                    run.engine.touched = true;
                } else {
                    state.restart_pending = true;
                }
                for step in &mut run.steps {
                    if step.state == StepState::Pending {
                        step.state = StepState::Done;
                        if step.id == "config" {
                            step.detail = format!("{changed} settings changed");
                        }
                    }
                }
                true
            }
            Err(e) => {
                run.steps.retain(|s| s.state != StepState::Pending);
                run.blocked("config", SETTINGS_TITLE, "hx.setup.config_failed", &e);
                false
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn only_what_the_engine_reads_as_it_works_leaves_the_start_as_it_was() {
        let before = json!({"plugins": {"enabled": ["boopis"], "entries": {"boopis": {"allow_tool_override": false}}}});
        let mut live = before.clone();
        live["model"] = json!({"provider": "p", "default": "m"});
        live["tools"] = json!({"tool_search": {"enabled": "off"}});
        live["delegation"] = json!({"backend": "boopis"});
        live["updates"] = json!({"check": false});
        live["security"] = json!({"allow_lazy_installs": false});
        live["plugins"]["entries"]["boopis"]["allow_gateway_injection"] = json!(true);
        live["plugins"]["entries"]["boopis"]["settings"] = json!({"ladder": {"tiers": []}});
        assert_eq!(start_print(&before, b"", &[]), start_print(&live, b"", &[]));
        for (key, value) in [
            ("secrets", json!({"boopis_host": {"enabled": true}})),
            ("providers", json!({"main": {"key_env": "X"}})),
            ("mcp_servers", json!({"context7": {}})),
            ("model", json!({"base_url": "http://x"})),
        ] {
            let mut other = live.clone();
            other[key] = value;
            assert_ne!(
                start_print(&live, b"", &[]),
                start_print(&other, b"", &[]),
                "{key}"
            );
        }
        let mut plugins = live.clone();
        plugins["plugins"]["enabled"] = json!(["boopis", "grok-acp"]);
        assert_ne!(
            start_print(&live, b"", &[]),
            start_print(&plugins, b"", &[])
        );
        assert_ne!(
            start_print(&live, b"", &[]),
            start_print(&live, b"KEY=1", &[])
        );
        let claude = [(
            "CLAUDE_SUBSCRIPTION_DIRECTSDK_COMMAND".to_owned(),
            "/c".to_owned(),
        )];
        assert_ne!(
            start_print(&live, b"", &[]),
            start_print(&live, b"", &claude)
        );
        let mut hx = live.clone();
        hx["plugins"]["entries"]["boopis"]["settings"]["hx_path"] = json!("/hx");
        assert_ne!(start_print(&live, b"", &[]), start_print(&hx, b"", &[]));
    }
}
