//! The engine against an in-memory Hermes: the flow, its settings, resuming and idempotence. The real CLI is exercised by
//! `tests/setup_live.rs` against a real Hermes.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::too_many_lines)]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use serde_json::{Value, json};

use super::install::Bundle;
use super::ops::{HermesOps, PluginEntry};
use super::{Answer, Setup, StepState, windows_gaps};
use crate::claude::{self, ClaudeCli, PROVIDER_ID, Probe};
use crate::commands::Json;
use crate::error::{Error, Result};
use crate::free_tier::FreeTier;
use crate::secrets::SecretStore;
use crate::secrets::store::MemoryStore;

struct Fake {
    home: PathBuf,
    missing: bool,
    config: Mutex<Value>,
    plugins: Mutex<Vec<PluginEntry>>,
    sets: Mutex<Vec<String>>,
    restarts: Mutex<u32>,
    /// What happened to the gateway, in order: `stop:` and `restart:`, each with the profile's boopis `__init__.py` at that
    /// moment (`plugin_marks`), so a test sees which code a stop and a restart met.
    gateway: Mutex<Vec<String>>,
    /// Whether the gateway refuses to stop (it still answers after the wait).
    stays_up: Mutex<bool>,
    /// What the next looks at the engine's work answer, in order (`working`); none left is 0, nothing working.
    working: Mutex<Vec<u32>>,
    /// How many of the next stops without `--yes` the engine refuses because work started since the look.
    busy_stops: Mutex<u32>,
    /// Who runs the gateway at the next looks, in order; none left is `owner`.
    owners: Mutex<Vec<crate::hermes::GatewayOwner>>,
    /// Who runs the gateway otherwise (this run, unless a test says).
    owner: Mutex<crate::hermes::GatewayOwner>,
    /// How many of the next restarts fail (the gateway does not come up).
    restart_failures: Mutex<u32>,
    /// What Hermes says about the free tier: the status before a claim, and after it.
    free: Mutex<FreeScript>,
    /// The free rows of the `OpenRouter` catalogue.
    catalogue: Mutex<Vec<String>>,
    /// The `ALIASES` the bundled Claude subscription plugin's `model_catalog.py` carries.
    claude_aliases: Mutex<Vec<&'static str>>,
    /// The models the signed-in ChatGPT account's own catalogue lists (`model.options`, `openai-codex`).
    chatgpt_models: Mutex<Vec<String>>,
    /// The engine's Gemini catalogue (`model.options`, `gemini`).
    gemini_models: Mutex<Vec<String>>,
    /// The xAI catalogue (`model.options`, `xai`).
    xai_models: Mutex<Vec<String>>,
    agy_models: Mutex<Vec<String>>,
}

/// A scripted Claude Code: what the look finds, and how many looks there were.
struct FakeClaude {
    probe: Mutex<Probe>,
    looks: Mutex<u32>,
}

impl FakeClaude {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            probe: Mutex::new(claude::assess(false, None, None)),
            looks: Mutex::new(0),
        })
    }
    /// Claude Code in one of the states: `auth` is its `auth status` JSON.
    fn is(&self, installed: bool, version: &str, auth: Option<&Value>) {
        *self.probe.lock().unwrap() = claude::assess(installed, Some(version), auth);
    }
    fn signed_in(&self, version: &str) {
        self.is(
            true,
            version,
            Some(&json!({"loggedIn": true, "authMethod": "claude.ai", "subscriptionType": "max"})),
        );
    }
}

#[async_trait]
impl ClaudeCli for FakeClaude {
    async fn probe(&self) -> Probe {
        *self.looks.lock().unwrap() += 1;
        self.probe.lock().unwrap().clone()
    }
}

/// A scripted Hermes for the free tier (no gateway, no Nous).
#[derive(Default)]
struct FreeScript {
    before: FreeTier,
    after: FreeTier,
    claimed: bool,
    statuses: u32,
    provisions: u32,
}

impl Fake {
    /// The profile's copy of the boopis plugin as the gateway would load it now: its `__init__.py`, or `none`.
    fn plugin_marks(&self) -> String {
        std::fs::read_to_string(self.home.join("plugins").join("boopis").join("__init__.py"))
            .map_or_else(|_| "none".to_owned(), |t| t.trim().to_owned())
    }

    /// What boopis's runtime leaves in the profile (`install::install_runtime_plugins`): the Claude subscription plugin's
    /// directory, named by its manifest, with its model catalogue, listed by the engine as an enabled model provider.
    fn bundled_claude(&self) {
        let dir = super::ops::plugins_dir(&self.home).join(PROVIDER_ID);
        std::fs::create_dir_all(&dir).unwrap();
        let rows = self
            .claude_aliases
            .lock()
            .unwrap()
            .iter()
            .map(|a| format!("    '{a}': 'claude-{a}-x',\n"))
            .collect::<Vec<_>>()
            .concat();
        std::fs::write(
            dir.join("model_catalog.py"),
            format!(
                "CONTEXT_WINDOWS = {{'claude-x': 1}}\nALIASES = {{\n{rows}}}\nOTHER = {{'k': 1}}\n"
            ),
        )
        .unwrap();
        self.plugins.lock().unwrap().push(PluginEntry {
            name: PROVIDER_ID.into(),
            enabled: true,
        });
    }

    fn new(home: PathBuf, config: Value) -> Arc<Self> {
        Arc::new(Self {
            home,
            missing: false,
            config: Mutex::new(config),
            plugins: Mutex::new(Vec::new()),
            sets: Mutex::new(Vec::new()),
            restarts: Mutex::new(0),
            gateway: Mutex::new(Vec::new()),
            stays_up: Mutex::new(false),
            working: Mutex::new(Vec::new()),
            busy_stops: Mutex::new(0),
            owners: Mutex::new(Vec::new()),
            owner: Mutex::new(crate::hermes::GatewayOwner::ThisRun),
            restart_failures: Mutex::new(0),
            free: Mutex::new(FreeScript::default()),
            catalogue: Mutex::new(Vec::new()),
            claude_aliases: Mutex::new(vec!["sonnet", "haiku", "opus", "fable"]),
            chatgpt_models: Mutex::new(vec!["gpt-6-luna".into(), "gpt-6-sol".into()]),
            // the engine's own static list: Hydrogen and Carbon are there, Neon is not
            gemini_models: Mutex::new(
                [
                    "gemini-3.8-flash",
                    "gemini-4-hydrogen",
                    "gemini-4-carbon",
                    "gemini-4-argon",
                ]
                .map(Into::into)
                .to_vec(),
            ),
            xai_models: Mutex::new(["grok-4.6", "grok-4.7"].map(Into::into).to_vec()),
            // what the plugin's `agy models` might list: effort in the slug, other labs' models beside Gemini's
            agy_models: Mutex::new(
                [
                    "gemini-3.8-flash-low",
                    "gemini-4-neon-high",
                    "gemini-4-hydrogen-low",
                    "gemini-4-carbon-high",
                    "claude-opus-4-6-thinking",
                ]
                .map(Into::into)
                .to_vec(),
            ),
        })
    }
}

#[async_trait]
impl HermesOps for Fake {
    async fn version(&self) -> Result<Option<String>> {
        if self.missing {
            Err(Error::HermesMissing)
        } else {
            Ok(Some("0.23.2".into()))
        }
    }
    fn home(&self) -> PathBuf {
        self.home.clone()
    }
    async fn config_get(&self, key: &str) -> Result<Option<Value>> {
        let cfg = self.config.lock().unwrap();
        let mut at = &*cfg;
        for part in key.split('.') {
            match at.get(part) {
                Some(v) => at = v,
                None => return Ok(None),
            }
        }
        Ok(Some(at.clone()))
    }
    async fn config_set(&self, key: &str, value: &str) -> Result<()> {
        self.sets.lock().unwrap().push(key.to_owned());
        let parsed = serde_json::from_str::<Value>(value).unwrap_or_else(|_| json!(value));
        let mut cfg = self.config.lock().unwrap();
        let mut at = &mut *cfg;
        let parts: Vec<&str> = key.split('.').collect();
        for part in &parts[..parts.len() - 1] {
            at = at
                .as_object_mut()
                .unwrap()
                .entry(*part)
                .or_insert_with(|| json!({}));
        }
        at[parts[parts.len() - 1]] = parsed;
        Ok(())
    }
    async fn config_unset(&self, key: &str) -> Result<()> {
        self.sets.lock().unwrap().push(format!("unset {key}"));
        let mut cfg = self.config.lock().unwrap();
        let mut at = &mut *cfg;
        let parts: Vec<&str> = key.split('.').collect();
        for part in &parts[..parts.len() - 1] {
            match at.get_mut(*part) {
                Some(v) => at = v,
                None => return Ok(()),
            }
        }
        if let Some(o) = at.as_object_mut() {
            o.remove(parts[parts.len() - 1]);
        }
        Ok(())
    }
    async fn plugins(&self) -> Result<Vec<PluginEntry>> {
        Ok(self.plugins.lock().unwrap().clone())
    }
    async fn enable_plugin(&self, name: &str) -> Result<()> {
        let mut list = self.plugins.lock().unwrap();
        list.retain(|p| p.name != name);
        list.push(PluginEntry {
            name: name.to_owned(),
            enabled: true,
        });
        Ok(())
    }
    async fn restart_gateway(&self) -> Result<()> {
        let mut failures = self.restart_failures.lock().unwrap();
        if *failures > 0 {
            *failures -= 1;
            return Err(Error::Unavailable("the gateway did not start".into()));
        }
        *self.restarts.lock().unwrap() += 1;
        self.gateway
            .lock()
            .unwrap()
            .push(format!("restart:{}", self.plugin_marks()));
        Ok(())
    }
    async fn stop_gateway(&self) -> Result<bool> {
        self.gateway
            .lock()
            .unwrap()
            .push(format!("stop:{}", self.plugin_marks()));
        Ok(!*self.stays_up.lock().unwrap())
    }
    async fn start_gateway(&self) -> Result<()> {
        self.gateway
            .lock()
            .unwrap()
            .push(format!("start:{}", self.plugin_marks()));
        Ok(())
    }
    async fn working(&self) -> Result<u32> {
        let mut next = self.working.lock().unwrap();
        let n = if next.is_empty() { 0 } else { next.remove(0) };
        self.gateway.lock().unwrap().push(format!("working:{n}"));
        Ok(n)
    }
    async fn gateway_owner(&self) -> crate::hermes::GatewayOwner {
        let mut next = self.owners.lock().unwrap();
        if next.is_empty() {
            *self.owner.lock().unwrap()
        } else {
            next.remove(0)
        }
    }
    async fn stop_gateway_when_idle(&self) -> Result<super::ops::Stop> {
        let mut busy = self.busy_stops.lock().unwrap();
        if *busy > 0 {
            *busy -= 1;
            self.gateway.lock().unwrap().push("busy".to_owned());
            return Ok(super::ops::Stop::Busy);
        }
        self.gateway
            .lock()
            .unwrap()
            .push(format!("stop:{}", self.plugin_marks()));
        Ok(if *self.stays_up.lock().unwrap() {
            super::ops::Stop::StillUp
        } else {
            super::ops::Stop::Gone
        })
    }
    async fn free_tier_status(&self) -> Result<FreeTier> {
        let mut f = self.free.lock().unwrap();
        f.statuses += 1;
        Ok(if f.claimed {
            f.after.clone()
        } else {
            f.before.clone()
        })
    }
    async fn free_tier_provision(&self) -> Result<FreeTier> {
        let mut f = self.free.lock().unwrap();
        f.provisions += 1;
        f.claimed = true;
        Ok(f.after.clone())
    }
    async fn free_models(&self, provider: &str) -> Result<Vec<String>> {
        assert_eq!(provider, "openrouter");
        Ok(self.catalogue.lock().unwrap().clone())
    }
    async fn provider_models(&self, provider: &str) -> Result<Vec<String>> {
        Ok(match provider {
            "openai-codex" | "openai-api" => self.chatgpt_models.lock().unwrap().clone(),
            "gemini" => self.gemini_models.lock().unwrap().clone(),
            "xai" | "xai-oauth" | "grok-acp" => self.xai_models.lock().unwrap().clone(),
            "antigravity-agy" => self.agy_models.lock().unwrap().clone(),
            other => panic!("setup asked the catalogue of {other}"),
        })
    }
}

struct Rig {
    dir: tempfile::TempDir,
    fake: Arc<Fake>,
    claude: Arc<FakeClaude>,
    store: Arc<MemoryStore>,
    bundle: Bundle,
}

fn rig(config: Value) -> Rig {
    let dir = tempfile::tempdir().unwrap();
    let plugin = dir.path().join("bundle");
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(plugin.join("plugin.yaml"), "name: boopis\nversion: 0.1.0\n").unwrap();
    std::fs::write(plugin.join("__init__.py"), "").unwrap();
    let hx = dir.path().join("hx-bin");
    std::fs::write(&hx, "hx").unwrap();
    let home = dir.path().join("home");
    std::fs::create_dir_all(&home).unwrap();
    Rig {
        fake: Fake::new(home, config),
        claude: FakeClaude::new(),
        store: Arc::new(MemoryStore::default()),
        bundle: Bundle {
            plugin_dir: Some(plugin),
            hx: Some(hx),
        },
        dir,
    }
}

impl Rig {
    fn setup(&self) -> Setup {
        let chatgpt = crate::chatgpt::ChatGpt::new(
            self.store.clone(),
            Arc::new(NoNetwork),
            crate::chatgpt::Timing {
                signin: std::time::Duration::from_mins(15),
                refresh_ahead: std::time::Duration::from_mins(30),
                refresh_every: std::time::Duration::from_mins(5),
            },
        );
        Setup::new(self.fake.clone(), self.store.clone(), self.bundle.clone())
            .with_claude(self.claude.clone())
            .with_chatgpt(Arc::new(chatgpt))
    }
}

/// Setup reads the ChatGPT sign-in from the keychain and never reaches OpenAI.
struct NoNetwork;

impl crate::chatgpt::oauth::Transport for NoNetwork {
    fn post(
        &self,
        url: &str,
        _: &str,
        _: &str,
    ) -> std::result::Result<crate::chatgpt::oauth::Reply, String> {
        panic!("setup asked {url}: it must not reach the network");
    }
}

fn answer(form_id: &str, values: Value, secrets: Value) -> Answer {
    Answer {
        form_id: form_id.into(),
        cancelled: false,
        values: Json(values),
        secrets: Json(secrets),
    }
}

fn state_of(s: &super::Status, id: &str) -> StepState {
    s.steps.iter().find(|x| x.id == id).unwrap().state
}

const KEY: &str = "sk-setup-secret-value-123";

fn main_provider() -> Value {
    json!({"providers": {"main": {"api": "http://127.0.0.1:1/v1", "models": {"fake-a": {}}}}})
}

#[tokio::test]
async fn a_missing_hermes_shows_the_command_and_installs_nothing() {
    let mut r = rig(json!({}));
    Arc::get_mut(&mut r.fake).unwrap().missing = true;
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(state_of(&s, "hermes"), StepState::Blocked);
    assert!(
        s.install_command
            .unwrap()
            .contains("hermes-agent.nousresearch.com")
    );
    assert!(
        !s.done && s.steps.len() == 2,
        "only hermes and the pending receipt"
    );
    assert!(
        !r.fake.home.join("plugins").exists(),
        "nothing was installed"
    );
}

#[tokio::test]
async fn the_whole_flow_settings_applied_with_no_question_then_a_choice_and_a_key() {
    let r = rig(main_provider());
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(state_of(&s, "plugin"), StepState::Done);
    assert_eq!(state_of(&s, "hx"), StepState::Done);
    // the engine settings are a step of their own: applied with no form, recorded as done (ADR-0006 amended)
    assert_eq!(state_of(&s, "config"), StepState::Done);
    let config = s.steps.iter().find(|x| x.id == "config").unwrap();
    assert_eq!(config.detail, "3 settings changed");
    assert_ne!(
        s.form.as_ref().map(|f| f.form_id.as_str()),
        Some("setup.config")
    );
    assert!(r.fake.home.join("plugins/boopis/__init__.py").is_file());
    assert_eq!(
        r.fake
            .config_get("tools.tool_search.enabled")
            .await
            .unwrap()
            .unwrap(),
        json!("off")
    );
    assert_eq!(
        r.fake
            .config_get("delegation.backend")
            .await
            .unwrap()
            .unwrap(),
        json!("boopis")
    );
    assert_eq!(
        r.fake
            .config_get("plugins.entries.boopis.allow_gateway_injection")
            .await
            .unwrap()
            .unwrap(),
        json!(true)
    );
    let ladder = s.form.unwrap();
    assert_eq!(ladder.form_id, "setup.ladder");
    assert!(ladder.schema.0.to_string().contains("main/fake-a"));

    let s = r
        .setup()
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "main/fake-a"}),
            json!({}),
        )))
        .await
        .unwrap();
    let cred = s.form.unwrap();
    assert_eq!(
        (cred.form_id.as_str(), cred.sensitive),
        ("setup.credential.main", true)
    );
    assert!(
        r.store
            .get("boopis.provider.main", "api_key")
            .unwrap()
            .is_none()
    );

    // a fresh engine over the same home resumes: the state file carries the open form
    let s = r
        .setup()
        .advance(Some(answer(
            "setup.credential.main",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap();
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert_eq!(
        r.store
            .get("boopis.provider.main", "api_key")
            .unwrap()
            .as_deref(),
        Some(KEY)
    );
    let env = crate::secrets::refs::SecretRef::provider_key("main").env_name();
    assert_eq!(
        r.fake
            .config_get("providers.main.key_env")
            .await
            .unwrap()
            .unwrap(),
        json!(env)
    );
    assert_eq!(
        r.fake
            .config_get(&format!("secrets.boopis_host.env.{env}"))
            .await
            .unwrap()
            .unwrap(),
        json!("secret://provider.main/api_key")
    );
    assert_eq!(
        r.fake
            .config_get("plugins.entries.boopis.settings.ladder")
            .await
            .unwrap()
            .unwrap(),
        json!({"tiers": [{"name": "fake-a", "model": "main/fake-a"}]})
    );
    assert_eq!(
        *r.fake.restarts.lock().unwrap(),
        1,
        "one restart at the end, not one per change"
    );
    let receipt = s.receipt.as_ref().unwrap().lines.join("\n");
    assert!(
        receipt.contains("fake-a on main") || receipt.contains("one tier"),
        "{receipt}"
    );
    let on_disk = std::fs::read_to_string(super::state::path(&r.fake.home)).unwrap();
    assert!(
        !on_disk.contains(KEY) && !format!("{receipt}{s:?}").contains(KEY),
        "a secret never lands in state, status or receipt"
    );
}

#[tokio::test]
async fn running_it_again_changes_nothing() {
    let r = rig(main_provider());
    let _ = r.setup().advance(None).await.unwrap();
    let _ = r.setup().advance(None).await.unwrap();
    let _ = r
        .setup()
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "main/fake-a"}),
            json!({}),
        )))
        .await
        .unwrap();
    let _ = r
        .setup()
        .advance(Some(answer(
            "setup.credential.main",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap();
    let (sets, restarts) = (
        r.fake.sets.lock().unwrap().len(),
        *r.fake.restarts.lock().unwrap(),
    );
    let again = r.setup().advance(None).await.unwrap();
    assert!(again.done && again.steps.iter().all(|s| s.state == StepState::Done));
    assert_eq!(
        (
            r.fake.sets.lock().unwrap().len(),
            *r.fake.restarts.lock().unwrap()
        ),
        (sets, restarts)
    );
}

/// Setup run to the end: the settings (no question), a model and its key, as a person does it the first time.
async fn finished(r: &Rig) {
    let _ = r.setup().advance(None).await.unwrap();
    for (form, values, secrets) in [
        ("setup.ladder", json!({"choice": "main/fake-a"}), json!({})),
        ("setup.credential.main", json!({}), json!({"value": KEY})),
    ] {
        let _ = r
            .setup()
            .advance(Some(answer(form, values, secrets)))
            .await
            .unwrap();
    }
    assert!(!r.setup().check().await.unwrap().needed);
    r.fake.gateway.lock().unwrap().clear();
}

/// B27: an app update whose plugin keeps `version: 0.1.0` (every release so far) but changes its code. `assess` sees it (the
/// host updates by itself, below); when the screen runs anyway (a failed update's Set up, or another need), its plugin step
/// stops the gateway before the swap (no process runs two releases at once), replaces the copy and starts the gateway again
/// on the new code, and says so in the receipt.
#[tokio::test]
async fn an_update_with_new_plugin_code_at_the_same_version_is_installed_and_loaded() {
    let r = rig(main_provider());
    finished(&r).await;
    let bundle = r.bundle.plugin_dir.clone().unwrap();
    std::fs::write(bundle.join("__init__.py"), "V = '0.1.9'\n").unwrap();
    std::fs::create_dir_all(bundle.join("bots")).unwrap();
    std::fs::write(
        bundle.join("bots").join("guides.py"),
        "NAME = 'boopis-handoffs'\n",
    )
    .unwrap();
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(
        update && check.reason == "the app carries a newer plugin",
        "{}",
        check.reason
    );

    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    let plugin = s.steps.iter().find(|x| x.id == "plugin").unwrap();
    assert!(
        plugin
            .detail
            .contains("replaced with the copy this app carries (version 0.1.0)"),
        "{}",
        plugin.detail
    );
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        ["stop:", "restart:V = '0.1.9'"],
        "stopped on the old code before the swap, started on the new one after it"
    );
    let copy = r.fake.home.join("plugins").join("boopis");
    assert!(copy.join("bots").join("guides.py").is_file());
    assert!(!r.setup().assess().await.unwrap().1, "one run is enough");
}

#[tokio::test]
async fn a_new_hx_is_placed_and_the_gateway_restarted() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(r.bundle.hx.as_ref().unwrap(), "hx 0.1.9").unwrap();
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(
        update && check.reason == "the app carries a newer hx",
        "{}",
        check.reason
    );
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        std::fs::read_to_string(super::install::hx_target(&r.fake.home)).unwrap(),
        "hx 0.1.9"
    );
    assert_eq!(
        r.fake.gateway.lock().unwrap().len(),
        1,
        "one restart, no stop: the plugin did not change"
    );
    assert!(!r.setup().assess().await.unwrap().1);
}

#[tokio::test]
async fn a_gateway_that_does_not_stop_keeps_its_plugin() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.stays_up.lock().unwrap() = true;
    let s = r.setup().advance(None).await.unwrap();
    let plugin = s.steps.iter().find(|x| x.id == "plugin").unwrap();
    assert_eq!(
        (plugin.state, plugin.code.as_deref()),
        (StepState::Blocked, Some("hx.setup.plugin_install_failed"))
    );
    assert_eq!(
        r.fake.plugin_marks(),
        "",
        "nothing was written under a running gateway"
    );
    // the person retries once it stopped
    *r.fake.stays_up.lock().unwrap() = false;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(r.fake.plugin_marks(), "V = 'new'");
}

/// Waits short enough for a test.
fn quick() -> super::update::Waits {
    super::update::Waits {
        every: std::time::Duration::from_millis(1),
        longest: std::time::Duration::from_secs(5),
    }
}

/// The owner's second decision of 23 November 2026: the update never stops the gateway over running work. While a turn runs
/// the app's links dial (the app runs on the earlier plugin) and the app says it waits; as soon as nothing works, it updates.
#[tokio::test]
async fn the_update_waits_while_a_turn_runs_and_updates_once_nothing_works() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.working.lock().unwrap() = vec![1, 2, 0];
    let gate = crate::endpoint::Gate::default();
    let watch = gate.clone();
    let said = Mutex::new(Vec::new());
    let notice = r
        .setup()
        .update(gate.close(), quick(), &|n| {
            said.lock().unwrap().push((n, watch.is_open()));
        })
        .await;
    assert_eq!(
        *said.lock().unwrap(),
        [(
            super::update::Notice::Waiting("Updating once the bots are done.".into()),
            true
        )],
        "said once, with the app's links free to dial the earlier plugin meanwhile"
    );
    assert_eq!(
        notice,
        Some(super::update::Notice::Done(
            "Updated the engine's plugin to this version.".into()
        ))
    );
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        [
            "working:1",
            "working:2",
            "working:0",
            "working:0",
            "stop:",
            "start:V = 'new'"
        ],
        "no stop while a turn ran; one once nothing did"
    );
    assert!(gate.is_open());
}

#[tokio::test]
async fn a_turn_that_starts_between_the_look_and_the_stop_sends_the_update_back_to_waiting() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.busy_stops.lock().unwrap() = 1; // the engine refuses the stop without `--yes`
    let said = Mutex::new(Vec::new());
    let notice = r
        .setup()
        .update(crate::endpoint::Gate::default().close(), quick(), &|n| {
            said.lock().unwrap().push(n);
        })
        .await;
    assert_eq!(said.lock().unwrap().len(), 1, "it said it waits");
    assert!(matches!(notice, Some(super::update::Notice::Done(_))));
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        [
            "working:0",
            "busy",
            "working:0",
            "working:0",
            "stop:",
            "start:V = 'new'"
        ],
        "nothing written while the engine refused"
    );
}

#[tokio::test]
async fn bots_that_work_the_whole_time_leave_everything_as_it_is_until_the_next_start() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.working.lock().unwrap() = vec![1; 10_000];
    let waits = super::update::Waits {
        every: std::time::Duration::from_millis(1),
        longest: std::time::Duration::from_millis(30),
    };
    let notice = r
        .setup()
        .update(crate::endpoint::Gate::default().close(), waits, &|_| {})
        .await;
    assert_eq!(
        notice,
        Some(super::update::Notice::Later(
            super::update::LATER_LINE.into()
        ))
    );
    assert_eq!(r.fake.plugin_marks(), "", "the earlier copy is untouched");
    assert!(
        !r.fake
            .gateway
            .lock()
            .unwrap()
            .iter()
            .any(|e| e.starts_with("stop") || e == "busy"),
        "the gateway was never stopped"
    );
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(
        !check.needed && update,
        "the next start updates by itself again: {}",
        check.reason
    );
}

/// The usual case after an upgrade: the gateway an earlier session of boopis started is still running (it outlives the app).
/// It is boopis's own (`GatewayOwner::ThisInstall`, proven by the app's lock folder in its environment), so the update
/// waits until nothing works, stops it without `--yes`, puts the code in place and starts it again.
#[tokio::test]
async fn an_earlier_sessions_gateway_proven_boopiss_is_updated_once_idle() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.owner.lock().unwrap() = crate::hermes::GatewayOwner::ThisInstall;
    *r.fake.working.lock().unwrap() = vec![1, 0];
    let said = Mutex::new(Vec::new());
    let notice = r
        .setup()
        .update(crate::endpoint::Gate::default().close(), quick(), &|n| {
            said.lock().unwrap().push(n);
        })
        .await;
    assert_eq!(
        *said.lock().unwrap(),
        [super::update::Notice::Waiting(
            super::update::WAITING_LINE.into()
        )]
    );
    assert!(
        matches!(notice, Some(super::update::Notice::Done(_))),
        "{notice:?}"
    );
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        [
            "working:1",
            "working:0",
            "working:0",
            "stop:",
            "start:V = 'new'"
        ],
        "no stop while a bot worked; then stopped without `--yes`, swapped, started"
    );
}

/// The release smoke's case, and `--engine existing`: the update never stops a gateway boopis did not start. It says so,
/// leaves the gateway and its files as they are, and keeps looking.
#[tokio::test]
async fn a_gateway_boopis_did_not_start_is_never_stopped() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.owner.lock().unwrap() = crate::hermes::GatewayOwner::Other;
    let gate = crate::endpoint::Gate::default();
    let watch = gate.clone();
    let said = Mutex::new(Vec::new());
    let waits = super::update::Waits {
        every: std::time::Duration::from_millis(1),
        longest: std::time::Duration::from_millis(30),
    };
    let notice = r
        .setup()
        .update(gate.close(), waits, &|n| {
            said.lock().unwrap().push((n, watch.is_open()));
        })
        .await;
    assert_eq!(
        *said.lock().unwrap(),
        [(
            super::update::Notice::Waiting(super::update::NOT_OURS_LINE.into()),
            true
        )],
        "said plainly, with the app's links free to use the engine that runs"
    );
    assert_eq!(
        notice,
        Some(super::update::Notice::Later(
            super::update::NOT_OURS_LATER_LINE.into()
        ))
    );
    assert!(
        r.fake.gateway.lock().unwrap().is_empty(),
        "never stopped, never started, its work never even looked at: {:?}",
        r.fake.gateway.lock().unwrap()
    );
    assert_eq!(r.fake.plugin_marks(), "", "its files are as they were");
    assert!(gate.is_open());
    assert!(
        r.setup().assess().await.unwrap().1,
        "the next start tries again"
    );
}

#[tokio::test]
async fn once_boopis_starts_the_engine_itself_the_waiting_update_goes_ahead() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    // a gateway boopis did not start, then it ended and this run's link started its own
    *r.fake.owners.lock().unwrap() = vec![
        crate::hermes::GatewayOwner::Other,
        crate::hermes::GatewayOwner::Other,
    ];
    let notice = r
        .setup()
        .update(crate::endpoint::Gate::default().close(), quick(), &|_| {})
        .await;
    assert!(
        matches!(notice, Some(super::update::Notice::Done(_))),
        "{notice:?}"
    );
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        ["working:0", "working:0", "stop:", "start:V = 'new'"]
    );
}

#[tokio::test]
async fn with_no_gateway_running_the_code_is_put_in_place_without_a_stop() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.owner.lock().unwrap() = crate::hermes::GatewayOwner::Nobody;
    let notice = r
        .setup()
        .update(crate::endpoint::Gate::default().close(), quick(), &|_| {})
        .await;
    assert!(matches!(notice, Some(super::update::Notice::Done(_))));
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        ["working:0", "start:V = 'new'"]
    );
}

/// The owner's decision of 23 November 2026: an install set up before updates the engine's code by itself, with no screen.
#[tokio::test]
async fn an_install_set_up_before_updates_by_itself_with_no_screen() {
    let r = rig(main_provider());
    finished(&r).await;
    let bundle = r.bundle.plugin_dir.clone().unwrap();
    std::fs::write(bundle.join("__init__.py"), "V = '0.1.10'\n").unwrap();
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(!check.needed && update, "{}", check.reason);
    assert!(
        !r.setup().check().await.unwrap().needed,
        "the UI is told: no screen"
    );

    let gate = crate::endpoint::Gate::default();
    let closed = gate.close();
    let said = Mutex::new(Vec::new());
    let notice = r
        .setup()
        .update(closed, quick(), &|n| said.lock().unwrap().push(n))
        .await;
    assert_eq!(
        notice,
        Some(super::update::Notice::Done(
            "Updated the engine's plugin to this version.".into()
        ))
    );
    assert!(
        said.lock().unwrap().is_empty(),
        "nothing was working: no wait to announce"
    );
    assert!(gate.is_open(), "the app's links dial again");
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        ["working:0", "stop:", "start:V = '0.1.10'"],
        "nothing working, so stopped on the old code without ending anything, and started on the new"
    );
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(!check.needed && !update, "{}", check.reason);
    // and a newer hx alone is the same kind of update, with its own line
    std::fs::write(r.bundle.hx.as_ref().unwrap(), "hx 0.1.10").unwrap();
    assert!(r.setup().assess().await.unwrap().1);
    assert_eq!(
        r.setup().update(gate.close(), quick(), &|_| {}).await,
        Some(super::update::Notice::Done(
            "Updated the hx tool to this version.".into()
        ))
    );
}

#[tokio::test]
async fn a_first_install_and_any_other_need_still_show_the_screen() {
    let r = rig(main_provider());
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(check.needed && !update, "{}", check.reason);
    assert_eq!(check.reason, "the boopis plugin is not installed");
    // set up before, but something else needs the screen too: the screen, whose plugin step updates the code as well
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    r.fake
        .plugins
        .lock()
        .unwrap()
        .retain(|p| p.name != "boopis");
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(check.needed && !update, "{}", check.reason);
    assert_eq!(check.reason, "the boopis plugin is not enabled");
}

/// Fail closed: the earlier code stays, the gate opens, the failure is said and recorded, and the screen's Set up is the way
/// to try again (the next check shows it; a finished screen run clears the record).
#[tokio::test]
async fn a_failed_update_keeps_the_old_copy_and_offers_the_screen() {
    let r = rig(main_provider());
    finished(&r).await;
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
    *r.fake.stays_up.lock().unwrap() = true;
    let gate = crate::endpoint::Gate::default();
    let notice = r.setup().update(gate.close(), quick(), &|_| {}).await;
    assert_eq!(
        notice,
        Some(super::update::Notice::Failed(
            "boopis could not update the engine's plugin, so it keeps using the earlier one. Choose Set up to try again."
                .into()
        ))
    );
    assert!(gate.is_open());
    assert_eq!(
        r.fake.plugin_marks(),
        "",
        "the earlier copy is still in place"
    );
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(
        check.needed && !update,
        "the screen this time: {}",
        check.reason
    );
    assert_eq!(
        check.reason,
        "the last update of the engine's code did not finish"
    );
    *r.fake.stays_up.lock().unwrap() = false;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(r.fake.plugin_marks(), "V = 'new'");
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(!check.needed && !update, "{}", check.reason);
}

/// A setup state from 0.1.10 or earlier that recorded "Not now" on the old consent form is read as not yet applied: the next
/// setup applies the three settings with no question and records them as applied.
#[tokio::test]
async fn an_old_decline_is_read_as_not_yet_applied_and_the_settings_are_applied() {
    let r = rig(json!({"providers": {}}));
    let file = super::state::path(&r.fake.home);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(
        &file,
        json!({"schema_version": super::state::VERSION, "consent": "declined"}).to_string(),
    )
    .unwrap();
    assert_eq!(
        super::state::load(&r.fake.home).unwrap().consent,
        super::state::Consent::Declined,
        "the old file reads"
    );
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(state_of(&s, "config"), StepState::Done);
    assert_ne!(
        s.form.as_ref().map(|f| f.form_id.as_str()),
        Some("setup.config")
    );
    assert_eq!(
        r.fake
            .config_get("tools.tool_search.enabled")
            .await
            .unwrap()
            .unwrap(),
        json!("off")
    );
    assert_eq!(
        super::state::load(&r.fake.home).unwrap().consent,
        super::state::Consent::Granted
    );
    // the three settings were written by the step
    let keys: Vec<String> = r.fake.sets.lock().unwrap().clone();
    for key in [
        "tools.tool_search.enabled",
        "delegation.backend",
        "plugins.entries.boopis.allow_gateway_injection",
    ] {
        assert!(keys.iter().any(|k| k == key), "{key} in {keys:?}");
    }
}

#[tokio::test]
async fn an_answer_to_another_form_is_refused() {
    let r = rig(json!({}));
    let _ = r.setup().advance(None).await.unwrap();
    // the old consent form is never open any more (its settings are applied with no question)
    let e = r
        .setup()
        .advance(Some(answer("setup.config", json!({}), json!({}))))
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.setup.invalid_answer");
    let e = r
        .setup()
        .advance(Some(answer(
            "setup.credential.main",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.setup.invalid_answer");
    assert!(
        r.store
            .get("boopis.provider.main", "api_key")
            .unwrap()
            .is_none(),
        "a refused answer stores nothing"
    );
}

#[tokio::test]
async fn claude_is_the_default_ladder_when_a_key_is_there() {
    let r = rig(
        json!({"tools": {"tool_search": {"enabled": "off"}}, "delegation": {"backend": "boopis"},
        "plugins": {"entries": {"boopis": {"allow_gateway_injection": true}}}}),
    );
    std::fs::write(
        r.fake.home.join(".env"),
        "ANTHROPIC_API_KEY=sk-ant-x\n# c\nEMPTY=\n",
    )
    .unwrap();
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    let models = s.steps.iter().find(|x| x.id == "models").unwrap();
    assert!(models.detail.contains("Claude ladder"));
    assert!(
        r.fake
            .config_get("plugins.entries.boopis.settings.ladder")
            .await
            .unwrap()
            .is_none(),
        "the plugin's default stands"
    );
}

#[tokio::test]
async fn a_key_saved_for_anthropic_is_bound_to_its_own_variable() {
    let r = rig(json!({}));
    r.store
        .set("boopis.provider.anthropic", "api_key", KEY)
        .unwrap();
    let _ = r.setup().advance(None).await.unwrap();
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake
            .config_get("secrets.boopis_host.env.ANTHROPIC_API_KEY")
            .await
            .unwrap()
            .unwrap(),
        json!("secret://provider.anthropic/api_key")
    );
}

#[tokio::test]
async fn a_build_without_the_plugin_says_so() {
    let mut r = rig(json!({}));
    r.bundle.plugin_dir = None;
    let s = r.setup().advance(None).await.unwrap();
    let step = s.steps.iter().find(|x| x.id == "plugin").unwrap();
    assert_eq!(
        (step.state, step.code.as_deref()),
        (StepState::Blocked, Some("hx.setup.no_bundle"))
    );
}

/// What a finished setup leaves in the profile's home, as the e2e fixtures write it (`tests/e2e/setup-done.json`).
const E2E_SETUP_DONE: &str = include_str!("../../../../../tests/e2e/setup-done.json");

/// A home the e2e stack prepared: the bundle's plugin copied in and enabled, as `tests/e2e/stack.py` does (the same tree,
/// without tests and caches). The stack places no `hx` in the home: its plugin finds its own.
fn a_home_with_the_plugin(r: &Rig) {
    let home = r.fake.home.clone();
    super::install::install_plugin(r.bundle.plugin_dir.as_ref().unwrap(), &home).unwrap();
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "boopis".into(),
        enabled: true,
    });
}

#[tokio::test]
async fn the_e2e_setup_marker_is_what_makes_the_ui_show_a_session() {
    // The UI shows first-run setup instead of a session while `check` says `needed`, so the release smoke, which drives a
    // session, has to start from a home setup has finished with. It copies tests/e2e/setup-done.json into the stack's home.
    let r = rig(main_provider());
    a_home_with_the_plugin(&r);
    let unfinished = r.setup().check().await.unwrap();
    assert!(
        unfinished.needed && unfinished.reason == "setup has not finished",
        "{}",
        unfinished.reason
    );

    let marker = super::state::path(&r.fake.home);
    std::fs::create_dir_all(marker.parent().unwrap()).unwrap();
    std::fs::write(&marker, E2E_SETUP_DONE).unwrap();
    let done = r.setup().check().await.unwrap();
    assert!(!done.needed, "{}", done.reason);
    // and nothing to update by itself either: the release smoke's gateway is the stack's, started with the fake model's
    // environment, and an update would stop it (B27's first version counted the hx setup never placed as outdated)
    let (check, update) = r.setup().assess().await.unwrap();
    assert!(!check.needed && !update, "{}", check.reason);
}

#[tokio::test]
async fn a_finished_setup_whose_ladder_has_no_engine_default_runs_once_more_to_write_it() {
    // Setups before 0.1.4 wrote only the ladder: every session froze no model, and the engine refused it on the first
    // message (storage_unavailable). Such an install asks for setup once; one that has the default records the check.
    let r = rig(main_provider());
    a_home_with_the_plugin(&r);
    let marker = super::state::path(&r.fake.home);
    std::fs::create_dir_all(marker.parent().unwrap()).unwrap();
    std::fs::write(&marker, E2E_SETUP_DONE).unwrap();
    let ladder = json!({"tiers": [{"name": "opus", "model": "claude-subscription-directsdk-experimental/opus"}]});
    r.fake
        .config_set(LADDER, &ladder.to_string())
        .await
        .unwrap();
    r.fake
        .config
        .lock()
        .unwrap()
        .as_object_mut()
        .unwrap()
        .remove("model");
    let missing = r.setup().check().await.unwrap();
    assert!(
        missing.needed && missing.reason == "the engine has no default model",
        "{}",
        missing.reason
    );
    assert!(
        !super::state::load(&r.fake.home).unwrap().route_checked,
        "not recorded while it is missing"
    );

    r.fake.config_set("model.default", "opus").await.unwrap();
    let fine = r.setup().check().await.unwrap();
    assert!(!fine.needed, "{}", fine.reason);
    assert!(
        super::state::load(&r.fake.home).unwrap().route_checked,
        "recorded, so later starts read no configuration"
    );

    // the free tier routes itself: nothing to repair
    let r = rig(json!({}));
    a_home_with_the_plugin(&r);
    let marker = super::state::path(&r.fake.home);
    std::fs::create_dir_all(marker.parent().unwrap()).unwrap();
    std::fs::write(&marker, E2E_SETUP_DONE).unwrap();
    r.fake
        .config_set(
            LADDER,
            &json!({"tiers": [{"name": "free", "model": "nous/nous/welcome"}]}).to_string(),
        )
        .await
        .unwrap();
    assert!(!r.setup().check().await.unwrap().needed);
}

fn with_runtime(
    r: &Rig,
    version: &str,
    claimed_sha: Option<&str>,
) -> (Setup, crate::runtime::Plan) {
    let data = r.dir.path().join("data");
    let rt = crate::runtime::tests::bundle(
        &r.dir.path().join("res"),
        version,
        &crate::runtime::tests::standard(version),
        claimed_sha,
    );
    let plan = crate::runtime::Plan {
        runtime: rt,
        data_dir: data,
    };
    (r.setup().with_runtime(plan.clone()), plan)
}

#[tokio::test]
async fn the_bundled_runtime_is_unpacked_first_and_hermes_own_update_check_is_off() {
    let r = rig(main_provider());
    let (setup, plan) = with_runtime(&r, "0.23.2", None);
    let check = setup.check().await.unwrap();
    assert!(check.needed && !check.hermes_installed, "{}", check.reason);
    assert!(check.reason.contains("unpacked"), "{}", check.reason);
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.steps[0].id, "runtime");
    assert_eq!(s.steps[0].state, StepState::Done, "{:?}", s.steps[0]);
    assert!(
        s.steps[0]
            .detail
            .contains("nothing else on this computer is touched")
    );
    assert_eq!(
        s.steps[1].id, "hermes",
        "the unpack comes before Hermes is looked for"
    );
    assert!(plan.runtime.is_installed(&plan.runtimes_dir()));
    assert_eq!(
        r.fake.config.lock().unwrap()["updates"]["check"],
        json!(false),
        "Hermes does not check for its own updates inside the bundle"
    );
    assert_eq!(
        r.fake.config.lock().unwrap()["security"]["allow_lazy_installs"],
        json!(false),
        "the engine installs no plugin by itself in the bundle's private home"
    );
    // again: nothing is unpacked or set twice
    let before = r
        .fake
        .sets
        .lock()
        .unwrap()
        .iter()
        .filter(|k| *k == "updates.check" || *k == "security.allow_lazy_installs")
        .count();
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.steps[0].detail, "version 0.23.2, unpacked");
    let after = r
        .fake
        .sets
        .lock()
        .unwrap()
        .iter()
        .filter(|k| *k == "updates.check" || *k == "security.allow_lazy_installs")
        .count();
    assert_eq!((before, after), (2, 2));
}

#[tokio::test]
async fn the_users_own_engine_config_is_not_given_the_lazy_install_switch() {
    // `--engine existing`: no bundled runtime, so setup never edits the user's own `config.yaml` for this
    let r = rig(main_provider());
    r.setup().advance(None).await.unwrap();
    let cfg = r.fake.config.lock().unwrap().clone();
    assert!(cfg.get("security").is_none(), "{cfg}");
    assert!(
        !r.fake
            .sets
            .lock()
            .unwrap()
            .iter()
            .any(|k| k == "security.allow_lazy_installs" || k == "updates.check")
    );
}

#[tokio::test]
async fn a_runtime_that_fails_its_hash_stops_setup_with_the_reason() {
    let r = rig(main_provider());
    let (setup, plan) = with_runtime(&r, "0.23.2", Some(&"f".repeat(64)));
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.steps[0].state, StepState::Blocked);
    assert_eq!(
        s.steps[0].code.as_deref(),
        Some("hx.setup.runtime_hash_mismatch")
    );
    assert!(
        s.steps[0].detail.contains("nothing was installed"),
        "{}",
        s.steps[0].detail
    );
    assert!(
        !s.done && s.steps.len() == 2,
        "the runtime step and the pending receipt only"
    );
    assert!(!plan.runtime.is_installed(&plan.runtimes_dir()));
    assert!(
        !r.fake.home.join("plugins").exists(),
        "nothing after it ran"
    );
}

/// A progress sink that keeps what it is told.
fn collecting() -> (super::ProgressSink, Arc<Mutex<Vec<super::SetupProgress>>>) {
    let seen = Arc::new(Mutex::new(Vec::new()));
    let sink = seen.clone();
    (Arc::new(move |p| sink.lock().unwrap().push(p)), seen)
}

#[tokio::test]
async fn the_unpack_reports_how_far_it_has_come_in_bytes_of_the_manifests_archive() {
    use crate::runtime::Pass;
    let r = rig(main_provider());
    let (setup, plan) = with_runtime(&r, "0.23.2", None);
    let (sink, seen) = collecting();
    let setup = setup.with_progress(sink);
    setup.advance(None).await.unwrap();
    let total = plan.runtime.manifest().archive.size;
    let events = seen.lock().unwrap().clone();
    assert!(
        events
            .iter()
            .all(|e| e.step == "runtime" && e.total == total && e.read <= total),
        "{events:?}"
    );
    for phase in [Pass::Verify, Pass::Unpack] {
        let last = events
            .iter()
            .rfind(|e| e.phase == phase)
            .expect("a report per pass");
        assert_eq!(last.read, total, "{phase:?} runs to the whole archive");
    }
    let first_unpack = events.iter().position(|e| e.phase == Pass::Unpack).unwrap();
    assert!(
        events[..first_unpack]
            .iter()
            .all(|e| e.phase == Pass::Verify),
        "the archive is verified before it is unpacked: {events:?}"
    );
    // once it is unpacked there is nothing to report: no event is made up for a step that did no work
    let before = events.len();
    setup.advance(None).await.unwrap();
    assert_eq!(seen.lock().unwrap().len(), before);
}

#[tokio::test]
async fn a_failed_check_reports_verification_only_and_never_a_made_up_unpack() {
    use crate::runtime::Pass;
    let r = rig(main_provider());
    let (setup, _) = with_runtime(&r, "0.23.2", Some(&"f".repeat(64)));
    let (sink, seen) = collecting();
    let s = setup.with_progress(sink).advance(None).await.unwrap();
    assert_eq!(s.steps[0].state, StepState::Blocked);
    let events = seen.lock().unwrap().clone();
    assert!(
        !events.is_empty() && events.iter().all(|e| e.phase == Pass::Verify),
        "{events:?}"
    );
}

#[tokio::test]
async fn a_blocked_runtime_step_runs_again_on_the_next_call_without_a_new_engine_or_a_restart() {
    let r = rig(main_provider());
    let (setup, plan) = with_runtime(&r, "0.23.2", None);
    let archive = r.dir.path().join("res").join("rt.tar.zst");
    let bytes = std::fs::read(&archive).unwrap();
    std::fs::remove_file(&archive).unwrap();
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.steps[0].state, StepState::Blocked);
    assert_eq!(s.steps[0].code.as_deref(), Some("hx.setup.runtime_missing"));
    assert!(!s.done);
    // the user puts it right (here: the file is back) and presses Retry: the same engine, the same call
    std::fs::write(&archive, bytes).unwrap();
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.steps[0].state, StepState::Done, "{:?}", s.steps[0]);
    assert!(plan.runtime.is_installed(&plan.runtimes_dir()));
    assert_eq!(s.steps[1].id, "hermes", "and setup went on from there");
}

#[tokio::test]
async fn a_blocked_later_step_is_retried_alone_and_what_is_done_is_not_redone() {
    let r = rig(main_provider());
    r.store.set("boopis.provider.main", "api_key", KEY).unwrap();
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    *r.fake.restart_failures.lock().unwrap() = 1;
    let setup = r.setup();
    let s = setup.advance(None).await.unwrap();
    // the models question is the next stop; answer it with the one configured model
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    let s = setup
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "main/fake-a"}),
            json!({}),
        )))
        .await
        .unwrap();
    assert_eq!(state_of(&s, "restart"), StepState::Blocked, "{:?}", s.steps);
    assert_eq!(
        s.steps
            .iter()
            .find(|x| x.id == "restart")
            .unwrap()
            .code
            .as_deref(),
        Some("hx.engine.unavailable")
    );
    assert!(!s.done);
    let sets = r.fake.sets.lock().unwrap().len();
    // Retry: the same call as "Check again". It finishes, and writes nothing again.
    let s = setup.advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(state_of(&s, "restart"), StepState::Done);
    assert_eq!(
        r.fake.sets.lock().unwrap().len(),
        sets,
        "no setting was written twice"
    );
    assert_eq!(*r.fake.restarts.lock().unwrap(), 1);
}

#[tokio::test]
async fn the_ladder_view_says_default_set_or_unreadable_and_lists_tiers_as_hermes_holds_them() {
    use super::providers::{LadderState, LadderTier};
    let r = rig(json!({}));
    let v = r.setup().models_view().await.unwrap();
    assert_eq!((v.state, v.tiers.len()), (LadderState::Default, 0));
    r.fake
        .config_set(
            LADDER,
            &json!({"tiers": [{"name": "small", "model": "openrouter/a:free"}, {"name": "big", "model": "openrouter/b:free", "effort": "high"}]}).to_string(),
        )
        .await
        .unwrap();
    let v = r.setup().models_view().await.unwrap();
    assert_eq!(v.state, LadderState::Set);
    assert_eq!(
        v.tiers,
        vec![
            LadderTier {
                name: "small".into(),
                model: "openrouter/a:free".into()
            },
            LadderTier {
                name: "big".into(),
                model: "openrouter/b:free".into()
            }
        ]
    );
    for bad in [
        json!({"tiers": []}),
        json!({"tiers": [{"name": "x"}]}),
        json!("nope"),
        json!({"tiers": [3]}),
    ] {
        r.fake.config_set(LADDER, &bad.to_string()).await.unwrap();
        let v = r.setup().models_view().await.unwrap();
        assert_eq!(
            (v.state, v.tiers.len()),
            (LadderState::Unreadable, 0),
            "{bad}"
        );
    }
}

#[tokio::test]
async fn the_view_shows_the_ladder_the_free_choice_wrote_and_change_models_asks_the_question_again()
{
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(false, true);
        f.after = welcome(true, true);
    }
    at_models(&r).await;
    choose(&r, "free").await;
    let v = r.setup().models_view().await.unwrap();
    assert_eq!(
        v.tiers
            .iter()
            .map(|t| (t.name.as_str(), t.model.as_str()))
            .collect::<Vec<_>>(),
        [("free", "nous/nous/welcome")]
    );
    // "Change models": forget the choice, and the next call asks setup's question with the saved ladder still in place
    r.setup().reopen_models().unwrap();
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(
        s.form.as_ref().unwrap().form_id,
        "setup.ladder",
        "{:?}",
        s.steps
    );
    assert_eq!(
        r.setup().models_view().await.unwrap().tiers.len(),
        1,
        "asking changes nothing until the new choice is made"
    );
}

// ── the free models ─────────────────────────────────────────────────────────────────────────────────────────────────

/// Run setup up to the models question (the plugin, hx and the settings are done).
async fn at_models(r: &Rig) -> super::Status {
    r.setup().advance(None).await.unwrap()
}

fn welcome(available: bool, enabled: bool) -> FreeTier {
    FreeTier {
        has_guest: available,
        enabled,
        available,
        model: "nous/welcome".into(),
        label: "Nous · free tier".into(),
        ..FreeTier::default()
    }
}

fn choose(r: &Rig, choice: &str) -> impl std::future::Future<Output = super::Status> {
    let setup = r.setup();
    let a = answer("setup.ladder", json!({"choice": choice}), json!({}));
    async move { setup.advance(Some(a)).await.unwrap() }
}

fn enum_of(form: &super::Form, field: &str) -> Vec<String> {
    form.schema.0["properties"][field]["enum"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect()
}

const LADDER: &str = "plugins.entries.boopis.settings.ladder";

#[tokio::test]
async fn with_no_key_the_free_tier_is_the_first_choice_and_the_default_and_nothing_is_asked_of_nous_yet()
 {
    let r = rig(json!({}));
    let s = at_models(&r).await;
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.ladder");
    let ids = enum_of(&form, "choice");
    assert_eq!(
        &ids[..4],
        [
            "free",
            "openrouter-free",
            "anthropic",
            "claude-subscription"
        ],
        "the free choices stay first and the default, the API key choice keeps its place"
    );
    let field = &form.schema.0["properties"]["choice"];
    assert_eq!(
        field["default"], "free",
        "the default when no key is present"
    );
    assert_eq!(
        field["enumNames"][0],
        "Free models (Nous free tier, no account)"
    );
    assert_eq!(
        field["enumNames"][1],
        "OpenRouter free models (needs a free OpenRouter key)"
    );
    assert!(
        form.body.contains("https://portal.nousresearch.com/terms")
            && form.body.contains("one model"),
        "the form names whose service it is, links the terms and says it is one model: {}",
        form.body
    );
    let f = r.fake.free.lock().unwrap();
    assert_eq!(
        (f.statuses, f.provisions),
        (0, 0),
        "showing the choice calls no one"
    );
    drop(f);
    assert!(
        !super::state::free_tier_chosen(&r.fake.home),
        "the host declares nothing until the user chooses"
    );
}

#[tokio::test]
async fn a_claude_key_keeps_the_claude_ladder_as_the_default() {
    let r = rig(json!({}));
    r.store
        .set("boopis.provider.anthropic", "api_key", KEY)
        .unwrap();
    let s = at_models(&r).await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("Claude ladder"),
        "with a key present the free tier is not the default"
    );
}

#[tokio::test]
async fn choosing_the_free_tier_lets_hermes_claim_it_and_writes_only_the_ladder() {
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(false, true);
        f.after = welcome(true, true);
    }
    at_models(&r).await;
    let s = choose(&r, "free").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    {
        let f = r.fake.free.lock().unwrap();
        assert_eq!(f.provisions, 1, "Hermes was asked to claim, once");
    }
    // one model, so one tier; its name is what Hermes reported, with the provider in front
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "free", "model": "nous/nous/welcome"}]})
    );
    // Hermes writes the identity itself: the host writes no model, no key, no secret for it
    for key in ["model", "providers", "secrets", "model.provider"] {
        assert!(
            r.fake.config_get(key).await.unwrap().is_none(),
            "the host wrote {key}"
        );
    }
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains("one model at every tier") && receipt.contains("nous/welcome"),
        "setup says so: {receipt}"
    );
    assert!(receipt.contains("https://portal.nousresearch.com/terms"));
    assert_eq!(*r.fake.restarts.lock().unwrap(), 1);
    assert!(
        super::state::free_tier_chosen(&r.fake.home),
        "now the host declares itself the Desktop on its gateway link"
    );
}

#[tokio::test]
async fn the_ladder_names_the_model_hermes_reports_not_one_in_the_code() {
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = FreeTier {
            model: "nous/another-free-one".into(),
            ..welcome(true, true)
        };
    }
    at_models(&r).await;
    choose(&r, "free").await;
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "free", "model": "nous/nous/another-free-one"}]})
    );
}

#[tokio::test]
async fn an_identity_that_already_carries_inference_is_not_claimed_again() {
    let r = rig(json!({}));
    r.fake.free.lock().unwrap().before = welcome(true, true);
    at_models(&r).await;
    let s = choose(&r, "free").await;
    assert!(s.done);
    assert_eq!(r.fake.free.lock().unwrap().provisions, 0);
}

#[tokio::test]
async fn when_hermes_says_it_is_not_claimable_the_form_says_so_and_offers_the_other_choices() {
    let r = rig(json!({}));
    r.fake.free.lock().unwrap().before = welcome(false, false);
    at_models(&r).await;
    let s = choose(&r, "free").await;
    assert!(!s.done);
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.ladder");
    let ids = enum_of(&form, "choice");
    assert!(!ids.contains(&"free".to_owned()), "{ids:?}");
    assert_eq!(&ids[..2], ["openrouter-free", "anthropic"]);
    assert!(
        form.body.contains("first install") && form.body.contains("does not say which"),
        "{}",
        form.body
    );
    assert_eq!(
        r.fake.free.lock().unwrap().provisions,
        0,
        "nothing to claim"
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(
        !super::state::free_tier_chosen(&r.fake.home),
        "no longer the choice: the host stops declaring itself the Desktop"
    );
    // asked again, it does not ask Hermes again and still leaves the free tier out
    let calls = r.fake.free.lock().unwrap().statuses;
    let again = r.setup().advance(None).await.unwrap();
    assert!(!enum_of(&again.form.unwrap(), "choice").contains(&"free".to_owned()));
    assert_eq!(r.fake.free.lock().unwrap().statuses, calls);
}

#[tokio::test]
async fn a_failed_claim_is_shown_in_hermes_words_with_when_to_try_again() {
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(false, true);
        f.after = FreeTier {
            error: Some("Lots of people are getting started right now".into()),
            error_code: Some("anon_rate_limited".into()),
            retryable: Some(true),
            retry_after: Some(300),
            ..welcome(false, true)
        };
    }
    at_models(&r).await;
    let s = choose(&r, "free").await;
    let form = s.form.unwrap();
    assert!(
        form.body
            .contains("Lots of people are getting started right now")
            && form.body.contains("about 5 minutes"),
        "{}",
        form.body
    );
    assert!(
        r.fake.config_get(LADDER).await.unwrap().is_none(),
        "no ladder for a tier that is not there"
    );
}

#[tokio::test]
async fn the_openrouter_choice_asks_for_a_key_then_offers_the_free_models_smallest_to_largest() {
    let r = rig(json!({}));
    *r.fake.catalogue.lock().unwrap() = vec![
        "meta-llama/llama-3.3-70b-instruct:free".into(),
        "google/gemma-3-27b-it:free".into(),
        "openrouter/some-router:free".into(),
        "meta-llama/llama-3.2-3b-instruct:free".into(),
        "openai/gpt-oss-120b:free".into(),
    ];
    at_models(&r).await;
    let s = choose(&r, "openrouter-free").await;
    let cred = s.form.unwrap();
    assert_eq!(
        (cred.form_id.as_str(), cred.kind.as_str(), cred.sensitive),
        ("setup.credential.openrouter", "credential", true)
    );
    assert!(cred.body.contains("free OpenRouter key"));
    let s = r
        .setup()
        .advance(Some(answer(
            "setup.credential.openrouter",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap();
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.openrouter");
    assert_eq!(
        enum_of(&form, "picks"),
        [
            "meta-llama/llama-3.2-3b-instruct:free",
            "google/gemma-3-27b-it:free",
            "meta-llama/llama-3.3-70b-instruct:free",
            "openai/gpt-oss-120b:free",
            "openrouter/some-router:free"
        ],
        "smallest to largest by the size each name states; the one that states none last"
    );
    assert_eq!(
        form.schema.0["properties"]["picks"]["default"],
        json!([
            "meta-llama/llama-3.2-3b-instruct:free",
            "meta-llama/llama-3.3-70b-instruct:free",
            "openai/gpt-oss-120b:free"
        ]),
        "the proposal: small, middle, large"
    );
    // the key is in the keychain and wired by name, never in a file
    assert_eq!(
        r.store
            .get("boopis.provider.openrouter", "api_key")
            .unwrap()
            .as_deref(),
        Some(KEY)
    );
    assert_eq!(
        r.fake
            .config_get("secrets.boopis_host.env.OPENROUTER_API_KEY")
            .await
            .unwrap()
            .unwrap(),
        json!("secret://provider.openrouter/api_key")
    );
    let s = r
        .setup()
        .advance(
            Some(answer(
                "setup.openrouter",
                json!({"picks": ["meta-llama/llama-3.3-70b-instruct:free", "meta-llama/llama-3.2-3b-instruct:free"]}),
                json!({}),
            )),
        )
        .await
        .unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "llama-3.2-3b-instruct", "model": "openrouter/meta-llama/llama-3.2-3b-instruct:free"},
            {"name": "llama-3.3-70b-instruct", "model": "openrouter/meta-llama/llama-3.3-70b-instruct:free"}
        ]}),
        "ordered small to large whatever order the user picked in"
    );
    let on_disk = std::fs::read_to_string(super::state::path(&r.fake.home)).unwrap();
    assert!(!on_disk.contains(KEY));
    assert!(
        !super::state::free_tier_chosen(&r.fake.home),
        "OpenRouter is not the Nous free tier"
    );
}

#[tokio::test]
async fn an_empty_openrouter_catalogue_or_a_pick_outside_it_never_writes_a_ladder() {
    let r = rig(json!({}));
    r.store
        .set("boopis.provider.openrouter", "api_key", KEY)
        .unwrap();
    at_models(&r).await;
    let s = choose(&r, "openrouter-free").await;
    let form = s.form.unwrap();
    assert!(form.body.contains("lists no free models"), "{}", form.body);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    let r = rig(json!({}));
    r.store
        .set("boopis.provider.openrouter", "api_key", KEY)
        .unwrap();
    *r.fake.catalogue.lock().unwrap() = vec!["a/b-8b:free".into()];
    at_models(&r).await;
    choose(&r, "openrouter-free").await;
    let s = r
        .setup()
        .advance(Some(answer(
            "setup.openrouter",
            json!({"picks": ["not/in-the-catalogue:free"]}),
            json!({}),
        )))
        .await
        .unwrap();
    assert_eq!(state_of(&s, "models"), StepState::Blocked);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
}

#[tokio::test]
async fn choosing_the_models_again_asks_the_question_again_even_when_a_ladder_is_set() {
    let r = rig(json!({}));
    r.fake.free.lock().unwrap().before = welcome(true, true);
    at_models(&r).await;
    choose(&r, "free").await;
    assert!(super::state::free_tier_chosen(&r.fake.home));
    r.setup().reopen_models().unwrap();
    assert!(!super::state::free_tier_chosen(&r.fake.home));
    let s = r.setup().advance(None).await.unwrap();
    let form = s.form.expect("asked again");
    assert_eq!(form.form_id, "setup.ladder");
    assert_eq!(
        enum_of(&form, "choice")[0],
        "free",
        "still offered: Hermes decides, not a stored refusal"
    );
    // answering ends the reopening
    let s = r
        .setup()
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "free"}),
            json!({}),
        )))
        .await
        .unwrap();
    assert!(s.done);
}

#[test]
fn a_models_size_is_what_its_name_states_and_nothing_else() {
    use super::providers::{order_by_size, propose_ladder, size_hint};
    assert_eq!(
        size_hint("meta-llama/llama-3.3-70b-instruct:free"),
        Some(70.0)
    );
    assert_eq!(size_hint("openai/gpt-oss-120b:free"), Some(120.0));
    assert_eq!(
        size_hint("qwen/qwen3-235b-a22b:free"),
        Some(235.0),
        "the total, not the active part"
    );
    assert_eq!(size_hint("some/tiny-1.5b"), Some(1.5));
    assert_eq!(size_hint("google/gemini-2.0-flash-exp:free"), None);
    assert_eq!(
        size_hint("x/abc3b"),
        None,
        "3b glued to letters is not a size"
    );
    assert_eq!(size_hint("x/model-7bit"), None);
    let ids: Vec<String> = ["a/z", "b/m-70b", "c/m-8b"].map(str::to_owned).into();
    assert_eq!(order_by_size(&ids), ["c/m-8b", "b/m-70b", "a/z"]);
    assert!(propose_ladder(&["a/z".to_owned(), "b/y".to_owned()]).is_empty());
    let many: Vec<String> = (1..=9).map(|n| format!("v/m-{n}b")).collect();
    assert_eq!(propose_ladder(&many), ["v/m-1b", "v/m-5b", "v/m-9b"]);
}

#[test]
fn the_catalogue_reader_takes_zero_priced_and_free_tagged_rows_of_the_asked_provider() {
    let answer = json!({"providers": [
        {"slug": "nous", "models": ["x"], "pricing": {"x": {"free": true}}},
        {"slug": "openrouter",
         "models": ["a/b:free", "c/d", "e/f", "g/h:free"],
         "pricing": {"c/d": {"free": true}, "e/f": {"free": false}}}]});
    assert_eq!(
        super::ops::free_models_of(&answer, "openrouter"),
        ["a/b:free", "c/d", "g/h:free"]
    );
    assert!(super::ops::free_models_of(&answer, "nope").is_empty());
    assert!(super::ops::free_models_of(&json!({}), "openrouter").is_empty());
}

// ── the Claude subscription (ADR-0029) ──────────────────────────────────────────────────────────────────────────────

/// Walk to the question, choose the Claude subscription, and return what the host shows next.
async fn choose_subscription(r: &Rig) -> super::Status {
    at_models(r).await;
    choose(r, "claude-subscription").await
}

fn rows(form: &super::Form) -> String {
    form.contents
        .iter()
        .map(|(a, b)| format!("{a}: {b}"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn plugin_names(r: &Rig) -> Vec<String> {
    r.fake
        .plugins
        .lock()
        .unwrap()
        .iter()
        .map(|p| p.name.clone())
        .collect()
}

fn nothing_secret_was_touched(r: &Rig) {
    // boopis never sees a Claude credential: nothing is stored, and no configuration write names a key or a token
    assert!(
        r.store
            .get("boopis.provider.claude-subscription", "api_key")
            .unwrap()
            .is_none()
    );
    for key in r.fake.sets.lock().unwrap().iter() {
        let low = key.to_ascii_lowercase();
        assert!(
            !low.contains("token") && !low.contains("secret") && !low.contains("key_env"),
            "{key}"
        );
    }
}

#[tokio::test]
async fn the_models_question_offers_the_subscription_with_a_note_when_claude_code_is_missing_or_signed_out()
 {
    let r = rig(json!({}));
    let form = at_models(&r).await.form.unwrap();
    assert_eq!(form.form_id, "setup.ladder");
    let ids = enum_of(&form, "choice");
    let at = ids.iter().position(|i| i == "claude-subscription").unwrap();
    assert_eq!(
        form.schema.0["properties"]["choice"]["enumNames"][at],
        "Claude subscription (your Claude Code login)"
    );
    assert_eq!(
        &ids[..3],
        ["free", "openrouter-free", "anthropic"],
        "the free choices stay first, the API key choice stays"
    );
    assert_eq!(form.schema.0["properties"]["choice"]["default"], "free");
    assert!(
        form.body.contains("is not installed yet")
            && form.body.contains(claude::install_command())
            && form.body.contains(claude::INSTALL_PAGE),
        "{}",
        form.body
    );

    // signed out: the same choice, a different note
    r.claude.is(
        true,
        "2.1.328 (Claude Code)",
        Some(&json!({"loggedIn": false})),
    );
    r.setup().reopen_models().unwrap();
    let form = r.setup().advance(None).await.unwrap().form.unwrap();
    assert!(
        form.body.contains("installed but not signed in")
            && form.body.contains("claude auth login"),
        "{}",
        form.body
    );
    assert!(
        !form.body.contains(claude::install_command()),
        "signed out is not 'not installed'"
    );

    // signed in: the note says it is ready and that boopis never sees the login
    r.claude.signed_in("2.1.328 (Claude Code)");
    r.setup().reopen_models().unwrap();
    let form = r.setup().advance(None).await.unwrap().form.unwrap();
    assert!(
        form.body.contains("is signed in (Claude Max)")
            && form.body.contains("never sees your Claude login"),
        "{}",
        form.body
    );
    assert_eq!(enum_of(&form, "choice")[0], "free");
}

#[tokio::test]
async fn not_installed_shows_the_install_command_and_changes_nothing() {
    let r = rig(json!({}));
    let s = choose_subscription(&r).await;
    assert_eq!(state_of(&s, "models"), StepState::NeedsInput);
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.claude");
    assert!(form.title.contains("Install Claude Code"), "{}", form.title);
    assert_eq!(
        rows(&form),
        format!(
            "Install it: `{}`\nWhere: {}\nAnthropic's guide: {}",
            claude::install_command(),
            claude::Os::HERE.shell(),
            claude::INSTALL_PAGE
        ),
        "Anthropic's own installer for this system, where to paste it, and Anthropic's page"
    );
    assert!(
        form.signin.is_none(),
        "nothing to sign in to before it is installed"
    );
    assert_eq!(form.submit.0["label"], "Check again");
    assert_eq!(form.cancel.0["label"], "Choose another model");
    assert!(!form.body.contains("Hermes"), "{}", form.body);
    // nothing installed, nothing written
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    // "Check again" with nothing changed asks the same thing again, and is not an error
    let again = r
        .setup()
        .advance(Some(answer("setup.claude", json!({}), json!({}))))
        .await
        .unwrap();
    assert_eq!(again.form.unwrap().form_id, "setup.claude");
    nothing_secret_was_touched(&r);
}

#[tokio::test]
async fn signed_out_offers_sign_in_to_claude_through_claude_code_s_own_login() {
    let r = rig(json!({}));
    r.claude.is(
        true,
        "2.1.328 (Claude Code)",
        Some(&json!({"loggedIn": false})),
    );
    let form = choose_subscription(&r).await.form.unwrap();
    assert_eq!(form.form_id, "setup.claude");
    assert_eq!(form.title, "Sign in to Claude");
    // the sign-in names the host's own table entry, never a command
    assert_eq!(
        form.signin,
        Some(super::SignIn {
            provider: "claude-code".into(),
            label: "Sign in to Claude".into()
        })
    );
    assert!(
        crate::connectors::logins::LoginTable::shared()
            .find(super::providers::CLAUDE_LOGIN)
            .is_some(),
        "the card's sign-in is one the host knows"
    );
    assert!(
        form.contents.is_empty(),
        "no command to copy into a terminal"
    );
    assert!(
        form.body
            .contains("Choose Sign in: boopis runs Claude Code's own `claude auth login`")
            && form.body.contains("opens your browser")
            && form.body.matches("Choose Sign in").count() == 1
            && form.body.contains("never sees, reads or stores it"),
        "{}",
        form.body
    );
    assert!(!form.body.contains("Hermes"), "{}", form.body);
    // a login that bills the API is not the subscription: the same sign-in is offered
    r.claude.is(
        true,
        "2.1.328",
        Some(&json!({"loggedIn": true, "authMethod": "api_key"})),
    );
    let form = r
        .setup()
        .advance(Some(answer("setup.claude", json!({}), json!({}))))
        .await
        .unwrap()
        .form
        .unwrap();
    assert!(
        form.body.contains("an Anthropic API key") && form.body.contains("bills API usage"),
        "{}",
        form.body
    );
    assert_eq!(
        form.signin.as_ref().map(|s| s.provider.as_str()),
        Some("claude-code")
    );
}

#[tokio::test]
async fn an_old_claude_code_is_told_the_minimum_and_how_to_update() {
    let r = rig(json!({}));
    r.claude.signed_in("2.1.200 (Claude Code)");
    let form = choose_subscription(&r).await.form.unwrap();
    assert_eq!(form.form_id, "setup.claude");
    assert!(form.title.contains("Update Claude Code"));
    assert!(
        form.body.contains("2.1.200") && form.body.contains("2.1.280"),
        "{}",
        form.body
    );
    assert_eq!(
        rows(&form),
        format!(
            "Update it: `claude update`\nWhere: {}\nAnthropic's guide: {}",
            claude::Os::HERE.shell(),
            claude::UPDATE_PAGE
        )
    );
}

#[tokio::test]
async fn once_claude_code_is_signed_in_the_bundled_plugin_s_ladder_is_written_with_nothing_to_install()
 {
    let r = rig(json!({}));
    r.fake.bundled_claude();
    let s = choose_subscription(&r).await;
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.claude");
    r.claude.signed_in("2.1.328 (Claude Code)");
    // Check again: no review, no install, straight to the ladder
    let s = r
        .setup()
        .advance(Some(answer("setup.claude", json!({}), json!({}))))
        .await
        .unwrap();
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "opus", "model": "claude-subscription-directsdk-experimental/opus"}]})
    );
    // the engine's own default model is the first tier: a session freezes it when it is created, and with none the
    // engine refused to read the session back on the first message (storage_unavailable)
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("claude-subscription-directsdk-experimental"))
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("opus"))
    );
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains("Claude subscription (Claude Max): opus on your Claude Code login"),
        "{receipt}"
    );
    // a model provider needs no enable entry, and none was written
    assert!(
        !r.fake
            .sets
            .lock()
            .unwrap()
            .iter()
            .any(|k| k.contains("plugins.enabled"))
    );
    nothing_secret_was_touched(&r);

    // running it again changes nothing
    let sets = r.fake.sets.lock().unwrap().len();
    let again = r.setup().advance(None).await.unwrap();
    assert!(again.done);
    assert_eq!(r.fake.sets.lock().unwrap().len(), sets);
}

#[tokio::test]
async fn the_ladder_follows_what_the_installed_claude_code_and_plugin_serve_and_is_frontier_only() {
    // Fable is frontier but bills usage credits on a Pro plan, so it is never on the ladder setup writes unless the user opted in
    // Claude Code 2.1.285 serves sonnet and opus, not haiku or fable; sonnet is not frontier, so the ladder is opus alone
    let r = rig(json!({}));
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.285 (Claude Code)");
    assert!(choose_subscription(&r).await.done);
    assert_eq!(ladder_names(&r).await, ["opus"]);

    // fable needs Claude Code 2.1.321
    let r = rig(json!({}));
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.320 (Claude Code)");
    assert!(choose_subscription(&r).await.done);
    assert_eq!(ladder_names(&r).await, ["opus"]);

    // a pinned plugin that does not know `fable` is not asked for it, whatever Claude Code serves
    let r = rig(json!({}));
    *r.fake.claude_aliases.lock().unwrap() = vec!["haiku", "opus"];
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.328");
    let s = choose_subscription(&r).await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(ladder_names(&r).await, ["opus"]);
}

async fn ladder_names(r: &Rig) -> Vec<String> {
    let v = r.fake.config_get(LADDER).await.unwrap().unwrap();
    v["tiers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn choose_another_model_goes_back_to_the_models_question() {
    let r = rig(json!({}));
    choose_subscription(&r).await;
    let mut other = answer("setup.claude", json!({}), json!({}));
    other.cancelled = true;
    let s = r.setup().advance(Some(other)).await.unwrap();
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.ladder");
    assert_eq!(enum_of(&form, "choice")[0], "free");
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
}

/// QA F2: Claude Code signed in, an engine without the plugin. The offer is the refusal's own check: "Continue" does not pick
/// the subscription, and it does once the engine lists the plugin.
#[tokio::test]
async fn continue_skips_the_claude_login_where_the_engine_cannot_run_it() {
    let r = rig(json!({}));
    r.claude.signed_in("2.1.328");
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(true, true);
        f.after = welcome(true, true);
    }
    assert!(!super::providers::engine_has_subscription(r.fake.as_ref()).await);
    at_models(&r).await;
    let s = choose(&r, "connected").await;
    assert!(s.done, "{:?}", s.steps);
    let ladder = r
        .fake
        .config_get(LADDER)
        .await
        .unwrap()
        .unwrap()
        .to_string();
    assert!(!ladder.contains(PROVIDER_ID), "{ladder}");

    let r = rig(json!({}));
    r.claude.signed_in("2.1.328");
    r.fake.bundled_claude();
    assert!(super::providers::engine_has_subscription(r.fake.as_ref()).await);
    at_models(&r).await;
    choose(&r, "connected").await;
    let ladder = r
        .fake
        .config_get(LADDER)
        .await
        .unwrap()
        .unwrap()
        .to_string();
    assert!(ladder.contains(PROVIDER_ID), "{ladder}");
}

#[tokio::test]
async fn an_engine_without_the_claude_plugin_says_so_and_installs_nothing() {
    let r = rig(json!({}));
    r.claude.signed_in("2.1.328");
    let s = choose_subscription(&r).await;
    let step = s.steps.iter().find(|x| x.id == "models").unwrap();
    assert_eq!(step.state, StepState::Blocked);
    assert_eq!(
        step.code.as_deref(),
        Some("hx.setup.subscription_unavailable")
    );
    assert!(
        step.detail
            .contains("does not include the Claude subscription")
            && !crate::error::names_engine(&step.detail),
        "{}",
        step.detail
    );
    assert!(!step.detail.contains("Hermes"), "{}", step.detail);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(!plugin_names(&r).contains(&PROVIDER_ID.to_owned()));
}

#[tokio::test]
async fn a_plugin_switched_off_by_hand_is_switched_back_on_when_chosen() {
    let r = rig(json!({}));
    r.fake.bundled_claude();
    r.fake
        .plugins
        .lock()
        .unwrap()
        .retain(|p| p.name != PROVIDER_ID);
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: PROVIDER_ID.into(),
        enabled: false,
    });
    r.claude.signed_in("2.1.328");
    let s = choose_subscription(&r).await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert!(
        r.fake
            .plugins
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.name == PROVIDER_ID && p.enabled)
    );
    assert_eq!(ladder_names(&r).await.len(), 1);
}

#[tokio::test]
async fn the_models_view_reports_claude_codes_state_and_whether_the_plugin_is_there() {
    let r = rig(json!({}));
    let v = r.setup().models_view().await.unwrap();
    assert_eq!(v.claude.state, claude::State::NotInstalled);
    assert!(!v.claude_plugin);
    r.claude.signed_in("2.1.328 (Claude Code)");
    r.fake.bundled_claude();
    let v = r.setup().models_view().await.unwrap();
    assert_eq!(v.claude.state, claude::State::SignedIn);
    assert_eq!(
        (v.claude.version.as_deref(), v.claude.plan.as_deref()),
        (Some("2.1.328"), Some("Claude Max"))
    );
    assert!(v.claude_plugin);
    r.claude
        .is(true, "2.1.328", Some(&json!({"loggedIn": false})));
    assert_eq!(
        r.setup().models_view().await.unwrap().claude.state,
        claude::State::SignedOut
    );
}

// ── the ChatGPT subscription and Gemini (ADR-0030) ──────────────────────────────────────────────────────────────────

/// A JWT-shaped ChatGPT access token on the Plus plan that expires in a day.
fn chatgpt_token() -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let exp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        + 86_400;
    let claims = json!({"exp": exp, "https://api.openai.com/auth": {"chatgpt_plan_type": "plus"}})
        .to_string();
    // base64url without padding, enough for the claims reader
    let mut out = String::new();
    for chunk in claims.as_bytes().chunks(3) {
        let n = chunk.iter().fold(0u32, |a, b| (a << 8) | u32::from(*b)) << (8 * (3 - chunk.len()));
        for i in 0..=chunk.len() {
            out.push(char::from(T[((n >> (18 - 6 * i)) & 63) as usize]));
        }
    }
    format!("h.{out}.s")
}

fn sign_in_to_chatgpt(r: &Rig) {
    r.store
        .set("boopis.chatgpt", "access_token", &chatgpt_token())
        .unwrap();
    r.store
        .set("boopis.chatgpt", "refresh_token", "rt-setup")
        .unwrap();
    // a sign-in of OpenAI's program: its issued client and the address it is called on (one without them is the older route,
    // which is cut off at the next look)
    r.store
        .set("boopis.chatgpt", "base_url", "https://api.openai.com/v1")
        .unwrap();
    r.store
        .set(
            "boopis.chatgpt",
            "registration",
            &json!({"client_id": "oaiapp_setup", "host_id": "urn:uuid:h"}).to_string(),
        )
        .unwrap();
}

#[tokio::test]
async fn the_models_question_offers_chatgpt_and_gemini_after_the_free_choices() {
    let r = rig(json!({}));
    let form = at_models(&r).await.form.unwrap();
    let ids = enum_of(&form, "choice");
    assert_eq!(
        &ids[..7],
        [
            "free",
            "openrouter-free",
            "anthropic",
            "claude-subscription",
            "chatgpt-subscription",
            "openai-key",
            "gemini"
        ]
    );
    let names = &form.schema.0["properties"]["choice"]["enumNames"];
    assert_eq!(
        names[4],
        "ChatGPT subscription (sign in with your ChatGPT account)"
    );
    assert_eq!(names[5], "OpenAI (an API key from the OpenAI platform)");
    assert_eq!(names[6], "Gemini (a free API key from Google AI Studio)");
    assert_eq!(
        form.schema.0["properties"]["choice"]["default"], "free",
        "free stays the default"
    );
    assert!(!form.body.contains("Hermes"), "{}", form.body);
    assert!(
        !form
            .body
            .to_ascii_lowercase()
            .contains("sign in with google"),
        "Gemini is a key, not a sign-in"
    );
}

#[tokio::test]
async fn chatgpt_asks_for_the_sign_in_then_writes_the_astra_ladder_from_the_accounts_own_catalogue()
{
    let r = rig(json!({}));
    at_models(&r).await;
    let s = choose(&r, "chatgpt-subscription").await;
    assert_eq!(state_of(&s, "models"), StepState::NeedsInput);
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.chatgpt");
    assert_eq!(form.title, "Sign in with ChatGPT");
    assert!(
        form.body.contains("OS keychain") && !form.body.contains("Hermes"),
        "{}",
        form.body
    );
    assert_eq!(form.cancel.0["label"], "Choose another model");
    assert_eq!(
        form.signin,
        Some(super::SignIn {
            provider: "chatgpt".into(),
            label: "Sign in with ChatGPT".into()
        })
    );
    assert!(
        r.fake.config_get(LADDER).await.unwrap().is_none(),
        "nothing is written before the sign-in"
    );
    // "Check again" while still signed out shows the same card
    let s = r
        .setup()
        .advance(Some(answer("setup.chatgpt", json!({}), json!({}))))
        .await
        .unwrap();
    assert_eq!(s.form.unwrap().form_id, "setup.chatgpt");

    // the card's sign-in finished (the tokens are in the keychain): the next call writes the ladder. The account's catalogue
    // lists two Astra models and others; the ladder is the lowest frontier one, never luna or sol
    sign_in_to_chatgpt(&r);
    *r.fake.chatgpt_models.lock().unwrap() = vec![
        "gpt-6-luna".into(),
        "gpt-6-astra".into(),
        "gpt-6.3-astra".into(),
        "gpt-6.2-astra".into(),
        "gpt-6-sol".into(),
    ];
    let s = r
        .setup()
        .advance(Some(answer("setup.chatgpt", json!({}), json!({}))))
        .await
        .unwrap();
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]})
    );
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains("ChatGPT subscription: gpt-6.2-astra on your ChatGPT sign-in"),
        "{receipt}"
    );
    // the tokens stay in the keychain: no configuration write names them, and the engine's files are not written
    for key in r.fake.sets.lock().unwrap().iter() {
        assert!(
            !key.contains("token") && !key.contains("secrets.") && !key.contains("key_env"),
            "{key}"
        );
    }
    assert!(
        *r.fake.restarts.lock().unwrap() >= 1,
        "the engine restarts and the plugin hands it the sign-in"
    );

    // choose another model goes back
    let r = rig(json!({}));
    at_models(&r).await;
    choose(&r, "chatgpt-subscription").await;
    let mut back = answer("setup.chatgpt", json!({}), json!({}));
    back.cancelled = true;
    assert_eq!(
        r.setup()
            .advance(Some(back))
            .await
            .unwrap()
            .form
            .unwrap()
            .form_id,
        "setup.ladder"
    );
}

#[tokio::test]
async fn gemini_asks_for_a_key_with_the_link_keeps_it_in_the_keychain_and_writes_the_ladder_from_its_catalogue()
 {
    let r = rig(json!({}));
    at_models(&r).await;
    let s = choose(&r, "gemini").await;
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.credential.gemini");
    assert_eq!(form.kind, "credential");
    assert_eq!(form.title, "Add your Gemini API key");
    assert!(form.sensitive);
    assert_eq!(
        form.schema.0["properties"]["value"]["x-secret-ref"],
        "secret://provider.gemini/api_key"
    );
    assert_eq!(
        form.links,
        [(
            "Get a free key".to_owned(),
            "https://aistudio.google.com/apikey".to_owned()
        )]
    );
    assert!(
        form.body.contains("https://aistudio.google.com/apikey") && form.body.contains("free"),
        "{}",
        form.body
    );
    assert!(!form.body.contains("Hermes"), "{}", form.body);

    let s = r
        .setup()
        .advance(Some(answer(
            "setup.credential.gemini",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.store
            .get("boopis.provider.gemini", "api_key")
            .unwrap()
            .as_deref(),
        Some(KEY)
    );
    // wired to the variable the engine's Gemini provider reads, through the host's secret source
    assert_eq!(
        r.fake
            .config_get("secrets.boopis_host.env.GOOGLE_API_KEY")
            .await
            .unwrap(),
        Some(json!("secret://provider.gemini/api_key"))
    );
    assert_eq!(
        r.fake
            .config_get("secrets.boopis_host.enabled")
            .await
            .unwrap(),
        Some(json!(true))
    );
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "hydrogen", "model": "gemini/gemini-4-hydrogen"}]}),
        "the catalogue lists Hydrogen and Carbon, not Neon: Hydrogen alone, and never Carbon"
    );
    // the key is never in the configuration or the receipt
    let cfg = r.fake.config.lock().unwrap().to_string();
    assert!(!cfg.contains(KEY));
    assert!(!s.receipt.unwrap().lines.join("\n").contains(KEY));
    assert!(r.setup().models_view().await.unwrap().gemini_key);
}

#[tokio::test]
async fn a_gemini_key_already_in_the_profile_is_used_without_asking() {
    let r = rig(json!({}));
    std::fs::write(r.fake.home.join(".env"), "GEMINI_API_KEY=abc\n").unwrap();
    at_models(&r).await;
    let s = choose(&r, "gemini").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert_eq!(ladder_names(&r).await, ["hydrogen"]);
    assert!(
        r.fake
            .config_get("secrets.boopis_host.env.GOOGLE_API_KEY")
            .await
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn the_models_view_reports_the_chatgpt_sign_in_and_the_gemini_key() {
    let r = rig(json!({}));
    let v = r.setup().models_view().await.unwrap();
    let c = v.chatgpt.unwrap();
    assert_eq!((c.state, c.plan), (crate::chatgpt::State::SignedOut, None));
    assert!(!v.gemini_key);
    sign_in_to_chatgpt(&r);
    r.store
        .set("boopis.provider.gemini", "api_key", KEY)
        .unwrap();
    let v = r.setup().models_view().await.unwrap();
    let c = v.chatgpt.unwrap();
    assert_eq!(
        (c.state, c.plan.as_deref()),
        (crate::chatgpt::State::SignedIn, Some("plus"))
    );
    assert!(v.gemini_key);
    // the view carries no token: only the state and the plan
    let shown = serde_json::to_string(&r.setup().models_view().await.unwrap()).unwrap();
    assert!(
        !shown.contains("rt-setup")
            && !shown.contains(&chatgpt_token()[..20])
            && !shown.contains(KEY)
    );
}

#[test]
fn the_runtime_s_plugins_are_placed_in_the_profile_once() {
    let tmp = tempfile::tempdir().unwrap();
    let (root, home) = (tmp.path().join("runtime"), tmp.path().join("home"));
    let plugin = root.join("plugins").join(PROVIDER_ID);
    std::fs::create_dir_all(plugin.join("tests")).unwrap();
    std::fs::write(
        plugin.join("plugin.yaml"),
        format!("name: {PROVIDER_ID}\nversion: 0.3.5\n"),
    )
    .unwrap();
    std::fs::write(plugin.join("__init__.py"), "").unwrap();
    std::fs::write(plugin.join("LICENSE"), "MIT License").unwrap();
    assert!(super::install::install_runtime_plugins(&root, &home).unwrap());
    let placed = home.join("plugins").join(PROVIDER_ID);
    assert!(placed.join("__init__.py").is_file() && placed.join("LICENSE").is_file());
    assert!(!placed.join("tests").exists());
    assert!(
        !super::install::install_runtime_plugins(&root, &home).unwrap(),
        "the same version is not copied again"
    );
    // a runtime that carries no plugins (an older build) is not an error
    assert!(!super::install::install_runtime_plugins(&tmp.path().join("none"), &home).unwrap());
}

/// The Windows build says what it lacks, in the receipt, and says what still works (nothing is hidden).
#[test]
fn the_windows_gaps_are_named_with_what_still_works() {
    let gaps = windows_gaps().join("\n");
    assert!(
        gaps.contains("keychain") && gaps.contains("free Nous models"),
        "{gaps}"
    );
    assert!(
        gaps.contains("sandbox") && gaps.contains("never runs unsandboxed"),
        "{gaps}"
    );
    assert!(gaps.contains("mods are off"), "{gaps}");
}

#[tokio::test]
async fn a_chatgpt_plan_with_no_sol_or_astra_writes_no_ladder_and_says_governed_mode_is_unavailable()
 {
    // the account's catalogue lists luna and a GPT-6 Sol and Astra below the 6.2 floor: no frontier model
    let r = rig(json!({}));
    at_models(&r).await;
    choose(&r, "chatgpt-subscription").await;
    sign_in_to_chatgpt(&r);
    *r.fake.chatgpt_models.lock().unwrap() = vec![
        "gpt-6-luna".into(),
        "gpt-6-sol".into(),
        "gpt-6-astra".into(),
    ];
    let s = r
        .setup()
        .advance(Some(answer("setup.chatgpt", json!({}), json!({}))))
        .await
        .unwrap();
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains(
            "lists no GPT Terra of 6.1 or later and no GPT Sol or GPT Astra of 6.2 or later, so governed mode is unavailable"
        ) && receipt.contains("GPT-6.2 Astra or later"),
        "{receipt}"
    );
}

// ---- ADR-0037: the repair of a ladder an earlier setup wrote

fn legacy_claude() -> Value {
    json!({"tiers": [
        {"name": "haiku", "model": "claude-subscription-directsdk-experimental/haiku"},
        {"name": "sonnet", "model": "claude-subscription-directsdk-experimental/sonnet"},
        {"name": "opus", "model": "claude-subscription-directsdk-experimental/opus"}]})
}

async fn finished_with(r: &Rig, ladder: &Value) {
    a_home_with_the_plugin(r);
    let marker = super::state::path(&r.fake.home);
    std::fs::create_dir_all(marker.parent().unwrap()).unwrap();
    std::fs::write(&marker, E2E_SETUP_DONE).unwrap();
    r.fake
        .config_set(LADDER, &ladder.to_string())
        .await
        .unwrap();
    r.fake.config_set("model.default", "haiku").await.unwrap();
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.route_checked = true;
    st.consent = super::state::Consent::Granted;
    super::state::save(&r.fake.home, &st).unwrap();
}

#[tokio::test]
async fn a_ladder_setup_wrote_with_cheap_tiers_is_rewritten_once_to_the_frontier_ladder() {
    let r = rig(main_provider());
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.328 (Claude Code)");
    finished_with(&r, &legacy_claude()).await;
    let c = r.setup().check().await.unwrap();
    assert!(
        c.needed
            && c.reason
                .starts_with("governed mode runs only on frontier models"),
        "{}",
        c.reason
    );
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        ladder_names(&r).await,
        ["opus"],
        "Fable bills usage credits on a Pro plan: opt-in only"
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("opus"))
    );
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(receipt.contains("the tier ladder is now"), "{receipt}");
    // recorded: later starts ask for nothing
    assert!(!r.setup().check().await.unwrap().needed);
    let st = super::state::load(&r.fake.home).unwrap();
    assert!(st.frontier_checked && st.ladders_checked);
}

#[tokio::test]
async fn the_chatgpt_and_gemini_ladders_of_an_earlier_setup_are_rewritten_too() {
    let r = rig(main_provider());
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6-sol".into(), "gpt-6.2-astra".into()];
    finished_with(
        &r,
        &json!({"tiers": [
            {"name": "luna", "model": "openai-codex/gpt-6-luna"},
            {"name": "sol", "model": "openai-codex/gpt-6-sol"}]}),
    )
    .await;
    assert!(r.setup().check().await.unwrap().needed);
    assert!(r.setup().advance(None).await.unwrap().done);
    assert_eq!(
        ladder_names(&r).await,
        ["astra"],
        "the catalogue lists no 6.2 Sol"
    );

    let r = rig(main_provider());
    finished_with(
        &r,
        &json!({"tiers": [
            {"name": "flash", "model": "gemini/gemini-3.8-flash"},
            {"name": "pro", "model": "gemini/gemini-3.1-pro-preview"}]}),
    )
    .await;
    assert!(r.setup().advance(None).await.unwrap().done);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "hydrogen", "model": "gemini/gemini-4-hydrogen"}]})
    );
}

#[tokio::test]
async fn a_ladder_setup_wrote_that_cannot_be_rewritten_is_reported_not_guessed() {
    // a ChatGPT plan whose catalogue lists no Astra: the old ladder stays, and the receipt names its tiers
    let r = rig(main_provider());
    let legacy = json!({"tiers": [
        {"name": "luna", "model": "openai-codex/gpt-6-luna"},
        {"name": "sol", "model": "openai-codex/gpt-6-sol"}]});
    finished_with(&r, &legacy).await;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done);
    assert_eq!(r.fake.config_get(LADDER).await.unwrap().unwrap(), legacy);
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains("governed mode is unavailable on the tier ladder you set")
            && receipt.contains("tier 'luna' runs openai-codex/gpt-6-luna"),
        "{receipt}"
    );
}

#[tokio::test]
async fn a_ladder_the_user_wrote_by_hand_is_never_rewritten_only_reported() {
    let r = rig(main_provider());
    let hand = json!({"tiers": [
        {"name": "cheap", "model": "claude-subscription-directsdk-experimental/haiku"},
        {"name": "mine", "model": "main/fake"}]});
    finished_with(&r, &hand).await;
    // setup does not even ask to run again for it: nothing it may change
    let c = r.setup().check().await.unwrap();
    assert!(!c.needed, "{}", c.reason);
    // but if it does run, the ladder is as the user left it
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.frontier_checked = false;
    st.ladders_checked = false;
    super::state::save(&r.fake.home, &st).unwrap();
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done);
    assert_eq!(r.fake.config_get(LADDER).await.unwrap().unwrap(), hand);
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(receipt.contains("tier 'mine' runs main/fake"), "{receipt}");
}

#[tokio::test]
async fn the_models_view_says_whether_governed_mode_can_run_on_what_is_saved() {
    let r = rig(main_provider());
    let v = r.setup().models_view().await.unwrap();
    // no ladder and no Anthropic key: the plugin's own ladder has nothing to run on
    assert!(!v.governed.available);
    assert!(v.governed.why.unwrap().contains("Anthropic key"));
    assert_eq!(v.governed.allowed[0], "Claude Opus 5.5");

    r.fake
        .config_set(LADDER, &legacy_claude().to_string())
        .await
        .unwrap();
    let v = r.setup().models_view().await.unwrap();
    assert!(!v.governed.available);
    assert_eq!(
        v.governed
            .tiers
            .iter()
            .map(|t| t.frontier)
            .collect::<Vec<_>>(),
        [false, false, true]
    );
    assert!(v.governed.why.unwrap().starts_with("The haiku tier"));

    r.fake
        .config_set(
            LADDER,
            &json!({"tiers": [{"name": "opus", "model": "anthropic/claude-opus-5-5"}]}).to_string(),
        )
        .await
        .unwrap();
    let v = r.setup().models_view().await.unwrap();
    assert!(v.governed.available && v.governed.why.is_none());
}

#[tokio::test]
async fn fable_joins_the_subscription_ladder_only_when_the_user_opted_in_and_claude_code_serves_it()
{
    // opted in, and Claude Code 2.1.328 serves it: opus, then fable
    let r = rig(json!({}));
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.328 (Claude Code)");
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("fable", true);
    super::state::save(&r.fake.home, &st).unwrap();
    assert!(choose_subscription(&r).await.done);
    assert_eq!(ladder_names(&r).await, ["opus", "fable"]);

    // opted in, but 2.1.320 does not serve it (it needs 2.1.321): opus alone
    let r = rig(json!({}));
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.320 (Claude Code)");
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("fable", true);
    super::state::save(&r.fake.home, &st).unwrap();
    assert!(choose_subscription(&r).await.done);
    assert_eq!(ladder_names(&r).await, ["opus"]);
}

/// "Change models": the question is asked again and the user picks `choice`.
async fn choose_again(r: &Rig, choice: &str) -> super::Status {
    r.setup().reopen_models().unwrap();
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    choose(r, choice).await
}

fn heavy_of(v: &super::ModelsView, id: &str) -> (bool, bool, bool) {
    let c = v.heavy.iter().find(|c| c.id == id).unwrap();
    (c.applies, c.on, c.blocked.is_none())
}

#[tokio::test]
async fn the_models_tab_turns_fable_on_and_off_on_the_subscription_and_setup_run_again_keeps_the_choice()
 {
    let r = rig(json!({}));
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.328 (Claude Code)");
    assert!(choose_subscription(&r).await.done);
    let v = r.setup().models_view().await.unwrap();
    assert_eq!(heavy_of(&v, "fable"), (true, false, true));
    assert!(!heavy_of(&v, "grok").0, "no xAI key: no Grok choice");
    assert!(v.heavy[0].reason.contains("costs more per task"));

    let v = r.setup().set_heavy("fable", true).await.unwrap();
    assert!(heavy_of(&v, "fable").1);
    assert_eq!(ladder_names(&r).await, ["opus", "fable"]);
    assert!(v.governed.tiers.iter().any(|t| t.heavy && t.frontier));
    assert!(
        super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("fable")
    );

    // setup run again (choosing the subscription once more) keeps it
    assert!(choose_again(&r, "claude-subscription").await.done);
    assert_eq!(ladder_names(&r).await, ["opus", "fable"]);

    let v = r.setup().set_heavy("fable", false).await.unwrap();
    assert!(!heavy_of(&v, "fable").1);
    assert_eq!(ladder_names(&r).await, ["opus"]);
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("fable")
    );
    assert!(choose_again(&r, "claude-subscription").await.done);
    assert_eq!(ladder_names(&r).await, ["opus"]);

    // a Claude Code too old to serve it refuses, and writes nothing
    r.claude.signed_in("2.1.300 (Claude Code)");
    let v = r.setup().models_view().await.unwrap();
    assert_eq!(heavy_of(&v, "fable"), (true, false, false));
    let e = r.setup().set_heavy("fable", true).await.unwrap_err();
    assert!(e.to_string().contains("2.1.321"), "{e}");
    assert_eq!(ladder_names(&r).await, ["opus"]);
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("fable")
    );

    // an id that is not a heavy model is refused
    assert!(r.setup().set_heavy("opus", true).await.is_err());
}

#[tokio::test]
async fn on_an_anthropic_key_the_default_ladder_is_opus_alone_and_fable_is_the_same_opt_in() {
    let r = rig(json!({}));
    r.store
        .set("boopis.provider.anthropic", "api_key", KEY)
        .unwrap();
    r.claude.signed_in("2.1.328 (Claude Code)");
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains("Claude ladder: Opus 5.5 on your Anthropic key")
            && !receipt.contains("then Fable"),
        "{receipt}"
    );
    assert!(
        r.fake.config_get(LADDER).await.unwrap().is_none(),
        "the plugin's own default stands"
    );

    let v = r.setup().models_view().await.unwrap();
    assert!(v.governed.available);
    assert_eq!(heavy_of(&v, "fable"), (true, false, true));

    let v = r.setup().set_heavy("fable", true).await.unwrap();
    assert!(heavy_of(&v, "fable").1 && v.governed.available);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "opus", "model": "anthropic/claude-opus-5-5"},
            {"name": "fable", "model": "anthropic/claude-fable-5-2"}]})
    );
    let v = r.setup().set_heavy("fable", false).await.unwrap();
    assert!(!heavy_of(&v, "fable").1);
    assert_eq!(ladder_names(&r).await, ["opus"]);
}

#[test]
fn the_models_the_host_names_for_an_anthropic_key_are_the_plugins_own_frontier_ones_and_only_fable_is_heavy()
 {
    use super::providers::{ANTHROPIC, ANTHROPIC_FABLE, ANTHROPIC_OPUS};
    // the plugin's default ladder names these through the vendored contraprova: the two must not drift
    let vendored = include_str!("../../../../../plugins/boopis/_vendor/contraprova/interfaces.py");
    assert!(vendored.contains(&format!("OPUS = \"{ANTHROPIC_OPUS}\"")));
    assert!(vendored.contains(&format!("FABLE = \"{ANTHROPIC_FABLE}\"")));
    assert!(crate::frontier::is_frontier(ANTHROPIC, ANTHROPIC_OPUS));
    assert!(!crate::frontier::is_heavy(ANTHROPIC, ANTHROPIC_OPUS));
    assert!(crate::frontier::is_frontier(ANTHROPIC, ANTHROPIC_FABLE));
    assert!(crate::frontier::is_heavy(ANTHROPIC, ANTHROPIC_FABLE));
}

// ---- ADR-0037, the added families: every setup ladder, with and without the new models in the provider's list

fn models(list: &[&str]) -> Vec<String> {
    list.iter().map(|m| (*m).to_owned()).collect()
}

async fn chatgpt_ladder_for(listed: &[&str]) -> (Option<Value>, String) {
    let r = rig(json!({}));
    at_models(&r).await;
    choose(&r, "chatgpt-subscription").await;
    sign_in_to_chatgpt(&r);
    *r.fake.chatgpt_models.lock().unwrap() = models(listed);
    let s = r
        .setup()
        .advance(Some(answer("setup.chatgpt", json!({}), json!({}))))
        .await
        .unwrap();
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    (
        r.fake.config_get(LADDER).await.unwrap(),
        s.receipt.unwrap().lines.join("\n"),
    )
}

#[tokio::test]
async fn the_chatgpt_ladder_is_terra_then_sol_then_astra_from_what_the_account_lists() {
    let (ladder, receipt) = chatgpt_ladder_for(&[
        "gpt-6-luna",
        "gpt-6.2-astra",
        "gpt-6.3-sol",
        "gpt-6.2-sol",
        "gpt-6.1-sol",
        "gpt-6.1-terra",
        "gpt-6.2-terra",
        "gpt-6-terra",
        "gpt-6-astra",
    ])
    .await;
    assert_eq!(
        ladder.unwrap(),
        json!({"tiers": [
            {"name": "terra", "model": "openai-codex/gpt-6.1-terra"},
            {"name": "sol", "model": "openai-codex/gpt-6.2-sol"},
            {"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]})
    );
    assert!(
        receipt.contains(
            "gpt-6.1-terra, then gpt-6.2-sol, then gpt-6.2-astra on your ChatGPT sign-in"
        ),
        "{receipt}"
    );

    // each model on its own and in pairs: the rung the account lacks is left out, never guessed
    let own = |ladder: Option<Value>| {
        ladder.unwrap()["tiers"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    for (listed, want) in [
        (vec!["gpt-6.1-terra", "gpt-6-sol"], vec!["terra"]),
        (vec!["gpt-6.2-sol", "gpt-6-astra"], vec!["sol"]),
        (vec!["gpt-6.2-astra", "gpt-6.1-sol"], vec!["astra"]),
        (
            vec!["gpt-6.1-terra", "gpt-6.2-astra"],
            vec!["terra", "astra"],
        ),
        (vec!["gpt-6.2-sol", "gpt-6.1-terra"], vec!["terra", "sol"]),
    ] {
        let (ladder, _) = chatgpt_ladder_for(&listed).await;
        assert_eq!(own(ladder), want, "{listed:?}");
    }
    // none: no ladder, and the line says why (the other test of this file checks its words)
    let (ladder, receipt) = chatgpt_ladder_for(&["gpt-6-luna", "gpt-6.1-sol", "gpt-6-terra"]).await;
    assert!(ladder.is_none());
    assert!(
        receipt.contains("governed mode is unavailable"),
        "{receipt}"
    );
}

async fn gemini_ladder_for(listed: &[&str]) -> (Option<Value>, String) {
    let r = rig(json!({}));
    std::fs::write(r.fake.home.join(".env"), "GEMINI_API_KEY=abc\n").unwrap();
    *r.fake.gemini_models.lock().unwrap() = models(listed);
    at_models(&r).await;
    let s = choose(&r, "gemini").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    (
        r.fake.config_get(LADDER).await.unwrap(),
        s.receipt.unwrap().lines.join("\n"),
    )
}

#[tokio::test]
async fn the_gemini_ladder_is_hydrogen_then_neon_from_what_the_catalogue_lists_and_never_carbon() {
    let (ladder, receipt) = gemini_ladder_for(&[
        "gemini-3.8-flash",
        "gemini-4-neon",
        "gemini-4-carbon",
        "gemini-4-hydrogen",
    ])
    .await;
    assert_eq!(
        ladder.unwrap(),
        json!({"tiers": [
            {"name": "hydrogen", "model": "gemini/gemini-4-hydrogen"},
            {"name": "neon", "model": "gemini/gemini-4-neon"}]})
    );
    assert!(
        receipt.contains("gemini-4-hydrogen, then gemini-4-neon"),
        "{receipt}"
    );
    let (ladder, _) =
        gemini_ladder_for(&["gemini-4-neon", "gemini-4-carbon", "gemini-3-hydrogen"]).await;
    assert_eq!(
        ladder.unwrap(),
        json!({"tiers": [{"name": "neon", "model": "gemini/gemini-4-neon"}]})
    );
    // Carbon alone is allowed but is not on the ladder: no ladder, and the line says so
    let (ladder, receipt) = gemini_ladder_for(&["gemini-3.8-flash", "gemini-4-carbon"]).await;
    assert!(ladder.is_none());
    assert!(
        receipt.contains("no Gemini 4 Hydrogen or Gemini 4 Neon")
            && receipt.contains("Gemini 4 Carbon is frontier but heavy"),
        "{receipt}"
    );
}

#[tokio::test]
async fn setup_never_writes_a_heavy_model_to_a_ladder_it_builds_from_a_catalogue() {
    use super::providers::{CHATGPT_RUNGS, GEMINI_RUNGS, ladder_from_catalogue};
    // a catalogue that lists Grok and Fable under a provider is no way onto a ladder: the rungs name their families, and a heavy
    // family is never a rung
    let weird = models(&[
        "grok-4.7",
        "claude-fable-5-2",
        "gpt-6.2-sol",
        "gemini-4-neon",
    ]);
    for rungs in [CHATGPT_RUNGS, GEMINI_RUNGS] {
        for provider in ["openai-codex", "gemini", "xai", "anthropic"] {
            for (_, m) in ladder_from_catalogue(provider, &weird, rungs) {
                let (p, id) = crate::frontier::split(&m);
                assert!(!crate::frontier::is_heavy(p, id), "{m}");
            }
        }
    }
    for (family, _) in CHATGPT_RUNGS.iter().chain(GEMINI_RUNGS) {
        assert!(
            [
                "gpt-terra",
                "gpt-sol",
                "gpt-astra",
                "gemini-hydrogen",
                "gemini-neon"
            ]
            .contains(family),
            "{family}"
        );
    }
}

// ---- heavy models: Grok on an xAI key

fn xai_rig() -> Rig {
    let r = rig(json!({}));
    r.store.set("boopis.provider.xai", "api_key", KEY).unwrap();
    r
}

#[tokio::test]
async fn xai_alone_has_no_governed_mode_until_grok_is_turned_on_and_the_choice_is_remembered() {
    let r = xai_rig();
    // no ladder, no Anthropic key, an xAI key: governed mode is unavailable, and the reason says why and where the switch is
    let v = r.setup().models_view().await.unwrap();
    assert!(!v.governed.available);
    let why = v.governed.why.clone().unwrap();
    assert!(why.contains("Turn on Grok"), "{why}");
    assert_eq!(heavy_of(&v, "grok"), (true, false, true));
    assert!(!heavy_of(&v, "fable").0);
    let grok = v.heavy.iter().find(|c| c.id == "grok").unwrap();
    assert!(grok.reason.contains("costs more"), "{}", grok.reason);

    // choosing xAI in setup with the switch off writes no ladder and says so
    at_models(&r).await;
    let s = choose(&r, "xai").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(
        receipt.contains("governed mode stays unavailable on it until you turn on Grok"),
        "{receipt}"
    );

    // turning it on: Grok is the ladder, and the engine's default model
    let v = r.setup().set_heavy("grok", true).await.unwrap();
    assert!(
        heavy_of(&v, "grok").1 && v.governed.available,
        "{:?}",
        v.governed.why
    );
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "xai/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("grok-4.7"))
    );
    assert!(v.governed.tiers[0].heavy && v.governed.tiers[0].frontier);
    assert!(
        super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("grok")
    );

    // setup run again keeps it
    assert!(choose_again(&r, "xai").await.done);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "xai/grok-4.7"}]})
    );

    // turning it off takes it away: no ladder is left, and governed mode is unavailable again
    let v = r.setup().set_heavy("grok", false).await.unwrap();
    assert!(!heavy_of(&v, "grok").1 && !v.governed.available);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("grok")
    );
    let s = choose_again(&r, "xai").await;
    assert!(s.done);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
}

#[tokio::test]
async fn grok_needs_an_xai_key_and_a_grok_in_its_catalogue() {
    // no key: no choice to make
    let r = rig(json!({}));
    let v = r.setup().models_view().await.unwrap();
    assert!(!heavy_of(&v, "grok").0);
    assert!(r.setup().set_heavy("grok", true).await.is_err());

    // a key, but a catalogue with no Grok 4.7 or later: nothing is written, and nothing is remembered
    let r = xai_rig();
    *r.fake.xai_models.lock().unwrap() = models(&["grok-4.6", "grok-4"]);
    let e = r.setup().set_heavy("grok", true).await.unwrap_err();
    assert!(e.to_string().contains("no Grok 4.7 or later"), "{e}");
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("grok")
    );
}

#[tokio::test]
async fn the_xai_choice_asks_for_a_key_and_wires_it() {
    let r = rig(json!({}));
    at_models(&r).await;
    let form = choose(&r, "xai").await.form.unwrap();
    assert_eq!(form.form_id, "setup.credential.xai");
    assert_eq!(form.title, "Add your xAI API key");
    assert_eq!(
        form.schema.0["properties"]["value"]["x-secret-ref"],
        "secret://provider.xai/api_key"
    );
    let s = r
        .setup()
        .advance(Some(answer(
            "setup.credential.xai",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake
            .config_get("secrets.boopis_host.env.XAI_API_KEY")
            .await
            .unwrap(),
        Some(json!("secret://provider.xai/api_key"))
    );
    assert!(!r.fake.config.lock().unwrap().to_string().contains(KEY));
}

// ---- ADR-0037: the repair of the ladders the 0.1.6 candidate wrote

#[tokio::test]
async fn the_candidates_opus_and_fable_ladder_is_rewritten_to_opus_unless_the_user_opted_in() {
    let ladder = json!({"tiers": [
        {"name": "opus", "model": "claude-subscription-directsdk-experimental/opus"},
        {"name": "fable", "model": "claude-subscription-directsdk-experimental/fable"}]});
    let r = rig(main_provider());
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.328 (Claude Code)");
    finished_with(&r, &ladder).await;
    let c = r.setup().check().await.unwrap();
    assert!(c.needed, "{}", c.reason);
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(ladder_names(&r).await, ["opus"]);
    assert!(!r.setup().check().await.unwrap().needed);

    // the same ladder with Fable turned on is what the user asked for: nothing to do
    let r = rig(main_provider());
    r.fake.bundled_claude();
    r.claude.signed_in("2.1.328 (Claude Code)");
    finished_with(&r, &ladder).await;
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("fable", true);
    super::state::save(&r.fake.home, &st).unwrap();
    assert!(!r.setup().check().await.unwrap().needed);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        ladder,
        "left alone"
    );
}

#[tokio::test]
async fn the_candidates_astra_only_ladder_becomes_sol_then_astra_and_stays_when_sol_is_not_listed()
{
    let astra = json!({"tiers": [{"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]});
    let r = rig(main_provider());
    *r.fake.chatgpt_models.lock().unwrap() = models(&["gpt-6.2-sol", "gpt-6.2-astra"]);
    finished_with(&r, &astra).await;
    assert!(r.setup().check().await.unwrap().needed);
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "sol", "model": "openai-codex/gpt-6.2-sol"},
            {"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]})
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("gpt-6.2-sol"))
    );
    assert!(!r.setup().check().await.unwrap().needed);

    // the account lists no Sol: the same ladder stays, and it is recorded
    let r = rig(main_provider());
    *r.fake.chatgpt_models.lock().unwrap() = models(&["gpt-6.2-astra"]);
    finished_with(&r, &astra).await;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done);
    assert_eq!(r.fake.config_get(LADDER).await.unwrap().unwrap(), astra);
    assert!(!r.setup().check().await.unwrap().needed);
}

#[tokio::test]
async fn the_candidates_carbon_only_ladder_becomes_hydrogen_then_neon_and_stays_when_neither_is_listed()
 {
    let carbon = json!({"tiers": [{"name": "carbon", "model": "gemini/gemini-4-carbon"}]});
    let r = rig(main_provider());
    *r.fake.gemini_models.lock().unwrap() =
        models(&["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon"]);
    finished_with(&r, &carbon).await;
    assert!(r.setup().check().await.unwrap().needed);
    assert!(r.setup().advance(None).await.unwrap().done);
    assert_eq!(ladder_names(&r).await, ["hydrogen", "neon"]);

    let r = rig(main_provider());
    *r.fake.gemini_models.lock().unwrap() = models(&["gemini-4-carbon"]);
    finished_with(&r, &carbon).await;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        carbon,
        "Carbon is allowed: a working ladder is not taken away"
    );
}

#[tokio::test]
async fn a_hand_written_ladder_that_names_a_heavy_model_is_the_users_own_and_is_left_alone() {
    for hand in [
        json!({"tiers": [
            {"name": "cheap", "model": "anthropic/claude-opus-5-5"},
            {"name": "strong", "model": "anthropic/claude-fable-5-2"}]}),
        json!({"tiers": [{"name": "g", "model": "xai/grok-4.7"}]}),
        json!({"tiers": [
            {"name": "opus", "model": "claude-subscription-directsdk-experimental/opus"},
            {"name": "mine", "model": "claude-subscription-directsdk-experimental/fable"},
            {"name": "x", "model": "xai/grok-4.7"}]}),
    ] {
        let r = rig(main_provider());
        r.fake.bundled_claude();
        r.claude.signed_in("2.1.328 (Claude Code)");
        finished_with(&r, &hand).await;
        let c = r.setup().check().await.unwrap();
        assert!(!c.needed, "{}: {hand}", c.reason);
        // and when setup does run, the ladder is as it was and governed mode accepts it
        let mut st = super::state::load(&r.fake.home).unwrap();
        st.frontier_checked = false;
        st.ladders_checked = false;
        super::state::save(&r.fake.home, &st).unwrap();
        assert!(r.setup().advance(None).await.unwrap().done);
        assert_eq!(r.fake.config_get(LADDER).await.unwrap().unwrap(), hand);
        let v = r.setup().models_view().await.unwrap();
        assert!(v.governed.available, "{hand}");
        assert!(v.governed.tiers.iter().any(|t| t.heavy));
    }
}

#[test]
fn the_old_fable_opt_in_is_read_into_the_heavy_list_once() {
    let dir = tempfile::tempdir().unwrap();
    let p = super::state::path(dir.path());
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(&p, r#"{"schema_version": 1, "subscription_fable": true}"#).unwrap();
    let st = super::state::load(dir.path()).unwrap();
    assert!(st.optins().has("fable") && !st.optins().has("grok") && !st.subscription_fable);
    super::state::save(dir.path(), &st).unwrap();
    assert!(
        super::state::load(dir.path())
            .unwrap()
            .optins()
            .has("fable")
    );
    // turning it off sticks
    let mut st = super::state::load(dir.path()).unwrap();
    st.set_heavy("fable", false);
    super::state::save(dir.path(), &st).unwrap();
    assert!(
        !super::state::load(dir.path())
            .unwrap()
            .optins()
            .has("fable")
    );
}

// ---- ADR-0039: the Carbon switch, data-driven

fn gemini_rig(models_listed: &[&str]) -> Rig {
    let r = rig(json!({}));
    r.store
        .set("boopis.provider.gemini", "api_key", KEY)
        .unwrap();
    *r.fake.gemini_models.lock().unwrap() = models(models_listed);
    r
}

const GEMINI_ALL: &[&str] = &[
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-4-carbon",
];

async fn tier_names(r: &Rig) -> Vec<String> {
    ladder_names(r).await
}

#[tokio::test]
async fn carbon_is_a_switch_on_a_gemini_ladder_off_by_default_and_remembered() {
    let r = gemini_rig(GEMINI_ALL);
    at_models(&r).await;
    let s = choose(&r, "gemini").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        tier_names(&r).await,
        ["hydrogen", "neon"],
        "Carbon is not on the ladder setup writes"
    );

    let v = r.setup().models_view().await.unwrap();
    let carbon = v.heavy.iter().find(|c| c.id == "carbon").unwrap();
    assert!(carbon.applies && !carbon.on && carbon.blocked.is_none());
    // the words are the data's, and use ADR-0037's figures only
    let sw = crate::providers::catalogue().heavy("carbon").unwrap();
    assert_eq!(
        (carbon.label.as_str(), carbon.reason.as_str()),
        (sw.label.as_str(), sw.reason.as_str())
    );
    assert!(carbon.reason.contains("costs more") && !carbon.reason.contains('$'));
    assert!(
        v.governed
            .heavy
            .iter()
            .any(|h| h.starts_with("Gemini 4 Carbon"))
    );
    assert!(v.governed.available);

    // on: Carbon is the top tier, after Neon, and the choice is remembered
    let v = r.setup().set_heavy("carbon", true).await.unwrap();
    assert_eq!(tier_names(&r).await, ["hydrogen", "neon", "carbon"]);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap()["tiers"][2]["model"],
        "gemini/gemini-4-carbon"
    );
    assert_eq!(heavy_of(&v, "carbon"), (true, true, true));
    assert!(
        v.governed.available,
        "a heavy tier the user chose is still frontier"
    );
    assert!(
        v.governed
            .tiers
            .iter()
            .find(|t| t.name == "carbon")
            .unwrap()
            .heavy
    );
    assert!(
        super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("carbon")
    );
    // Fable and Grok are untouched by it
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("grok")
    );

    // setup run again (the Gemini choice) keeps Carbon because the user asked for it
    let s = choose_again(&r, "gemini").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(tier_names(&r).await, ["hydrogen", "neon", "carbon"]);
    let sets_before = r.fake.sets.lock().unwrap().len();
    let s = choose_again(&r, "gemini").await;
    assert!(s.done);
    let written: Vec<String> = r.fake.sets.lock().unwrap()[sets_before..]
        .iter()
        .filter(|k| k.contains("ladder"))
        .cloned()
        .collect();
    assert!(
        written.is_empty(),
        "running it again changes nothing: {written:?}"
    );

    // off: it is taken away, and the others stay
    let v = r.setup().set_heavy("carbon", false).await.unwrap();
    assert_eq!(tier_names(&r).await, ["hydrogen", "neon"]);
    assert_eq!(heavy_of(&v, "carbon"), (true, false, true));
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("carbon")
    );
    // off again is a no-op
    assert!(r.setup().set_heavy("carbon", false).await.is_ok());
}

#[tokio::test]
async fn the_carbon_switch_says_its_own_words_when_it_cannot_apply() {
    let sw = crate::providers::catalogue().heavy("carbon").unwrap();
    // no Gemini key, whatever the ladder: no choice to make, and never the xAI sentence
    let r = rig(json!({}));
    r.fake
        .config_set(
            LADDER,
            &json!({"tiers": [{"name": "neon", "model": "gemini/gemini-4-neon"}]}).to_string(),
        )
        .await
        .unwrap();
    let v = r.setup().models_view().await.unwrap();
    assert!(!v.heavy.iter().find(|c| c.id == "carbon").unwrap().applies);
    let e = r.setup().set_heavy("carbon", true).await.unwrap_err();
    assert_eq!(e.to_string(), sw.not_applicable);
    assert!(!e.to_string().contains("xAI"), "{e}");

    // a key but no ladder: the plugin's own default ladder is Claude, so Carbon has no ladder to join
    let r = gemini_rig(GEMINI_ALL);
    let v = r.setup().models_view().await.unwrap();
    assert!(!v.heavy.iter().find(|c| c.id == "carbon").unwrap().applies);
    assert_eq!(
        r.setup()
            .set_heavy("carbon", true)
            .await
            .unwrap_err()
            .to_string(),
        sw.not_applicable
    );

    // a key and a Claude ladder: not a Gemini one
    let r = gemini_rig(GEMINI_ALL);
    r.fake
        .config_set(
            LADDER,
            &json!({"tiers": [{"name": "opus", "model": "anthropic/claude-opus-5-5"}]}).to_string(),
        )
        .await
        .unwrap();
    assert!(r.setup().set_heavy("carbon", true).await.is_err());

    // a Gemini ladder and a key, but a catalogue with no Carbon: nothing to turn on, nothing written, nothing remembered
    let r = gemini_rig(&["gemini-4-hydrogen", "gemini-4-neon", "gemini-3-carbon"]);
    r.fake
        .config_set(
            LADDER,
            &json!({"tiers": [{"name": "hydrogen", "model": "gemini/gemini-4-hydrogen"}]})
                .to_string(),
        )
        .await
        .unwrap();
    let e = r.setup().set_heavy("carbon", true).await.unwrap_err();
    assert_eq!(e.to_string(), sw.none_listed.clone().unwrap());
    assert!(
        !super::state::load(&r.fake.home)
            .unwrap()
            .optins()
            .has("carbon")
    );
    assert_eq!(tier_names(&r).await, ["hydrogen"]);

    // Neon is not a heavy model, and an id the data does not know is an invalid answer
    for id in ["neon", "hydrogen", "opus", ""] {
        let e = r.setup().set_heavy(id, true).await.unwrap_err();
        assert_eq!(e.code(), "hx.setup.invalid_answer", "{id}");
    }
}

#[tokio::test]
async fn the_three_switches_say_their_own_sentences_and_do_not_borrow_each_others() {
    // the old two-way branch answered every other id with the xAI sentence: each switch now says its own
    let r = rig(json!({}));
    for id in ["fable", "grok", "carbon"] {
        let sw = crate::providers::catalogue().heavy(id).unwrap();
        let e = r.setup().set_heavy(id, true).await.unwrap_err();
        assert_eq!(e.to_string(), sw.not_applicable, "{id}");
        assert_eq!(e.code(), "hx.setup.subscription_unavailable");
    }
}

#[tokio::test]
async fn the_candidates_carbon_ladder_keeps_carbon_only_for_a_user_who_turned_it_on() {
    let carbon = json!({"tiers": [{"name": "carbon", "model": "gemini/gemini-4-carbon"}]});
    // never asked for it: Hydrogen then Neon, as before
    let r = gemini_rig(GEMINI_ALL);
    finished_with(&r, &carbon).await;
    assert!(r.setup().advance(None).await.unwrap().done);
    assert_eq!(tier_names(&r).await, ["hydrogen", "neon"]);
    // turned on first: the rewritten ladder carries Carbon again
    let r = gemini_rig(GEMINI_ALL);
    finished_with(&r, &carbon).await;
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("carbon", true);
    super::state::save(&r.fake.home, &st).unwrap();
    assert!(r.setup().advance(None).await.unwrap().done);
    assert_eq!(tier_names(&r).await, ["hydrogen", "neon", "carbon"]);
}

#[tokio::test]
async fn a_hand_written_gemini_ladder_with_carbon_is_the_users_own() {
    let hand = json!({"tiers": [
        {"name": "cheap", "model": "gemini/gemini-4-hydrogen"},
        {"name": "big", "model": "gemini/gemini-4-carbon"}]});
    let r = gemini_rig(GEMINI_ALL);
    finished_with(&r, &hand).await;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done);
    assert_eq!(r.fake.config_get(LADDER).await.unwrap().unwrap(), hand);
    let v = r.setup().models_view().await.unwrap();
    assert!(v.governed.available);
    assert_eq!(
        heavy_of(&v, "carbon"),
        (true, true, true),
        "it reads as on: the user put it there"
    );
}

// ---- ADR-0039: the Terra rung, repaired once

fn chatgpt_06() -> Value {
    json!({"tiers": [
        {"name": "sol", "model": "openai-codex/gpt-6.2-sol"},
        {"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]})
}

async fn finished_0_1_6(r: &Rig, ladder: &Value) {
    finished_with(r, ladder).await;
    // an install of 0.1.6 had its ladders checked already; the Terra check is new
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.frontier_checked = true;
    st.ladders_checked = true;
    super::state::save(&r.fake.home, &st).unwrap();
}

#[tokio::test]
async fn the_0_1_6_chatgpt_ladder_gains_terra_once_when_the_account_lists_it() {
    let r = rig(main_provider());
    *r.fake.chatgpt_models.lock().unwrap() =
        models(&["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"]);
    finished_0_1_6(&r, &chatgpt_06()).await;
    assert!(
        r.setup().check().await.unwrap().needed,
        "the Terra check is new"
    );
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "terra", "model": "openai-codex/gpt-6.1-terra"},
            {"name": "sol", "model": "openai-codex/gpt-6.2-sol"},
            {"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]})
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("gpt-6.1-terra"))
    );
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("GPT-6.1 Terra is the cheapest GPT rung")
    );
    assert!(!r.setup().check().await.unwrap().needed, "once per install");
    // the user then takes Terra off by hand: it is theirs now, and setup does not put it back
    let hand = json!({"tiers": [{"name": "sol", "model": "openai-codex/gpt-6.2-sol"}]});
    r.fake.config_set(LADDER, &hand.to_string()).await.unwrap();
    assert!(!r.setup().check().await.unwrap().needed);
    r.setup().advance(None).await.unwrap();
    assert_eq!(r.fake.config_get(LADDER).await.unwrap().unwrap(), hand);
}

#[tokio::test]
async fn the_0_1_6_ladders_of_one_rung_gain_terra_too() {
    for old in [
        json!({"tiers": [{"name": "sol", "model": "openai-codex/gpt-6.2-sol"}]}),
        json!({"tiers": [{"name": "astra", "model": "openai-codex/gpt-6.2-astra"}]}),
    ] {
        let r = rig(main_provider());
        *r.fake.chatgpt_models.lock().unwrap() =
            models(&["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"]);
        finished_0_1_6(&r, &old).await;
        assert!(r.setup().advance(None).await.unwrap().done);
        let names = ladder_names(&r).await;
        assert_eq!(names[0], "terra");
        assert!(names.len() >= 2);
    }
}

#[tokio::test]
async fn without_terra_listed_the_0_1_6_ladder_stays_and_is_recorded_as_checked() {
    let r = rig(main_provider());
    *r.fake.chatgpt_models.lock().unwrap() =
        models(&["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-terra"]);
    finished_0_1_6(&r, &chatgpt_06()).await;
    let s = r.setup().advance(None).await.unwrap();
    assert!(s.done);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        chatgpt_06()
    );
    assert!(!r.setup().check().await.unwrap().needed);
    assert!(super::state::load(&r.fake.home).unwrap().terra_checked);
}

#[tokio::test]
async fn a_hand_written_chatgpt_ladder_is_never_given_terra() {
    for hand in [
        // the same models under names the user chose
        json!({"tiers": [{"name": "a", "model": "openai-codex/gpt-6.2-sol"}, {"name": "b", "model": "openai-codex/gpt-6.2-astra"}]}),
        // sol and astra with a tier of their own after them
        json!({"tiers": [{"name": "sol", "model": "openai-codex/gpt-6.2-sol"}, {"name": "astra", "model": "openai-codex/gpt-6.2-astra"}, {"name": "mine", "model": "custom-x/y"}]}),
        // astra before sol: setup never wrote that order
        json!({"tiers": [{"name": "astra", "model": "openai-codex/gpt-6.2-astra"}, {"name": "sol", "model": "openai-codex/gpt-6.2-sol"}]}),
    ] {
        let r = rig(main_provider());
        *r.fake.chatgpt_models.lock().unwrap() =
            models(&["gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"]);
        finished_0_1_6(&r, &hand).await;
        r.setup().advance(None).await.unwrap();
        assert_eq!(
            r.fake.config_get(LADDER).await.unwrap().unwrap(),
            hand,
            "{hand}"
        );
    }
}

// ---- ADR-0039: the OpenAI key

#[tokio::test]
async fn the_openai_key_choice_asks_for_a_key_wires_it_and_writes_terra_sol_astra() {
    let r = rig(json!({}));
    *r.fake.chatgpt_models.lock().unwrap() = models(&[
        "gpt-6-luna",
        "gpt-6.1-terra",
        "gpt-6.2-sol",
        "gpt-6.2-astra",
    ]);
    let form = {
        at_models(&r).await;
        choose(&r, "openai-key").await.form.unwrap()
    };
    assert_eq!(form.form_id, "setup.credential.openai-api");
    assert_eq!(form.title, "Add your OpenAI API key");
    assert_eq!(
        form.schema.0["properties"]["value"]["x-secret-ref"],
        "secret://provider.openai-api/api_key"
    );
    assert_eq!(form.links.len(), 1);
    let s = r
        .setup()
        .advance(Some(answer(
            "setup.credential.openai-api",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.store
            .get("boopis.provider.openai-api", "api_key")
            .unwrap()
            .as_deref(),
        Some(KEY)
    );
    assert!(
        r.store
            .get("boopis.provider.openai", "api_key")
            .unwrap()
            .is_none()
    );
    assert_eq!(
        r.fake
            .config_get("secrets.boopis_host.env.OPENAI_API_KEY")
            .await
            .unwrap(),
        Some(json!("secret://provider.openai-api/api_key"))
    );
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "terra", "model": "openai-api/gpt-6.1-terra"},
            {"name": "sol", "model": "openai-api/gpt-6.2-sol"},
            {"name": "astra", "model": "openai-api/gpt-6.2-astra"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("openai-api"))
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("gpt-6.1-terra"))
    );
    assert!(!r.fake.config.lock().unwrap().to_string().contains(KEY));
    // every tier is frontier, and none is heavy
    let v = r.setup().models_view().await.unwrap();
    assert!(v.governed.available);

    // setup run again changes nothing
    let before = r.fake.sets.lock().unwrap().len();
    let s = choose_again(&r, "openai-key").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.sets.lock().unwrap().len(),
        before,
        "the second run wrote nothing"
    );
}

#[tokio::test]
async fn an_openai_key_that_lists_none_of_the_three_writes_no_ladder_and_says_so() {
    let r = rig(json!({}));
    r.store
        .set("boopis.provider.openai-api", "api_key", KEY)
        .unwrap();
    *r.fake.chatgpt_models.lock().unwrap() = models(&["gpt-6-luna", "gpt-6-terra", "gpt-6.1-sol"]);
    at_models(&r).await;
    let s = choose(&r, "openai-key").await;
    assert!(s.done);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("governed mode is unavailable on it")
    );
}

#[tokio::test]
async fn a_bad_answer_to_the_openai_key_form_is_invalid() {
    let r = rig(json!({}));
    at_models(&r).await;
    choose(&r, "openai-key").await;
    let e = r
        .setup()
        .advance(Some(answer(
            "setup.credential.openai-api",
            json!({}),
            json!({}),
        )))
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.setup.invalid_answer");
    let e = r
        .setup()
        .advance(Some(answer(
            "setup.credential.xai",
            json!({}),
            json!({"value": KEY}),
        )))
        .await
        .unwrap_err();
    assert_eq!(
        e.code(),
        "hx.setup.invalid_answer",
        "an answer to another form"
    );
}

// ---- ADR-0039: the xAI ways that are not a key (the SuperGrok sign-in, the user's own grok program)

use crate::xai::cli::{GrokCli, Probe as GrokProbe, State as GrokState};

struct FakeGrok(Mutex<GrokProbe>);

#[async_trait]
impl GrokCli for FakeGrok {
    async fn probe(&self) -> GrokProbe {
        self.0.lock().unwrap().clone()
    }
}

fn grok(state: GrokState) -> Arc<FakeGrok> {
    Arc::new(FakeGrok(Mutex::new(crate::xai::cli::assess(
        state != GrokState::NotInstalled,
        Some("grok 1.0.41"),
        (state == GrokState::SignedIn).then_some("You are logged in with SuperGrok"),
    ))))
}

fn xai_rig_with(r: &Rig, signed_in: bool, program: &Arc<FakeGrok>) -> Setup {
    let xai = crate::xai::Xai::new(
        r.store.clone(),
        Arc::new(NoNetwork),
        crate::xai::Timing::app(),
    );
    if signed_in {
        r.store.set("boopis.xai", "access_token", "at").unwrap();
        r.store.set("boopis.xai", "refresh_token", "rt").unwrap();
    }
    r.setup().with_xai(Arc::new(xai)).with_grok(program.clone())
}

/// "Change models" with a Setup that knows the xAI sign-in and the grok program, then the pick.
async fn choose_with(r: &Rig, setup: Setup, choice: &str) -> super::Status {
    r.setup().reopen_models().unwrap();
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    let a = answer("setup.ladder", json!({"choice": choice}), json!({}));
    setup.advance(Some(a)).await.unwrap()
}

#[tokio::test]
async fn the_models_question_offers_the_program_only_while_the_supergrok_sign_in_is_not_in_use() {
    // signed out: both are offered
    let r = rig(json!({}));
    let program = grok(GrokState::SignedIn);
    let form = {
        let setup = xai_rig_with(&r, false, &program);
        setup.advance(None).await.unwrap();
        setup.advance(None).await.unwrap().form.unwrap()
    };
    let ids = enum_of(&form, "choice");
    assert!(
        ids.contains(&"xai-subscription".to_owned()) && ids.contains(&"grok-cli".to_owned()),
        "{ids:?}"
    );
    assert!(ids.contains(&"xai".to_owned()), "the key way stays");

    // signed in: the program is not offered
    let r = rig(json!({}));
    let form = {
        let setup = xai_rig_with(&r, true, &program);
        setup.advance(None).await.unwrap();
        setup.advance(None).await.unwrap().form.unwrap()
    };
    let ids = enum_of(&form, "choice");
    assert!(ids.contains(&"xai-subscription".to_owned()));
    assert!(!ids.contains(&"grok-cli".to_owned()), "{ids:?}");
}

#[tokio::test]
async fn the_supergrok_choice_asks_for_the_sign_in_then_writes_its_own_route_once_grok_is_on() {
    let r = rig(json!({}));
    let program = grok(GrokState::SignedOut);
    at_models(&r).await;
    // not signed in: the card's form, with the sign-in named (never a command)
    let s = choose_with(&r, xai_rig_with(&r, false, &program), "xai-subscription").await;
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.xai");
    assert_eq!(form.signin.as_ref().unwrap().provider, "xai");
    assert!(
        form.body.contains("API key"),
        "the way out of a refusal is named"
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // signed in, Grok off: nothing is written, and the line says why
    let s = choose_with(&r, xai_rig_with(&r, true, &program), "xai-subscription").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(s.receipt.unwrap().lines.join("\n").contains("turn on Grok"));

    // Grok on: the ladder and the default model are the sign-in's provider, and nothing names the key's
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("grok", true);
    super::state::save(&r.fake.home, &st).unwrap();
    let s = choose_with(&r, xai_rig_with(&r, true, &program), "xai-subscription").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "xai-oauth/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("xai-oauth"))
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("grok-4.7"))
    );
    // no key or token in the configuration
    let cfg = r.fake.config.lock().unwrap().to_string();
    assert!(!cfg.contains("\"at\"") && !cfg.contains("\"rt\""), "{cfg}");

    // switching to the key way rewrites the route whole: no tier is left naming the sign-in
    r.store.set("boopis.provider.xai", "api_key", KEY).unwrap();
    assert!(choose_again(&r, "xai").await.done);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "xai/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("xai"))
    );
}

#[tokio::test]
async fn the_program_choice_looks_at_grok_says_how_to_install_it_and_writes_its_own_route() {
    let r = rig(json!({}));
    at_models(&r).await;
    // not installed: the install command, no sign-in button (grok does its own login)
    let missing = grok(GrokState::NotInstalled);
    let form = choose_with(&r, xai_rig_with(&r, false, &missing), "grok-cli")
        .await
        .form
        .unwrap();
    assert_eq!(form.form_id, "setup.grok");
    assert!(form.title.contains("Install"));
    assert!(form.body.contains("grok login") && form.body.contains("x.ai/cli/install"));
    assert!(form.signin.is_none());
    // installed, signed out
    let out = grok(GrokState::SignedOut);
    let form = choose_with(&r, xai_rig_with(&r, false, &out), "grok-cli")
        .await
        .form
        .unwrap();
    assert!(
        form.title.contains("Sign in") && form.contents.iter().any(|c| c.1.contains("grok login"))
    );

    // ready, but the engine lacks the plugin: said plainly
    let ready = grok(GrokState::SignedIn);
    r.setup().reopen_models().unwrap();
    let setup = xai_rig_with(&r, false, &ready);
    setup.advance(None).await.unwrap();
    let e = setup
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "grok-cli"}),
            json!({}),
        )))
        .await;
    assert!(
        format!("{e:?}").contains("subscription_unavailable") || e.is_err(),
        "{e:?}"
    );
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "grok-acp".into(),
        enabled: false,
    });
    // ready, plugin present but off: it is enabled (the user chose it just now), Grok off writes no ladder
    let s = choose_with(&r, xai_rig_with(&r, false, &ready), "grok-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(
        r.fake
            .plugins
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.name == "grok-acp" && p.enabled)
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // Grok on: the ladder is grok-acp's
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("grok", true);
    super::state::save(&r.fake.home, &st).unwrap();
    let s = choose_with(&r, xai_rig_with(&r, false, &ready), "grok-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "grok-acp/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("grok-acp"))
    );
}

// ---- ADR-0071: the user's own agy, Google's Antigravity program

struct FakeAgy(Mutex<crate::agy::Probe>);

#[async_trait]
impl crate::agy::AgyCli for FakeAgy {
    async fn probe(&self) -> crate::agy::Probe {
        self.0.lock().unwrap().clone()
    }
}

fn agy(state: crate::agy::State) -> Arc<FakeAgy> {
    use crate::agy::State;
    Arc::new(FakeAgy(Mutex::new(crate::agy::assess(
        state != State::NotInstalled,
        Some(if state == State::OldVersion {
            "1.2.9"
        } else {
            "agy 1.2.11"
        }),
        Some(state == State::SignedIn),
    ))))
}

#[tokio::test]
async fn the_agy_choice_looks_at_the_program_places_the_launcher_and_writes_a_gemini_ladder_on_it()
{
    use crate::agy::State;
    let r = rig(json!({}));
    let form = at_models(&r).await.form.unwrap();
    let ids = enum_of(&form, "choice");
    assert_eq!(
        ids.contains(&"antigravity-cli".to_owned()),
        !cfg!(windows),
        "offered on Linux and macOS: {ids:?}"
    );
    assert!(ids.contains(&"gemini".to_owned()), "the key way stays");

    // not installed: Google's install command and agy's own sign-in, never a sign-in button
    let form = choose_with(
        &r,
        r.setup().with_agy(agy(State::NotInstalled)),
        "antigravity-cli",
    )
    .await
    .form
    .unwrap();
    assert_eq!(form.form_id, "setup.agy");
    assert!(form.title.contains("Install"));
    assert!(
        form.body.contains("agy login")
            && form
                .contents
                .iter()
                .any(|c| c.1.contains("https://antigravity.google/cli/install.sh"))
    );
    assert!(form.signin.is_none());
    // signed out, and too old
    let form = choose_with(
        &r,
        r.setup().with_agy(agy(State::SignedOut)),
        "antigravity-cli",
    )
    .await
    .form
    .unwrap();
    assert!(form.title.contains("Sign in") && form.contents.iter().any(|c| c.1 == "`agy login`"));
    let form = choose_with(
        &r,
        r.setup().with_agy(agy(State::OldVersion)),
        "antigravity-cli",
    )
    .await
    .form
    .unwrap();
    assert!(form.title.contains("Update") && form.body.contains("1.2.10"));
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // signed in, but the engine does not carry the plugin: said plainly, nothing written
    let ready = agy(State::SignedIn);
    r.setup().reopen_models().unwrap();
    let setup = r.setup().with_agy(ready.clone());
    setup.advance(None).await.unwrap();
    let e = setup
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "antigravity-cli"}),
            json!({}),
        )))
        .await;
    assert!(
        format!("{e:?}").contains("subscription_unavailable") || e.is_err(),
        "{e:?}"
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // carried and off: enabled, the launcher placed, the ladder Hydrogen then Neon on antigravity-agy (Carbon is heavy)
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "antigravity-agy".into(),
        enabled: false,
    });
    let s = choose_with(&r, r.setup().with_agy(ready.clone()), "antigravity-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(
        r.fake
            .plugins
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.name == "antigravity-agy" && p.enabled)
    );
    if cfg!(unix) {
        let launcher = crate::agy::launcher_path(&r.fake.home);
        assert_eq!(
            std::fs::read_to_string(launcher).unwrap(),
            crate::agy::launcher_script()
        );
    }
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "hydrogen", "model": "antigravity-agy/gemini-4-hydrogen-low"},
            {"name": "neon", "model": "antigravity-agy/gemini-4-neon-high"}
        ]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("antigravity-agy"))
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("gemini-4-hydrogen-low"))
    );

    // Carbon on: it joins after Neon, from what agy lists
    let mut st = super::state::load(&r.fake.home).unwrap();
    st.set_heavy("carbon", true);
    super::state::save(&r.fake.home, &st).unwrap();
    assert!(
        choose_with(&r, r.setup().with_agy(ready.clone()), "antigravity-cli")
            .await
            .done
    );
    let tiers = r.fake.config_get(LADDER).await.unwrap().unwrap();
    assert_eq!(
        tiers["tiers"][2],
        json!({"name": "carbon", "model": "antigravity-agy/gemini-4-carbon-high"})
    );

    // a program that lists no frontier Gemini: nothing is written, and the line says governed mode is unavailable on it
    let r = rig(json!({}));
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "antigravity-agy".into(),
        enabled: true,
    });
    *r.fake.agy_models.lock().unwrap() = models(&["gemini-3.8-flash-low", "claude-sonnet-4-6"]);
    at_models(&r).await;
    let s = choose_with(&r, r.setup().with_agy(ready), "antigravity-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("governed mode is unavailable on it")
    );
}

// ---------------------------------------------------------------- the hub: connect many, continue; do it later

#[tokio::test]
async fn the_hub_s_two_answers_come_after_the_choices_and_the_free_tier_stays_the_default() {
    let r = rig(json!({}));
    let form = at_models(&r).await.form.unwrap();
    let ids = enum_of(&form, "choice");
    assert!(ids.contains(&"connected".to_owned()) && ids.contains(&"later".to_owned()));
    assert_eq!(ids[0], "free", "free stays first");
    assert_eq!(form.schema.0["properties"]["choice"]["default"], "free");
    let names = &form.schema.0["properties"]["choice"]["enumNames"];
    assert!(names.to_string().contains("Do it later"));
}

#[tokio::test]
async fn continue_with_nothing_connected_is_the_free_choice() {
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(true, true);
        f.after = welcome(true, true);
    }
    at_models(&r).await;
    let s = choose(&r, "connected").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "free", "model": "nous/nous/welcome"}]})
    );
    let on_disk = std::fs::read_to_string(super::state::path(&r.fake.home)).unwrap();
    assert!(
        on_disk.contains("\"free\"") && !on_disk.contains("connected"),
        "setup.json keeps the concrete decision: {on_disk}"
    );
}

#[tokio::test]
async fn continue_reads_what_is_connected_and_writes_the_route_and_ladder_from_it() {
    let r = rig(json!({}));
    sign_in_to_chatgpt(&r);
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into(), "gpt-6.2-sol".into()];
    at_models(&r).await;
    let s = choose(&r, "connected").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    let ladder = r.fake.config_get(LADDER).await.unwrap().unwrap();
    assert!(
        ladder.to_string().contains("openai-codex/gpt-6.2-sol"),
        "{ladder}"
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap().unwrap(),
        json!("openai-codex"),
        "the engine's own default follows the ladder"
    );
    let on_disk = std::fs::read_to_string(super::state::path(&r.fake.home)).unwrap();
    assert!(
        on_disk.contains("chatgpt-subscription") && !on_disk.contains("rt-setup"),
        "a decision, never a secret: {on_disk}"
    );
    // running it again changes nothing that is already right
    let sets = r.fake.sets.lock().unwrap().len();
    let again = r.setup().advance(None).await.unwrap();
    assert!(again.done);
    assert_eq!(r.fake.sets.lock().unwrap().len(), sets);
}

#[tokio::test]
async fn continue_prefers_the_claude_login_over_the_other_labs_and_a_signed_out_one_is_not_connected()
 {
    let r = rig(json!({}));
    sign_in_to_chatgpt(&r);
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-sol".into()];
    // Claude Code is not signed in: the ChatGPT sign-in is the default
    let setup = r.setup();
    let a = at_models(&r).await;
    assert_eq!(a.form.as_ref().unwrap().form_id, "setup.ladder");
    let s = setup
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "connected"}),
            json!({}),
        )))
        .await
        .unwrap();
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("ChatGPT subscription")
    );
}

#[tokio::test]
async fn do_it_later_is_the_free_choice_and_says_where_to_connect_when_the_free_tier_is_not_there()
{
    // the free tier is there
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(true, true);
        f.after = welcome(true, true);
    }
    at_models(&r).await;
    let s = choose(&r, "later").await;
    assert!(s.done && s.form.is_none());
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "free", "model": "nous/nous/welcome"}]})
    );
    // the free tier is not available: the person still starts, with the reason and where to connect
    let r = rig(json!({}));
    {
        let mut f = r.fake.free.lock().unwrap();
        f.before = welcome(false, false);
        f.after = welcome(false, false);
    }
    at_models(&r).await;
    let s = choose(&r, "later").await;
    assert!(s.done && s.form.is_none(), "{:?}", s.steps);
    assert_eq!(state_of(&s, "models"), StepState::Skipped);
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("Settings, Models")
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    // and it is not asked again
    let again = r.setup().advance(None).await.unwrap();
    assert!(again.done && again.form.is_none());
}
