use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};

use serde_json::Value;
use tokio::sync::Mutex;

use super::{Run, SETTINGS_TITLE, Setup, State, StepState};
use crate::hermes::GatewayOwner;

pub(crate) const READ_WHEN_USED: &[&str] = &[
    "updates.check",
    "security.allow_lazy_installs",
    "tools.tool_search.enabled",
    "delegation.backend",
    "plugins.entries.boopis.allow_gateway_injection",
    "plugins.entries.boopis.settings",
    "model.provider",
    "model.default",
];

type Started = HashMap<PathBuf, u64>;

static STARTED: LazyLock<Arc<Mutex<Started>>> = LazyLock::new(Default::default);

pub(crate) fn start_print(tree: &Value, env: &[u8]) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut tree = tree.clone();
    for key in READ_WHEN_USED {
        drop_key(&mut tree, key);
    }
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    tree.to_string().hash(&mut hash);
    env.hash(&mut hash);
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
    pub(super) async fn restart_step(&self, run: &mut Run, state: &mut State) {
        let (id, title) = ("restart", "Start with boopis");
        if state.restart_pending && self.runs_on_what_is_written(&self.ops.home()).await {
            state.restart_pending = false;
        }
        if state.restart_pending {
            self.stage("restart");
            if let Err(e) = self.ops.restart_gateway().await {
                return run.blocked(id, title, "hx.engine.unavailable", &e);
            }
            state.restart_pending = false;
        }
        self.stage("verify");
        match self.verify().await {
            Ok(()) => {
                // Only now, with the gateway on the new runtime, are the older ones removed.
                if let Some(plan) = &self.runtime {
                    let (dir, keep) = (
                        plan.runtimes_dir(),
                        plan.runtime.layout(&plan.runtimes_dir()).root,
                    );
                    let removed = tokio::task::spawn_blocking(move || {
                        crate::runtime::remove_old(&dir, &keep)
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

    pub(super) async fn start_early(&self) {
        let home = self.ops.home();
        let Some(print) = self.ops.start_print() else {
            return;
        };
        if self.ops.gateway_owner().await != GatewayOwner::Nobody {
            return;
        }
        let Ok(mut started) = STARTED.clone().try_lock_owned() else {
            return;
        };
        let ops = self.ops.clone();
        tokio::spawn(async move {
            started.remove(&home);
            if let Err(e) = ops.plugins().await {
                tracing::debug!(error = %e, "the engine's plugins could not be listed ahead");
            }
            match ops.start_gateway().await {
                Ok(()) => {
                    started.insert(home, print);
                }
                Err(e) => {
                    tracing::warn!(error = %e, "the engine did not start ahead of the answer; setup starts it");
                }
            }
        });
    }

    pub(super) async fn early_start_is_over(&self) {
        drop(STARTED.lock().await);
    }

    pub(super) async fn runs_on_what_is_written(&self, home: &Path) -> bool {
        let started = STARTED.lock().await.get(home).copied();
        started.is_some()
            && started == self.ops.start_print()
            && self.ops.gateway_owner().await == GatewayOwner::ThisRun
    }

    pub(super) async fn write_later(&self, run: &mut Run, state: &mut State) -> bool {
        if run.later.is_empty() {
            return true;
        }
        let writes = std::mem::take(&mut run.later);
        match self.ops.config_set_all(&writes).await {
            Ok(()) => {
                state.restart_pending = true;
                for step in &mut run.steps {
                    if step.state == StepState::Pending {
                        step.state = StepState::Done;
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
        live["plugins"]["entries"]["boopis"]["settings"] = json!({"hx_path": "/hx"});
        assert_eq!(start_print(&before, b""), start_print(&live, b""));
        for (key, value) in [
            ("secrets", json!({"boopis_host": {"enabled": true}})),
            ("providers", json!({"main": {"key_env": "X"}})),
            ("mcp_servers", json!({"context7": {}})),
            ("model", json!({"base_url": "http://x"})),
        ] {
            let mut other = live.clone();
            other[key] = value;
            assert_ne!(start_print(&live, b""), start_print(&other, b""), "{key}");
        }
        let mut plugins = live.clone();
        plugins["plugins"]["enabled"] = json!(["boopis", "grok-acp"]);
        assert_ne!(start_print(&live, b""), start_print(&plugins, b""));
        assert_ne!(start_print(&live, b""), start_print(&live, b"KEY=1"));
    }
}
