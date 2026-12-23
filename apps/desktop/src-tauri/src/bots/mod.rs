//! Bots: the named profiles boopis makes (ADR-0006, ADR-0042), and what each one's home needs to run like the root's.
//!
//! A bot's engine home is `<root>/profiles/<bot>`, and the engine gives every home its own plugins, configuration and
//! secret sources. A profile made with `profiles.create` starts with none of what setup gave the root, so before this a bot
//! could not reach the model the user signed in to ("Unknown provider"), ran without the boopis plugin (no governance, no
//! secret channel, no hand-over of the sign-ins), and no group could seat it. `prepare` gives one bot all of it, in this
//! order, each step only when something differs (so it is idempotent, and a home that already holds the owner's hand-made
//! fixes is left as it is where they are right):
//! 1. the plugins: boopis and every plugin the runtime carries, linked or copied into `<bot>/plugins/` (`links`);
//! 2. its configuration, through the engine's own CLI in the bot's home: the root's secret-source wiring
//!    (`secrets.boopis_host`), the three settings the user agreed to in setup, the plugin's `hx_path`, its mode (the bot's
//!    Governed switch, which is opt-in) and a ladder of the bot's own model when that model is frontier; its skills made for
//!    another OS switched off and, on a new bot, the engine's bundled skills outside the bots' default index (`skills`);
//! 3. `plugins enable boopis` in the bot's home, which also makes the running gateway load it;
//! 4. in the root, `hosted_rooms.profiles.<bot>` = the bot's home, so a group can seat it (the engine's
//!    `session_hosted_members`; `release` removes it when the bot is archived or deleted);
//! 5. the skills in the bot's `skills/` (`give_handoffs`: the plugin's `bots.guide`; asked again when its place changes), so a
//!    bot made anywhere, and every bot of an upgraded install, has them whether or not the window ever opens;
//! 6. its toolsets (`toolsets`, ADR-0048): the role's defaults once, and `kanban` once it is on a board.
//!
//! Beside those, `prepare` and `repair` list the paths a bot's instructions name that are not there (`soul`), for the log;
//! they are never a problem, since the bot still works. `repair` runs that for every bot once per start, after the first link
//! to the gateway, and, once per install, makes every existing bot ungoverned (its saved "governed" was the old default and
//! never took effect); a bot that never had the default skill index gets it once (`skills::Given`). The host never edits the
//! engine's files: everything goes through `hermes config`, `hermes plugins` and the plugin's own `bots.*` methods (ADR-0014).

mod enable;
use enable::done_problem;
pub mod engine;
mod house;
#[cfg(test)]
mod house_tests;
pub mod limit;
pub mod links;
pub mod main;
#[cfg(test)]
mod main_tests;
pub mod model;
#[cfg(test)]
mod place_tests;
pub mod run;
pub mod skills;
pub mod soul;
#[cfg(test)]
mod tests;
pub mod toolsets;
mod toolsets_given;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::error::{Error, Result};
use crate::frontier;

pub use links::{Placed, Strategy};

/// The plugin every bot gets first.
pub const BOOPIS: &str = "boopis";
/// What an archived bot's profile is called: this, then its name (the plugin's rule, `bots/homes.py`).
pub const ARCHIVE_PREFIX: &str = "archived--";
/// Files that make a folder under `profiles/` a profile (the plugin's `IDENTITY`, the engine's markers).
const IDENTITY: &[&str] = &[
    "config.yaml",
    ".env",
    "SOUL.md",
    "profile.yaml",
    "auth.json",
    "state.db",
];
/// The engine settings setup applies by itself (`setup::wanted`; ADR-0006, amended 29 November 2026), carried to every bot the way
/// the root has them. boopis changes these and no others.
pub const SETUP_SETTINGS: &[&str] = &[
    "tools.tool_search.enabled",
    "delegation.backend",
    "plugins.entries.boopis.allow_gateway_injection",
];
const SETTINGS: &str = "plugins.entries.boopis.settings";
const ROOMS: &str = "hosted_rooms.profiles";
/// Who may answer a bot's approvals on a chat platform: `[]`, the requester and the platform's admins (H6).
const APPROVERS: &str = "approvals.approvers";
/// The engine's own switch against installing plugins by itself (ADR-0023, amendment of 28 November 2026). A bot's profile
/// has a `config.yaml` of its own, which the root's does not reach.
pub const LAZY_INSTALLS: &str = "security.allow_lazy_installs";

/// What `prepare` and `repair` ask of the engine, behind a trait so the tests run them over a temporary home.
#[async_trait]
pub trait Engine: Send + Sync {
    /// A value of `home`'s configuration (`hermes config get --json`), `None` when unset.
    async fn config_get(&self, home: &Path, key: &str) -> Result<Option<Value>>;
    /// Set one value in `home`'s configuration (`hermes config set`); JSON text for objects, lists and booleans.
    async fn config_set(&self, home: &Path, key: &str, value: &str) -> Result<()>;
    /// Set several configuration values in `home`, and say of each whether it was set, in their order.
    async fn config_set_all(&self, home: &Path, writes: &[(String, Value)]) -> Vec<Result<()>> {
        let mut said = Vec::with_capacity(writes.len());
        for (key, value) in writes {
            said.push(self.config_set(home, key, &as_text(value)).await);
        }
        said
    }
    /// Which engine this is, exactly; `None` when that is not known.
    fn code(&self) -> Option<String> {
        None
    }
    /// Set every value in one request to the running engine; `false` when not all of them are in.
    async fn write_together(&self, _home: &Path, _writes: &[(String, Value)]) -> bool {
        false
    }
    /// Remove one value (`hermes config unset`).
    async fn config_unset(&self, home: &Path, key: &str) -> Result<()>;
    /// `hermes plugins enable <name>` in `home` (it also asks the running gateway to load it).
    async fn enable_plugin(&self, home: &Path, name: &str) -> Result<()>;
    /// One request on a short link to the root's gateway (the plugin's `bots.*`, `profiles.*`).
    async fn call(&self, root: &Path, method: &str, params: Value) -> Result<Value>;
    /// Ask the root's gateway to discover `home`'s plugins again; an error means it could not (no socket on this OS, an
    /// older gateway), and the caller restarts instead.
    async fn reload_plugins(&self, root: &Path, home: &Path) -> Result<()>;
    /// Restart the root's gateway unless work is running; `false` when it was left running.
    async fn restart_when_idle(&self, root: &Path) -> Result<bool>;
    /// The engine's live kanban boards, `(slug, name)` (its `kanban boards list`, archived ones left out). An engine that
    /// cannot say has none to give: which bots are on a board is then unknown, and their `kanban` is left as it is.
    async fn boards(&self, _root: &Path) -> Result<Vec<(String, String)>> {
        Err(Error::Unavailable("this engine lists no boards".into()))
    }
    /// Who the cards on the board `slug` are assigned to (its `kanban --board <slug> list`).
    async fn board_assignees(&self, _root: &Path, _slug: &str) -> Result<Vec<String>> {
        Err(Error::Unavailable("this engine lists no boards".into()))
    }
}

/// Where the bots live and what each gets.
#[derive(Debug, Clone)]
pub struct Layout {
    /// The engine's root home (the private `<app data>/engine`, or the user's own with `--engine existing`).
    pub root: PathBuf,
    /// The plugins every bot gets: boopis, then those the runtime carries (`runtime.json`'s `plugins`).
    pub plugins: Vec<String>,
    /// How they get there on this OS.
    pub strategy: Strategy,
    /// This system, as the engine names it, for the skills (`skills::this_system`).
    pub system: String,
    /// Whether `root` is boopis's own private home (the bundled engine). Only then do bots get the lazy-install switch in
    /// their `config.yaml`; the user's own engine's files are never edited for it.
    pub private: bool,
}

impl Layout {
    /// The layout of `root` on this machine, giving bots boopis and `carried`.
    #[must_use]
    pub fn new(root: PathBuf, carried: &[String]) -> Self {
        let mut plugins = vec![BOOPIS.to_owned()];
        plugins.extend(carried.iter().filter(|p| p.as_str() != BOOPIS).cloned());
        Self {
            root,
            plugins,
            strategy: Strategy::here(),
            system: skills::this_system().to_owned(),
            private: false,
        }
    }

    /// Mark `root` as boopis's own private home (the bundled engine).
    #[must_use]
    pub fn private_home(mut self, private: bool) -> Self {
        self.private = private;
        self
    }

    /// The `hx` the root's plugin uses, which every bot's plugin uses too.
    #[must_use]
    pub fn hx(&self) -> PathBuf {
        crate::setup::install::hx_target(&self.root)
    }

    /// Whether setup has placed the boopis plugin in the root (before that there is nothing to give a bot).
    #[must_use]
    pub fn ready(&self) -> bool {
        links::is_plugin(&self.root.join("plugins").join(BOOPIS))
    }

    /// The home of the bot called `name`: an existing folder under `profiles/` that is no link and resolves inside it.
    ///
    /// # Errors
    /// `InvalidInput` for a name that is not a profile name, the default profile or an archived bot; `hx.bots.not_found`
    /// when there is no such bot.
    pub fn home(&self, name: &str) -> Result<PathBuf> {
        check_name(name)?;
        if name.starts_with(ARCHIVE_PREFIX) {
            return Err(Error::InvalidInput(format!(
                "{name} is archived; restore it first"
            )));
        }
        let parent = self.root.join("profiles");
        let path = parent.join(name);
        let meta = std::fs::symlink_metadata(&path).map_err(|_| {
            Error::Bots(
                "hx.bots.not_found",
                format!("there is no bot called {name}"),
            )
        })?;
        let inside = std::fs::canonicalize(&path)
            .ok()
            .zip(std::fs::canonicalize(&parent).ok())
            .is_some_and(|(p, root)| p.parent() == Some(root.as_path()));
        if meta.file_type().is_symlink() || !meta.is_dir() || !inside {
            return Err(Error::Bots(
                "hx.bots.not_found",
                format!("there is no bot called {name}"),
            ));
        }
        Ok(path)
    }

    /// Every bot that is not archived, by name.
    #[must_use]
    pub fn bots(&self) -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(self.root.join("profiles")) else {
            return Vec::new();
        };
        let mut out: Vec<String> = entries
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| check_name(n).is_ok() && !n.starts_with(ARCHIVE_PREFIX))
            .filter(|n| {
                let p = self.root.join("profiles").join(n);
                IDENTITY.iter().any(|m| p.join(m).exists())
            })
            .collect();
        out.sort();
        out
    }
}

/// The engine's profile-name rule, and never the default profile (the user's own home is not a bot).
///
/// # Errors
/// `InvalidInput` saying what a bot's name may be.
pub fn check_name(name: &str) -> Result<()> {
    let ok = !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_');
    if !ok || name == "default" {
        return Err(Error::InvalidInput(format!(
            "{name:?} is not a bot's name: lower case letters, digits, '-' and '_', 64 at most, and not 'default'"
        )));
    }
    Ok(())
}

/// What the root has that every bot gets, read once per `repair` (or per `prepare` on its own).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct RootView {
    /// `secrets.boopis_host` of the root: which provider keys the host's keychain gives, and that the source is on.
    pub secrets: Option<Value>,
    /// The setup settings the root has, by key.
    pub setup_settings: BTreeMap<String, Value>,
    /// `hosted_rooms.profiles` of the root.
    pub rooms: BTreeMap<String, Value>,
    /// `providers` of the root (the user's named providers and endpoints).
    pub providers: BTreeMap<String, Value>,
}

impl RootView {
    /// Read it.
    ///
    /// # Errors
    /// The engine's, when its CLI cannot run.
    pub async fn read(engine: &dyn Engine, root: &Path) -> Result<Self> {
        // Each read is a start of the engine's command line: they are independent, so they run together, not one after another
        // (a new bot's preparation reads the root first, and it did so six starts in a row).
        let settings = futures_util::future::join_all(
            SETUP_SETTINGS
                .iter()
                .map(|key| async move { (*key, engine.config_get(root, key).await) }),
        );
        let (settings, secrets, rooms, providers) = tokio::join!(
            settings,
            engine.config_get(root, "secrets.boopis_host"),
            engine.config_get(root, ROOMS),
            engine.config_get(root, "providers"),
        );
        let mut setup_settings = BTreeMap::new();
        for (key, got) in settings {
            if let Some(v) = got? {
                setup_settings.insert(key.to_owned(), v);
            }
        }
        let map = |v: Option<Value>| -> BTreeMap<String, Value> {
            v.and_then(|v| v.as_object().cloned())
                .map(|m| m.into_iter().collect())
                .unwrap_or_default()
        };
        Ok(Self {
            secrets: secrets?.filter(Value::is_object),
            setup_settings,
            rooms: map(rooms?),
            providers: map(providers?),
        })
    }

    /// A short fingerprint of everything here a bot copies, so a bot that already has it is not read again at every start.
    #[must_use]
    pub fn fingerprint(&self) -> String {
        use sha2::{Digest, Sha256};
        let text =
            json!({"s": self.secrets, "c": self.setup_settings, "p": self.providers}).to_string();
        hex::encode(&Sha256::digest(text.as_bytes())[..8])
    }
}

/// What `prepare` was asked to do beyond the usual.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
#[allow(clippy::struct_excessive_bools)] // one flag per thing given once, each decided on its own
pub struct Ask {
    /// The bot's Governed switch, as its record says (opt-in: `false` when the record says nothing).
    pub governed: bool,
    /// A bot that has not had the default skill index yet (made just now, or made before the index): the engine's bundled
    /// skills outside it are switched off. Its skills for another OS are switched off whatever this says.
    pub fresh: bool,
    /// Its toolsets have not been set from the role's defaults yet (`toolsets`).
    pub toolsets_first: bool,
    /// Whether it is on a board (`toolsets::on_boards`); `None` when that could not be read, and its `kanban` is left as it is.
    pub on_board: Option<bool>,
    /// boopis gave it `kanban` for being on a board already.
    pub kanban_given: bool,
}

/// What `prepare` did to one bot.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[allow(clippy::struct_excessive_bools)] // one flag per step, each said on its own
pub struct Prepared {
    /// The bot.
    pub name: String,
    /// The plugins that reached its folder now (added or replaced).
    pub placed: Vec<String>,
    /// `plugins enable boopis` ran in its home.
    pub enabled: bool,
    /// The configuration keys written in its home.
    pub written: Vec<String>,
    /// Its skills that were switched off now (made for another OS, or outside the default index).
    pub skills_off: Vec<String>,
    /// It was asked to take the default skill index (`Ask::fresh`) and has it now.
    pub skills_given: bool,
    /// The paths its instructions (`SOUL.md`) name that are not there (`soul::check`); not a problem: the bot still works.
    pub soul_missing: Vec<String>,
    /// The root's `hosted_rooms.profiles.<bot>` was written.
    pub seated: bool,
    /// The hand-off skill was written into its `skills/` now (a new bot, or a newer version of the skill).
    pub handoffs: bool,
    /// Toolsets switched on now (ADR-0048).
    pub toolsets_on: Vec<String>,
    /// Toolsets switched off now.
    pub toolsets_off: Vec<String>,
    /// It had the role's default toolsets now (`Ask::toolsets_first`).
    pub toolsets_given: bool,
    /// It had `kanban` now, for being on a board.
    pub kanban_given: bool,
    /// Its plugins could not be reloaded in the running gateway: the gateway must restart for them.
    pub needs_restart: bool,
    /// What went wrong, in plain words (each step goes on without the one that failed).
    pub problems: Vec<String>,
}

impl Prepared {
    /// Whether anything changed.
    #[must_use]
    pub fn changed(&self) -> bool {
        !self.placed.is_empty()
            || self.enabled
            || !self.written.is_empty()
            || !self.skills_off.is_empty()
            || self.seated
            || self.handoffs
            || !self.toolsets_on.is_empty()
            || !self.toolsets_off.is_empty()
    }
}

fn as_text(v: &Value) -> String {
    v.as_str().map_or_else(|| v.to_string(), str::to_owned)
}

/// The bot's model, `(provider, model)`, from its `model` section (`{provider, default}`, or a bare string).
#[must_use]
pub fn model_of(section: Option<&Value>) -> (String, String) {
    match section {
        Some(Value::String(m)) => (String::new(), m.clone()),
        Some(v) => (
            v.get("provider")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned(),
            v.get("default")
                .or_else(|| v.get("model"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned(),
        ),
        None => (String::new(), String::new()),
    }
}

/// The plugin settings a bot should have: `(key, value)` for each that differs from `current` (its
/// `plugins.entries.boopis.settings`). The ladder is the bot's own model when that model is frontier (governed mode runs
/// only on one, ADR-0037); otherwise it is left as it is, because a governed bot on another model is refused at its first
/// prompt anyway.
#[must_use]
pub fn settings_writes(
    current: Option<&Value>,
    hx: Option<&Path>,
    governed: bool,
    model: &(String, String),
) -> Vec<(String, Value)> {
    let have = |k: &str| current.and_then(|c| c.get(k));
    let mut out = Vec::new();
    if let Some(hx) = hx {
        let want = Value::String(hx.display().to_string());
        if have("hx_path") != Some(&want) {
            out.push((format!("{SETTINGS}.hx_path"), want));
        }
    }
    let mode = Value::String(if governed { "governed" } else { "ungoverned" }.to_owned());
    if have("mode") != Some(&mode) {
        out.push((format!("{SETTINGS}.mode"), mode));
    }
    let (provider, id) = model;
    if !id.is_empty() && frontier::is_frontier(provider, id) {
        let full = if provider.is_empty() {
            id.clone()
        } else {
            format!("{provider}/{id}")
        };
        let ladder = json!({"tiers": [{"name": tier_name(id), "model": full}]});
        if have("ladder") != Some(&ladder) {
            out.push((format!("{SETTINGS}.ladder"), ladder));
        }
    }
    out
}

/// A ladder tier's name from a model id: its part after the last `/`, in the characters a tier name takes.
fn tier_name(id: &str) -> String {
    let tail = id.rsplit('/').next().unwrap_or(id);
    let name: String = tail
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    if name.is_empty() {
        "model".to_owned()
    } else {
        name
    }
}

/// The root's secret-source wiring a bot lacks: `(key, value)` per leaf of `root` (`enabled`, `env.<VAR>`) that `bot`
/// does not have the same. Leaves the bot's own extra variables alone.
#[must_use]
pub fn secrets_writes(root: Option<&Value>, bot: Option<&Value>) -> Vec<(String, Value)> {
    let Some(root) = root else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let base = "secrets.boopis_host";
    if let Some(on) = root.get("enabled")
        && bot.and_then(|b| b.get("enabled")) != Some(on)
    {
        out.push((format!("{base}.enabled"), on.clone()));
    }
    if let Some(env) = root.get("env").and_then(Value::as_object) {
        for (var, shown) in env {
            let Some(reference) = reference_of(var, shown) else {
                continue;
            };
            if bot.and_then(|b| b.get("env")).and_then(|e| e.get(var)) != Some(&reference) {
                out.push((format!("{base}.env.{var}"), reference));
            }
        }
    }
    out
}

/// The reference the root's `secrets.boopis_host.env.<var>` holds. The engine's `config get` shows a value under a variable that
/// names a key masked (`secr...key`), and writing that mask to a bot is refused ("a masked display value is not the credential"),
/// so no key reached a bot (QA batch B, on the real app). A value that is a reference is kept; a masked one is the reference the
/// host itself writes for that variable (`provider_set_key`: the key way whose `wire_var` it is); anything else is not copied.
fn reference_of(var: &str, shown: &Value) -> Option<Value> {
    if let Some(text) = shown.as_str()
        && crate::secrets::refs::SecretRef::parse(text).is_ok()
    {
        return Some(shown.clone());
    }
    crate::providers::catalogue()
        .ways()
        .filter(|(_, w)| w.key.as_ref().and_then(|k| k.wire_var.as_deref()) == Some(var))
        .find_map(|(_, w)| w.secret_ref())
        .map(Value::String)
}

/// The root's named provider a bot's model uses, when the bot lacks it: `(key, value)` per field. An entry that holds a key
/// inline (`api_key`) is not copied: keys reach a bot through the keychain and the secret source, never as text in its
/// configuration.
#[must_use]
pub fn provider_writes(
    root: &BTreeMap<String, Value>,
    provider: &str,
    bot: Option<&Value>,
) -> Vec<(String, Value)> {
    let Some(entry) = root.get(provider).and_then(Value::as_object) else {
        return Vec::new();
    };
    if entry.contains_key("api_key") || entry.contains_key("key") {
        return Vec::new();
    }
    entry
        .iter()
        .filter(|(k, v)| bot.and_then(|b| b.get(k.as_str())) != Some(*v))
        .map(|(k, v)| (format!("providers.{provider}.{k}"), v.clone()))
        .collect()
}

/// Whether the plugin is enabled in a home whose `plugins` section is `section`.
#[must_use]
pub fn is_enabled(section: Option<&Value>, name: &str) -> bool {
    let has = |list: &str| {
        section
            .and_then(|s| s.get(list))
            .and_then(Value::as_array)
            .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(name)))
    };
    has("enabled") && !has("disabled")
}

/// The resolved spelling of a bot's home, which is what the engine accepts as a room entry (`must be an absolute, resolved
/// home`: it refuses a value that differs from Python's `Path(value).resolve()`).
fn resolved(home: &Path) -> String {
    plain(
        &std::fs::canonicalize(home)
            .unwrap_or_else(|_| home.to_path_buf())
            .display()
            .to_string(),
    )
}

/// A path without Windows' verbatim prefix, the spelling Python's `resolve()` gives: Rust's `canonicalize` answers
/// `\\?\C:\...` (and `\\?\UNC\server\share`), which the engine would refuse as not resolved. Other paths are kept.
#[must_use]
pub fn plain(path: &str) -> String {
    if let Some(rest) = path.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = path.strip_prefix(r"\\?\") {
        rest.to_owned()
    } else {
        path.to_owned()
    }
}

/// Step 1 of `prepare`: every plugin boopis manages into the bot's folder. True when one was placed now.
fn place_plugins(layout: &Layout, home: &Path, done: &mut Prepared) -> bool {
    let mut placed = false;
    for plugin in &layout.plugins {
        let source = layout.root.join("plugins").join(plugin);
        match links::place(&source, home, plugin, layout.strategy) {
            Ok(p) if p.changed() => {
                placed = true;
                done.placed.push(plugin.clone());
            }
            Ok(_) => {}
            Err(e) => done
                .problems
                .push(done_problem(&format!("the {plugin} plugin"), &e)),
        }
    }
    placed
}

/// What the bot's home is read for once: its `plugins` section, its model and its secret-source section.
struct BotConfig {
    plugins: Option<Value>,
    model: (String, String),
    secrets: Option<Value>,
}

/// Step 2 of `prepare`: the keys the bot's home lacks, the root's first (secrets, the setup settings, its named provider), then the
/// plugin's settings. The second value says whether any of the root's changed (the gateway must then reload the bot).
async fn config_writes(
    engine: &dyn Engine,
    home: &Path,
    view: &RootView,
    have: &BotConfig,
    hx: Option<&Path>,
    governed: bool,
    done: &mut Prepared,
) -> (Vec<(String, Value)>, bool) {
    let mut writes = secrets_writes(view.secrets.as_ref(), have.secrets.as_ref());
    // the reads are independent starts of the engine's command line: they run together, the writes after them in order
    let provider = &have.model.0;
    let provider_key = (!provider.is_empty() && view.providers.contains_key(provider))
        .then(|| format!("providers.{provider}"));
    let setting_reads = futures_util::future::join_all(
        view.setup_settings
            .iter()
            .map(|(key, value)| async move { (key, value, engine.config_get(home, key).await) }),
    );
    let provider_read = async {
        match &provider_key {
            Some(key) => Some(engine.config_get(home, key).await.unwrap_or(None)),
            None => None,
        }
    };
    let (setting_reads, mine, approvers) = tokio::join!(
        setting_reads,
        provider_read,
        engine.config_get(home, APPROVERS)
    );
    for (key, value, got) in setting_reads {
        match got {
            Ok(got) if got.as_ref() == Some(value) => {}
            Ok(_) => writes.push((key.clone(), value.clone())),
            Err(e) => done.problems.push(done_problem(key, &e)),
        }
    }
    if let Some(mine) = mine {
        writes.extend(provider_writes(&view.providers, provider, mine.as_ref()));
    }
    let roots = !writes.is_empty();
    // H6 (ADR-0062): on a chat platform the engine bridges, only the requester and the platform's admins answer this bot's
    // approvals; the engine's default `["*"]` lets any admitted member answer for the owner.
    match approvers {
        Ok(Some(v)) if v == json!([]) => {}
        Ok(_) => writes.push((APPROVERS.to_owned(), json!([]))),
        Err(e) => done.problems.push(done_problem(APPROVERS, &e)),
    }
    let settings = have
        .plugins
        .as_ref()
        .and_then(|p| p.get("entries"))
        .and_then(|e| e.get(BOOPIS))
        .and_then(|b| b.get("settings"));
    writes.extend(settings_writes(settings, hx, governed, &have.model));
    (writes, roots)
}

/// The skills of the bot in `off` that its `skills.disabled` does not list yet, and the list with them.
async fn skills_write(
    engine: &dyn Engine,
    home: &Path,
    off: Vec<String>,
) -> Option<(Vec<String>, Value)> {
    if off.is_empty() {
        return None;
    }
    let mut list: Vec<String> = engine
        .config_get(home, "skills.disabled")
        .await
        .ok()
        .flatten()
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect();
    let new: Vec<String> = off.into_iter().filter(|s| !list.contains(s)).collect();
    if new.is_empty() {
        return None;
    }
    list.extend(new.iter().cloned());
    Some((new, json!(list)))
}

/// Give the bot `name` what it needs (the module's list). `view` is the root as `RootView::read` gave it; the root's room
/// entry is updated in it too, so a repair across many bots reads the root once.
///
/// # Errors
/// `InvalidInput` or `hx.bots.not_found` for a name that is not a live bot. Anything that fails after that is a `problems`
/// line, and the other steps still run.
pub async fn prepare(
    engine: &dyn Engine,
    layout: &Layout,
    view: &mut RootView,
    name: &str,
    ask: Ask,
) -> Result<Prepared> {
    let home = layout.home(name)?;
    let mut done = Prepared {
        name: name.to_owned(),
        ..Prepared::default()
    };
    // 1. the plugins
    let placed = place_plugins(layout, &home, &mut done);
    // 2. its configuration; the first command in a new home runs alone, as the engine tends that home in it
    let plugins = engine.config_get(&home, "plugins").await;
    let (model, secrets) = tokio::join!(
        engine.config_get(&home, "model"),
        engine.config_get(&home, "secrets.boopis_host"),
    );
    let have = match (plugins, model, secrets) {
        (Ok(plugins), Ok(model), Ok(secrets)) => BotConfig {
            plugins,
            model: model_of(model.as_ref()),
            secrets,
        },
        (Err(e), ..) | (_, Err(e), _) | (.., Err(e)) => {
            done.problems
                .push(done_problem("its configuration could not be read", &e));
            return Ok(done);
        }
    };
    let hx = layout.hx();
    let (mut writes, roots) = config_writes(
        engine,
        &home,
        view,
        &have,
        hx.is_file().then_some(hx.as_path()),
        ask.governed,
        &mut done,
    )
    .await;
    // the private home's bots do not install plugins by themselves either; the user's own engine's files are left alone
    if layout.private {
        match engine.config_get(&home, LAZY_INSTALLS).await {
            Ok(Some(Value::Bool(false))) => {}
            Ok(_) => writes.push((LAZY_INSTALLS.to_owned(), json!(false))),
            Err(e) => done.problems.push(done_problem(LAZY_INSTALLS, &e)),
        }
    }
    let mut off = skills::for_other_systems(&home, &layout.system);
    if ask.fresh {
        off.extend(skills::outside_default(&home));
        off.sort();
        off.dedup();
    }
    if let Some((new, list)) = skills_write(engine, &home, off).await {
        writes.push(("skills.disabled".to_owned(), list));
        done.skills_off = new;
    }
    done.skills_given = ask.fresh;
    let said = engine.config_set_all(&home, &writes).await;
    for ((key, _), said) in writes.into_iter().zip(said) {
        match said {
            Ok(()) => done.written.push(key),
            Err(e) => {
                if key == "skills.disabled" {
                    done.skills_off.clear();
                    done.skills_given = false;
                }
                done.problems.push(done_problem(&key, &e));
            }
        }
    }
    // 3. the plugin itself, enabled after its settings so the gateway loads it with them
    if is_enabled(have.plugins.as_ref(), BOOPIS) {
        if placed || roots {
            done.needs_restart = engine.reload_plugins(&layout.root, &home).await.is_err();
        }
    } else {
        match enable::boopis(engine, layout, &home).await {
            Ok(()) => done.enabled = true,
            Err(e) => done.problems.push(done_problem("enabling boopis", &e)),
        }
    }
    // 4. its seat in the root's groups
    let want = Value::String(resolved(&home));
    if view.rooms.get(name) != Some(&want) {
        match engine
            .config_set(&layout.root, &format!("{ROOMS}.{name}"), &as_text(&want))
            .await
        {
            Ok(()) => {
                view.rooms.insert(name.to_owned(), want);
                done.seated = true;
            }
            Err(e) => done.problems.push(done_problem("its place in groups", &e)),
        }
    }
    // 5. the hand-off skill
    match give_handoffs(engine, &layout.root, name).await {
        Ok(wrote) => done.handoffs = wrote,
        Err(e) => done
            .problems
            .push(done_problem("the skill for handing work over", &e)),
    }
    // 6. its toolsets
    give_toolsets(engine, &layout.root, &home, name, ask, &mut done).await;
    done.soul_missing = soul::check(&home);
    Ok(done)
}

/// Step 6 of `prepare`: switch the toolsets `Ask` calls for through the plugin's `bots.toolsets` (the one writer of a bot's
/// toolsets, on every platform the bot runs on). Nothing to switch: nothing is called.
async fn give_toolsets(
    engine: &dyn Engine,
    root: &Path,
    home: &Path,
    name: &str,
    ask: Ask,
    done: &mut Prepared,
) {
    let defaults = toolsets::defaults();
    let kanban = ask.on_board == Some(true) && !ask.kanban_given;
    let (on, mut off) = toolsets::switch(defaults, ask.toolsets_first, kanban);
    if ask.on_board.is_none() {
        // whether it is on a board is not known: its kanban is left as it is
        off.retain(|t| !defaults.on_a_board.contains(t));
    }
    if on.is_empty() && off.is_empty() {
        done.toolsets_given = ask.toolsets_first;
        return;
    }
    let question = toolsets_given::Question::of(engine, root, home, &on, &off);
    let known = match &question {
        Some(q) => q.give_known_answer(engine).await,
        None => false,
    };
    let switched = if known {
        Ok(())
    } else {
        let params = json!({"name": name, "on": on, "off": off});
        let said = engine
            .call(root, "plugin.boopis.bots.toolsets", params)
            .await;
        if let (Ok(_), Some(q)) = (&said, &question) {
            q.keep_answer();
        }
        said.map(|_| ())
    };
    match switched {
        Ok(()) => {
            done.toolsets_given = ask.toolsets_first;
            done.kanban_given = kanban;
            done.toolsets_on = on;
            done.toolsets_off = off;
        }
        Err(e) => done.problems.push(done_problem("its toolsets", &e)),
    }
}

/// The bots on a board (`toolsets::on_boards`), read from the engine: its live boards, who their cards are assigned to, and
/// its groups.
///
/// # Errors
/// The engine's, when a board or the groups cannot be read.
pub async fn board_members(engine: &dyn Engine, root: &Path) -> Result<BTreeSet<String>> {
    let boards = engine.boards(root).await?;
    let mut assignees = Vec::new();
    for (slug, _) in &boards {
        assignees.extend(engine.board_assignees(root, slug).await?);
    }
    let groups = engine.call(root, "groups.list", json!({})).await?;
    Ok(toolsets::on_boards(&boards, &assignees, &groups))
}

/// What is wrong with the project folder of the bot `name`, as the plugin's `bots.read` says (`project_problem`).
#[must_use]
pub fn project_problem(records: &Value, name: &str) -> Option<String> {
    records
        .get("bots")
        .and_then(Value::as_array)?
        .iter()
        .find(|b| b.get("name").and_then(Value::as_str) == Some(name))?
        .get("project_problem")
        .and_then(Value::as_str)
        .map(|p| format!("its project folder: {p}"))
}

/// Give the bot `name` the hand-off skill (`boopis-handoffs`, `plugins/boopis/bots/guides.py`) through the root plugin's
/// `bots.guide`, which writes it into the bot's own `skills/` and leaves a file of that name it did not write alone. The engine
/// tells a room member nothing about the kanban board (it guides only a worker the dispatcher started), so without it a cut-off
/// turn files its cards again, ordered cards run in parallel and one bot works in a room and a worker at once. Idempotent:
/// `true` when the skill was written now. `prepare` calls it, so whatever prepares a bot (the app, `boopis bots create`, `boopis
/// team apply`, the start-up repair) gives it.
///
/// # Errors
/// The gateway's, when the call fails (an older plugin without the method among them): the skill is then not there.
pub async fn give_handoffs(engine: &dyn Engine, root: &Path, name: &str) -> Result<bool> {
    check_name(name)?;
    let answer = engine
        .call(root, "plugin.boopis.bots.guide", json!({"name": name}))
        .await?;
    Ok(answer.get("written").and_then(Value::as_bool) == Some(true))
}

/// Take the bot `name` out of the root's groups (archived or deleted): its `hosted_rooms.profiles` entry goes. Nothing to do
/// when it has none.
///
/// # Errors
/// The engine's, when its CLI cannot run.
pub async fn release(engine: &dyn Engine, root: &Path, name: &str) -> Result<bool> {
    check_name(name)?;
    let rooms = engine.config_get(root, ROOMS).await?;
    if rooms.as_ref().and_then(|r| r.get(name)).is_none() {
        return Ok(false);
    }
    engine
        .config_unset(root, &format!("{ROOMS}.{name}"))
        .await?;
    Ok(true)
}

/// The room entries that name a home under `<root>/profiles/` that is no live bot's (archived, deleted or renamed by hand):
/// their names. An entry for another place (another engine's home) is not boopis's and stays.
#[must_use]
pub fn stale_entries(layout: &Layout, rooms: &BTreeMap<String, Value>) -> Vec<String> {
    let live = layout.bots();
    let profiles = PathBuf::from(resolved(&layout.root.join("profiles")));
    let raw_profiles = layout.root.join("profiles");
    rooms
        .iter()
        .filter(|(name, value)| {
            let Some(path) = value.as_str().map(Path::new) else {
                return false;
            };
            let ours = path.starts_with(&profiles) || path.starts_with(&raw_profiles);
            ours && !live.contains(name)
        })
        .map(|(name, _)| name.clone())
        .collect()
}

/// What boopis keeps about its bots, once per install: `<root>/boopis/bots.json`. Decisions and fingerprints, never a secret.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Marker {
    /// The schema version.
    pub version: u32,
    /// Every bot made before governance was opt-in was made ungoverned (ADR-0042), once.
    pub governance_opt_in: bool,
    /// The one notice the repair left for the app to show, taken once (`take_notice`).
    pub notice: Option<String>,
    /// Per bot, the fingerprint of what it was last given (`fingerprint`): a bot whose fingerprint still matches and whose
    /// plugins are all in place is not read again.
    pub prepared: BTreeMap<String, String>,
    /// boopis made the main bot's profile (`main::ensure`): a profile called `boopis` without the main mark is then the one it
    /// made, to be marked, never one the owner made before.
    pub main_made: bool,
}

impl Marker {
    fn path(root: &Path) -> PathBuf {
        root.join("boopis").join("bots.json")
    }

    /// Read it; a missing or unreadable file is a fresh one.
    #[must_use]
    pub fn load(root: &Path) -> Self {
        std::fs::read_to_string(Self::path(root))
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    /// Read it, change it with `change` and write it back, as one step against every other `update` in this process; nothing
    /// is written when `change` left it as it was. Every write of the marker goes through here: the repair holds what it read
    /// for as long as the engine's CLI takes, and the app takes the notice meanwhile (`take_notice`), so a write of the whole
    /// copy read earlier put back a notice the app had already shown, at every start (0.1.9).
    ///
    /// # Errors
    /// `Io` when the write fails.
    pub fn update<T>(root: &Path, change: impl FnOnce(&mut Self) -> T) -> Result<T> {
        static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
        // A panic while another update held the lock leaves nothing half-written (the write is a rename), so the lock is taken
        // back rather than refused.
        let _one = ONE
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut marker = Self::load(root);
        let before = marker.clone();
        let out = change(&mut marker);
        if marker != before {
            marker.save(root)?;
        }
        Ok(out)
    }

    /// Write it atomically (a temporary file, then a rename).
    ///
    /// # Errors
    /// `Io` when the write fails.
    fn save(&self, root: &Path) -> Result<()> {
        let path = Self::path(root);
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(&Self {
            version: 1,
            ..self.clone()
        })
        .map_err(|e| Error::Io(e.to_string()))?;
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, &path)?;
        Ok(())
    }
}

/// The notice the last repair left, taken: the app shows it once.
///
/// # Errors
/// `Io` when the file cannot be written back.
pub fn take_notice(root: &Path) -> Result<Option<String>> {
    Marker::update(root, |marker| marker.notice.take())
}

/// What a bot's fingerprint is made of: the boopis version that prepared it, the root's view and its Governed switch.
fn fingerprint(view: &RootView, governed: bool) -> String {
    format!(
        "{}:{}:{}",
        env!("CARGO_PKG_VERSION"),
        view.fingerprint(),
        u8::from(governed)
    )
}

/// The bots' records as the plugin reads them (`plugin.boopis.bots.read`): name to whether its Governed switch is on.
#[must_use]
pub fn governed_of(records: &Value) -> BTreeMap<String, bool> {
    records
        .get("bots")
        .and_then(Value::as_array)
        .map(|bots| {
            bots.iter()
                .filter_map(|b| {
                    let name = b.get("name")?.as_str()?.to_owned();
                    let gov = b
                        .get("record")
                        .and_then(|r| r.get("settings"))
                        .and_then(|s| s.get("gov"))
                        .and_then(Value::as_str);
                    Some((name, gov == Some("governed")))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The names in a list of plain words: "kai", "kai and nina", "kai, nina and moss".
#[must_use]
pub fn and_list(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// The one notice of the governance change, naming the bots that were switched.
#[must_use]
pub fn governance_notice(switched: &[String]) -> String {
    let (who, verb) = if switched.len() == 1 {
        (switched[0].clone(), "stays")
    } else {
        (and_list(switched), "stay")
    };
    format!(
        "Governed mode now really applies to a bot when you turn it on. {who} {verb} ungoverned, as {} ran until now. \
         Turn Governed on in a bot's settings to govern it; it needs a frontier model such as opus.",
        if switched.len() == 1 { "it" } else { "they" }
    )
}

/// What a repair did.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Repaired {
    /// Each bot that was looked at, and what it got.
    pub bots: Vec<Prepared>,
    /// Room entries removed because their bot is gone or archived.
    pub released: Vec<String>,
    /// Bots made ungoverned by the one-time change.
    pub ungoverned: Vec<String>,
    /// Per bot whose instructions name paths that are not there, those paths (every bot is read, prepared or not).
    pub soul_missing: BTreeMap<String, Vec<String>>,
    /// The gateway was restarted to load what changed.
    pub restarted: bool,
    /// What could not be done, in plain words.
    pub problems: Vec<String>,
}

/// What the once-per-install governance change came to.
enum OptIn {
    /// A write did not go through: the next start tries the rest.
    Pending,
    /// Every write went through; the notice names the bots it switched, when it switched any.
    Done(Option<String>),
}

/// Once per install: every bot whose record says governed (the old default, which never applied) is made ungoverned through
/// the plugin's own `bots.write`, and the notice names them. Done when every write went through.
async fn opt_in_governance(
    engine: &dyn Engine,
    layout: &Layout,
    bots: &[String],
    governed: &mut BTreeMap<String, bool>,
    out: &mut Repaired,
) -> OptIn {
    for name in bots {
        if !governed.get(name).copied().unwrap_or(false) {
            continue;
        }
        let wrote = engine
            .call(
                &layout.root,
                "plugin.boopis.bots.write",
                json!({"name": name, "settings": {"gov": "ungoverned"}}),
            )
            .await;
        match wrote {
            Ok(_) => {
                governed.insert(name.clone(), false);
                out.ungoverned.push(name.clone());
            }
            Err(e) => out
                .problems
                .push(done_problem(&format!("{name}'s governance"), &e)),
        }
    }
    if !out.problems.is_empty() {
        return OptIn::Pending;
    }
    OptIn::Done((!out.ungoverned.is_empty()).then(|| governance_notice(&out.ungoverned)))
}

/// Whether a bot already has everything its fingerprint says it was given: its plugins in place and its seat in groups.
fn still_prepared(
    layout: &Layout,
    view: &RootView,
    marker: &Marker,
    name: &str,
    print: &str,
) -> bool {
    let home = layout.root.join("profiles").join(name);
    let placed = layout.plugins.iter().all(|p| {
        let source = layout.root.join("plugins").join(p);
        !links::is_plugin(&source) || links::current(&source, &home, p, layout.strategy)
    });
    placed
        && view.rooms.get(name) == Some(&Value::String(resolved(&home)))
        && marker.prepared.get(name).map(String::as_str) == Some(print)
}

impl Ask {
    /// Whether something given once is still due: the default skill index, the role's toolsets, or `kanban` on a board.
    #[must_use]
    pub fn due(&self) -> bool {
        self.fresh || self.toolsets_first || (self.on_board == Some(true) && !self.kanban_given)
    }
}

/// What boopis remembers giving each bot once: the default skill index and the role's toolsets.
struct Records {
    skills: skills::Given,
    tools: toolsets::Given,
}

impl Records {
    fn load(root: &Path) -> Self {
        Self {
            skills: skills::Given::load(root),
            tools: toolsets::Given::load(root),
        }
    }

    /// What `prepare` is asked for the bot `name` (`members`: the bots on a board, when they could be read).
    fn ask(&self, name: &str, governed: bool, members: Option<&BTreeSet<String>>) -> Ask {
        Ask {
            governed,
            fresh: !self.skills.has(name),
            toolsets_first: !self.tools.defaults.contains(name),
            on_board: members.map(|m| m.contains(name)),
            kanban_given: self.tools.kanban.contains(name),
        }
    }

    /// Remember what `done` gave.
    fn note(&mut self, done: &Prepared) {
        if done.skills_given {
            self.skills.bots.insert(done.name.clone());
        }
        if done.toolsets_given {
            self.tools.defaults.insert(done.name.clone());
        }
        if done.kanban_given {
            self.tools.kanban.insert(done.name.clone());
        }
    }

    /// Write both records; a write that fails is a problem.
    fn save(&self, root: &Path, problems: &mut Vec<String>) {
        if let Err(e) = self.skills.save(root) {
            problems.push(done_problem("the bots' default skills", &e));
        }
        if let Err(e) = self.tools.save(root) {
            problems.push(done_problem("the bots' toolsets", &e));
        }
    }
}

/// Give every bot what it needs (see the module's comment). Safe to run at every start: a bot that already has everything
/// costs a look at its folder.
///
/// # Errors
/// `Unavailable` when the plugin's records cannot be read (the repair then waits for the next start); everything after that is
/// a `problems` line.
pub async fn repair(engine: &dyn Engine, layout: &Layout) -> Result<Repaired> {
    let mut out = Repaired::default();
    if !layout.ready() {
        return Ok(out);
    }
    let mut marker = Marker::load(&layout.root);
    let records = engine
        .call(&layout.root, "plugin.boopis.bots.read", json!({}))
        .await?;
    let mut governed = governed_of(&records);
    let bots = layout.bots();
    if !marker.governance_opt_in
        && let OptIn::Done(notice) =
            opt_in_governance(engine, layout, &bots, &mut governed, &mut out).await
    {
        // Recorded the moment it is done, before the rest of the repair: the app can show the notice in this start, and a
        // step below that fails cannot lose it (the next start would find no bot to switch and make none).
        marker.governance_opt_in = true;
        Marker::update(&layout.root, |m| {
            m.governance_opt_in = true;
            if notice.is_some() {
                m.notice = notice;
            }
        })?;
    }
    let mut view = RootView::read(engine, &layout.root).await?;
    let mut given = Records::load(&layout.root);
    let members = if bots.iter().any(|n| given.tools.pending(n)) {
        match board_members(engine, &layout.root).await {
            Ok(m) => Some(m),
            Err(e) => {
                out.problems
                    .push(done_problem("which bots are on a board", &e));
                None
            }
        }
    } else {
        None
    };
    let mut needs_restart = false;
    for name in &bots {
        let gov = governed.get(name).copied().unwrap_or(false);
        let print = fingerprint(&view, gov);
        let gone = soul::check(&layout.root.join("profiles").join(name));
        if !gone.is_empty() {
            out.soul_missing.insert(name.clone(), gone);
        }
        let ask = given.ask(name, gov, members.as_ref());
        let project = project_problem(&records, name);
        if !ask.due() && project.is_none() && still_prepared(layout, &view, &marker, name, &print) {
            continue;
        }
        match prepare(engine, layout, &mut view, name, ask).await {
            Ok(mut done) => {
                done.problems.extend(project);
                needs_restart |= done.needs_restart;
                if done.problems.is_empty() {
                    marker.prepared.insert(name.clone(), print);
                }
                given.note(&done);
                out.bots.push(done);
            }
            Err(e) => out.problems.push(done_problem(name, &e)),
        }
    }
    given.skills.bots.retain(|n| bots.contains(n));
    given.tools.retain(&bots);
    given.save(&layout.root, &mut out.problems);
    for name in stale_entries(layout, &view.rooms) {
        match engine
            .config_unset(&layout.root, &format!("{ROOMS}.{name}"))
            .await
        {
            Ok(()) => out.released.push(name),
            Err(e) => out
                .problems
                .push(done_problem(&format!("the old group seat of {name}"), &e)),
        }
    }
    marker.prepared.retain(|n, _| bots.contains(n));
    if needs_restart {
        match engine.restart_when_idle(&layout.root).await {
            Ok(r) => out.restarted = r,
            Err(e) => out.problems.push(done_problem("restarting the engine", &e)),
        }
        if !out.restarted {
            // Work was running: the bots whose plugins could not be reloaded are looked at again next start.
            for b in out.bots.iter().filter(|b| b.needs_restart) {
                marker.prepared.remove(&b.name);
            }
        }
    }
    // Only what the repair keeps goes back: the fingerprints (what it gave once, the default skills and toolsets, is in its own
    // records, `Records::save`). The notice it read at the start is not written back, since the app may have taken it meanwhile.
    let prepared = marker.prepared;
    Marker::update(&layout.root, |m| m.prepared = prepared)?;
    Ok(out)
}
