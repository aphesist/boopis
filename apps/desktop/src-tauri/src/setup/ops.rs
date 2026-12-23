//! What setup asks of Hermes, behind a trait: read and write its configuration, list and enable plugins, restart the gateway.
//! The real implementation is `hermes::settings` and Hermes's own CLI. Tests use an in-memory double.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{Value, json};

use crate::endpoint::Local;
use crate::error::{Error, Result};
use crate::free_tier::FreeTier;
use crate::gateway::oneshot::Link;
use crate::hermes::Supervisor;

/// One plugin as `hermes plugins list --json` reports it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PluginEntry {
    /// The plugin's name.
    pub name: String,
    /// Whether it is enabled.
    pub enabled: bool,
}

/// How a stop that leaves running work alone went ([`HermesOps::stop_gateway_when_idle`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    /// Nothing answers any more.
    Gone,
    /// The engine refused: work started since the look.
    Busy,
    /// It was told to stop and still answers after the wait.
    StillUp,
}

/// Hermes, as setup needs it.
#[async_trait]
pub trait HermesOps: Send + Sync {
    /// Hermes's version (`None` when it names none).
    ///
    /// # Errors
    /// `HermesMissing` when no `hermes` is installed.
    async fn version(&self) -> Result<Option<String>>;
    /// The profile's home directory.
    fn home(&self) -> PathBuf;
    /// A configuration value, `None` when unset.
    async fn config_get(&self, key: &str) -> Result<Option<Value>>;
    /// Set a configuration value. `value` is text; JSON objects and booleans are coerced by Hermes.
    async fn config_set(&self, key: &str, value: &str) -> Result<()>;
    /// Set several configuration values, in their order; an error when any was not set.
    async fn config_set_all(&self, writes: &[(String, Value)]) -> Result<()> {
        for (key, value) in writes {
            self.config_set(key, &crate::setup::text_of(value)).await?;
        }
        Ok(())
    }
    /// Remove a configuration value (`hermes config unset`), so the key reads as unset again.
    async fn config_unset(&self, key: &str) -> Result<()>;
    /// Every plugin Hermes knows.
    async fn plugins(&self) -> Result<Vec<PluginEntry>>;
    /// Whether the settings file lists the plugin as enabled; `None` when only the engine can say.
    fn enabled_in_file(&self, _name: &str) -> Option<bool> {
        None
    }
    /// What a gateway takes as it starts, as one number; `None` for an engine that is not started ahead of setup's answers.
    fn start_print(&self) -> Option<u64> {
        None
    }
    /// The gateway that runs started on `_taken`; not kept for one launched before `_at`.
    async fn vouch(&self, _taken: u64, _at: std::time::Instant) {}
    /// When this run launched the gateway that runs; `None` when that is not known.
    async fn launched(&self) -> Option<std::time::Instant> {
        None
    }
    /// What the gateway that runs now started on; `None` when it was not vouched for, or another one runs.
    async fn vouches(&self) -> Option<u64> {
        None
    }
    /// Enable a plugin (`hermes plugins enable`).
    async fn enable_plugin(&self, name: &str) -> Result<()>;
    /// Stop the gateway if it runs and start it again, so it loads the plugin and re-reads its secret sources.
    async fn restart_gateway(&self) -> Result<()>;
    /// Stop the gateway if it runs, ending its live work, and wait until it is gone, before setup replaces code it has
    /// loaded; the restart step starts a fresh one. `false` when it still answers after the wait.
    async fn stop_gateway(&self) -> Result<bool>;
    /// Start the gateway if none runs (`hermes gateway ensure`), on the code in place now; one that runs is left as it is.
    async fn start_gateway(&self) -> Result<()>;
    /// How much is working now, by the engine's own accounts: the gateway's live work (`hermes::control::active_work`: turns,
    /// room turns, cron runs, delegations) and the kanban workers (`kanban::running`), which are separate processes. An error
    /// when it cannot say.
    async fn working(&self) -> Result<u32>;
    /// Stop the gateway unless it has live work (`gateway stop` without `--yes`, which the engine refuses then) and wait
    /// until it is gone.
    async fn stop_gateway_when_idle(&self) -> Result<Stop>;
    /// Who runs the gateway now: nobody, this run of the app, or anyone else (`Supervisor::gateway_owner`).
    async fn gateway_owner(&self) -> crate::hermes::GatewayOwner;
    /// Whether the channels serve the gateway that runs (`Supervisor::gateway_admitted`): not one an earlier run left up.
    /// `true` when nothing a restart could change.
    async fn gateway_admitted(&self) -> bool {
        true
    }
    /// Restart the gateway so it reads a key saved since it started, but only when no turn is running (ending one is never silent).
    /// `true` when it restarted, `false` when it was left running (a turn is live) or this double does not restart.
    ///
    /// # Errors
    /// As [`HermesOps::restart_gateway`], when the restart itself failed.
    async fn restart_gateway_when_idle(&self) -> Result<bool> {
        Ok(false)
    }
    /// Nous's free tier as Hermes reports it (`free_tier.status`), asked on a link that declares itself the Desktop on this
    /// machine, because Hermes answers "claimable" only to that. Call it only after the user chose the free tier.
    async fn free_tier_status(&self) -> Result<FreeTier>;
    /// Ask Hermes to claim the free tier (`free_tier.provision`), the one call that reaches Nous's account service. Hermes
    /// applies its own rules (a first install, once per OS user); the answer carries Hermes's own reason when it did not.
    async fn free_tier_provision(&self) -> Result<FreeTier>;
    /// The models of `provider` that Hermes's catalogue lists as free (`model.options`), in the catalogue's order.
    async fn free_models(&self, provider: &str) -> Result<Vec<String>>;
    /// Every model `provider`'s row of Hermes's catalogue lists (`model.options`), in the catalogue's order: for a signed-in
    /// ChatGPT account the account's own list, which is the only one that names an account-gated model.
    async fn provider_models(&self, provider: &str) -> Result<Vec<String>>;
}

/// The real thing: Hermes's CLI through the supervisor's runner.
pub struct CliOps {
    sup: Arc<Supervisor>,
    home: PathBuf,
}

type Listed = std::collections::HashMap<PathBuf, (u64, Vec<PluginEntry>)>;

static LISTED: std::sync::LazyLock<tokio::sync::Mutex<Listed>> =
    std::sync::LazyLock::new(Default::default);

fn plugins_print(sup: &Supervisor, home: &Path) -> Option<u64> {
    use std::hash::{Hash, Hasher};
    let mut section = sup
        .settings_file(home)
        .ok()??
        .get("plugins")
        .cloned()
        .unwrap_or(Value::Null);
    if let Some(m) = section.as_object_mut() {
        m.remove("entries");
    }
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    section.to_string().hash(&mut hash);
    crate::hermes::discover::find_binary(sup.environment()).hash(&mut hash);
    let mut dirs: Vec<_> = std::fs::read_dir(plugins_dir(home))
        .ok()?
        .flatten()
        .map(|e| {
            let manifest = std::fs::read(e.path().join("plugin.yaml")).ok();
            (e.file_name(), manifest)
        })
        .collect();
    dirs.sort();
    dirs.hash(&mut hash);
    Some(hash.finish())
}

impl CliOps {
    /// Ops for the profile whose home is `home`.
    #[must_use]
    pub fn new(sup: Arc<Supervisor>, home: PathBuf) -> Self {
        Self { sup, home }
    }

    /// A short-lived link to this home's gateway (started when none runs).
    async fn link(&self, desktop_local: bool) -> Result<Link> {
        let limits = self.sup.limits();
        let endpoint = Local::new(self.sup.clone(), self.home.clone(), limits.clone());
        Link::open(
            &endpoint,
            desktop_local,
            limits.max_inbound_frame,
            limits.ensure_timeout + limits.cli_timeout,
        )
        .await
    }

    async fn run(&self, args: &[&str]) -> Result<crate::hermes::cli::Output> {
        let info = self.sup.info().await?;
        self.sup
            .cli()
            .run(
                &info.binary,
                &self.home,
                args,
                self.sup.limits().ensure_timeout,
            )
            .await
    }
}

impl CliOps {
    pub(crate) async fn set_each(&self, writes: &[(String, Value)]) -> Vec<Result<()>> {
        let held = self.sup.write_settings(&self.home, writes).await;
        let mut said = Vec::with_capacity(writes.len());
        for ((key, value), held) in writes.iter().zip(held) {
            said.push(if held {
                Ok(())
            } else {
                self.command_set(key, &crate::setup::text_of(value)).await
            });
        }
        said
    }

    async fn command_set(&self, key: &str, value: &str) -> Result<()> {
        let out = self.run(&["config", "set", key, value]).await?;
        if out.code != 0 {
            return Err(Error::Config(format!(
                "hermes refused {key}: {}",
                said(&out)
            )));
        }
        Ok(())
    }

    async fn listed_plugins(&self) -> Result<Vec<PluginEntry>> {
        let out = self.run(&["plugins", "list", "--json"]).await?;
        let list: Value = serde_json::from_str(out.stdout.trim())
            .map_err(|e| Error::Config(format!("hermes plugins list printed no JSON: {e}")))?;
        Ok(list
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|p| {
                        Some(PluginEntry {
                            name: p["name"].as_str()?.to_owned(),
                            enabled: p["status"].as_str() == Some("enabled"),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default())
    }
}

/// Whether a refused `config unset` refused only because the file does not set the key.
fn already_unset(out: &crate::hermes::cli::Output) -> bool {
    out.stdout.contains("Config key not set") || out.stderr.contains("Config key not set")
}

/// What a refused command said, for the log and Diagnostics (scrubbed there): the last lines of its output and its errors,
/// where the engine prints its reason on either.
fn said(out: &crate::hermes::cli::Output) -> String {
    let lines: Vec<&str> = out
        .stdout
        .lines()
        .chain(out.stderr.lines())
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    let text = lines[lines.len().saturating_sub(8)..].join(" | ");
    let mut cut: String = text.chars().take(1200).collect();
    if cut.len() < text.len() {
        cut.push('…');
    }
    format!("exit {}: {cut}", out.code)
}

#[async_trait]
impl HermesOps for CliOps {
    async fn version(&self) -> Result<Option<String>> {
        Ok(self.sup.info().await?.version)
    }

    fn home(&self) -> PathBuf {
        self.home.clone()
    }

    async fn config_get(&self, key: &str) -> Result<Option<Value>> {
        if let crate::hermes::Setting::Is(known) = self.sup.setting(&self.home, key)? {
            return Ok(known);
        }
        let out = self.run(&["config", "get", "--json", key]).await?;
        if out.code != 0 {
            return Ok(None); // "Config key not set"
        }
        let line = out.stdout.trim();
        serde_json::from_str(line)
            .map(Some)
            .map_err(|e| Error::Config(format!("hermes config get {key} printed no JSON: {e}")))
    }

    async fn config_set(&self, key: &str, value: &str) -> Result<()> {
        if let Some(value) = crate::hermes::typed(value) {
            let held = self
                .sup
                .write_settings(&self.home, &[(key.to_owned(), value)])
                .await;
            if held == [true] {
                return Ok(());
            }
        }
        self.command_set(key, value).await
    }

    async fn config_set_all(&self, writes: &[(String, Value)]) -> Result<()> {
        self.set_each(writes).await.into_iter().collect()
    }

    async fn config_unset(&self, key: &str) -> Result<()> {
        let out = self.run(&["config", "unset", key]).await?;
        if out.code != 0 && !already_unset(&out) {
            return Err(Error::Config(format!(
                "hermes refused to unset {key}: {}",
                said(&out)
            )));
        }
        Ok(())
    }

    async fn plugins(&self) -> Result<Vec<PluginEntry>> {
        let Some(now) = plugins_print(&self.sup, &self.home) else {
            return self.listed_plugins().await;
        };
        let mut known = LISTED.lock().await;
        if let Some((print, list)) = known.get(&self.home)
            && *print == now
        {
            return Ok(list.clone());
        }
        let list = self.listed_plugins().await?;
        if plugins_print(&self.sup, &self.home) == Some(now) {
            known.insert(self.home.clone(), (now, list.clone()));
        }
        Ok(list)
    }

    fn enabled_in_file(&self, name: &str) -> Option<bool> {
        let tree = self.sup.settings_file(&self.home).ok()??;
        Some(crate::bots::is_enabled(tree.get("plugins"), name))
    }

    fn start_print(&self) -> Option<u64> {
        if !cfg!(unix) {
            return None;
        }
        let tree = self.sup.settings_file(&self.home).ok()??;
        let env = match std::fs::read(self.home.join(".env")) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(_) => return None,
        };
        let child = self.sup.cli().environment();
        Some(super::early::start_print(&tree, &env, &child))
    }

    async fn vouch(&self, taken: u64, at: std::time::Instant) {
        self.sup.vouch(&self.home, taken, at).await;
    }

    async fn launched(&self) -> Option<std::time::Instant> {
        self.sup.launched(&self.home).await
    }

    async fn vouches(&self) -> Option<u64> {
        self.sup.vouches(&self.home).await
    }

    async fn enable_plugin(&self, name: &str) -> Result<()> {
        let out = self
            .run(&["plugins", "enable", name, "--no-allow-tool-override"])
            .await?;
        if out.code != 0 {
            return Err(Error::Setup(
                "hx.setup.plugin_install_failed",
                format!("hermes could not enable {name}: {}", said(&out)),
            ));
        }
        Ok(())
    }

    async fn restart_gateway(&self) -> Result<()> {
        self.sup.restart(&self.home, true).await.map(|_| ())
    }

    async fn stop_gateway(&self) -> Result<bool> {
        self.sup.stop(&self.home, true).await
    }

    async fn start_gateway(&self) -> Result<()> {
        self.sup.ensure_if_needed(&self.home).await?;
        let (sup, home) = (self.sup.clone(), self.home.clone());
        tokio::spawn(async move {
            let path = "/api/config?include_defaults=false";
            if let Err(e) = sup.rest(&home, path, None).await {
                tracing::debug!(error = %e, "the engine's HTTP side was not warmed");
            }
        });
        Ok(())
    }

    async fn working(&self) -> Result<u32> {
        if let Some(n) = crate::hermes::control::active_work(&self.home).await?
            && n > 0
        {
            return Ok(n);
        }
        Ok(crate::kanban::running(
            &crate::kanban::boards(&self.sup).await?,
        ))
    }

    async fn gateway_owner(&self) -> crate::hermes::GatewayOwner {
        self.sup.settled_gateway_owner(&self.home).await
    }

    async fn gateway_admitted(&self) -> bool {
        self.sup.gateway_admitted(&self.home).await
    }

    async fn stop_gateway_when_idle(&self) -> Result<Stop> {
        match self.sup.stop(&self.home, false).await {
            Ok(true) => Ok(Stop::Gone),
            Ok(false) => Ok(Stop::StillUp),
            Err(Error::Connector("hx.connectors.busy", _)) => Ok(Stop::Busy),
            Err(e) => Err(e),
        }
    }

    async fn restart_gateway_when_idle(&self) -> Result<bool> {
        match self.sup.restart(&self.home, false).await {
            Ok(_) => Ok(true),
            Err(Error::Connector("hx.connectors.busy", _)) => Ok(false),
            Err(e) => Err(e),
        }
    }

    async fn free_tier_status(&self) -> Result<FreeTier> {
        let answer = self
            .link(true)
            .await?
            .call("free_tier.status", &json!({}))
            .await?;
        serde_json::from_value(answer)
            .map_err(|e| Error::Config(format!("free_tier.status answered badly: {e}")))
    }

    async fn free_tier_provision(&self) -> Result<FreeTier> {
        let answer = self
            .link(true)
            .await?
            .call("free_tier.provision", &json!({}))
            .await?;
        serde_json::from_value(answer)
            .map_err(|e| Error::Config(format!("free_tier.provision answered badly: {e}")))
    }

    async fn free_models(&self, provider: &str) -> Result<Vec<String>> {
        let answer = self
            .link(false)
            .await?
            .call("model.options", &json!({"include_unconfigured": true}))
            .await?;
        Ok(free_models_of(&answer, provider))
    }

    async fn provider_models(&self, provider: &str) -> Result<Vec<String>> {
        let answer = self
            .link(false)
            .await?
            .call(
                "model.options",
                &json!({"include_unconfigured": true, "refresh": true}),
            )
            .await?;
        Ok(models_of(&answer, provider))
    }
}

/// The ids of every model `provider`'s row of a `model.options` answer lists.
#[must_use]
pub fn models_of(answer: &Value, provider: &str) -> Vec<String> {
    answer["providers"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["slug"].as_str() == Some(provider)))
        .and_then(|row| row["models"].as_array())
        .map(|m| {
            m.iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// The ids of `provider`'s models that a `model.options` answer lists as free: priced zero by the catalogue
/// (`pricing[id].free`), or tagged `:free` by the provider's own naming.
#[must_use]
pub fn free_models_of(answer: &Value, provider: &str) -> Vec<String> {
    let Some(row) = answer["providers"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["slug"].as_str() == Some(provider)))
    else {
        return Vec::new();
    };
    row["models"]
        .as_array()
        .map(|models| {
            models
                .iter()
                .filter_map(Value::as_str)
                .filter(|id| id.ends_with(":free") || row["pricing"][*id]["free"] == true)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// The directory a profile's plugins live in.
#[must_use]
pub fn plugins_dir(home: &Path) -> PathBuf {
    home.join("plugins")
}
