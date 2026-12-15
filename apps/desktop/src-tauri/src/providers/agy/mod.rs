//! The user's own `agy`, Google's Antigravity program, as the `antigravity-agy` plugin sees it (ADR-0071). It only looks, as
//! `claude.rs` and `xai::cli` do: `agy --version` and `agy login --status`, never a credential and never `~/.gemini`.

//! The plugin would hand `agy` the engine's whole environment, every saved key included, so it runs `agy` only through
//! boopis's launcher ([`place_launcher`], `launch.sh`), set in every bundled engine ([`engine_vars`]), which hands agy no key.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use async_trait::async_trait;
use serde::Serialize;

use crate::claude::{Version, ask_cli, find_in, parse_version, run_cli_exit, show};
use crate::error::Result;
use crate::providers::{OfferedWhen, ProviderState, WayKind};

#[cfg(test)]
mod tests;

/// The catalogue entry the way belongs to (Google's).
pub const PROVIDER: &str = "google";
/// The way's id in the catalogue.
pub const WAY: &str = "google.cli";
/// The engine's provider id of the plugin: what a ladder tier's model is prefixed with (`antigravity-agy/<model>`), and the name
/// `hermes plugins list` shows for it. Its catalogue name is the same.
pub const PROVIDER_ID: &str = "antigravity-agy";
/// The plugin's setting that names the program it runs (its `process_command_env_vars`): boopis sets it to the launcher.
pub const COMMAND_VAR: &str = "ANTIGRAVITY_AGY_COMMAND";
/// How the official program is installed on Linux and macOS (Google's Antigravity CLI page, which puts it at `~/.local/bin/agy`).
pub const INSTALL_COMMAND: &str = "curl -fsSL https://antigravity.google/cli/install.sh | bash";
/// How it signs in (its own browser sign-in; `agy login --no-browser` for a machine without a browser).
pub const LOGIN_COMMAND: &str = "agy login";
/// The oldest `agy` the pinned plugin was tested with (its README: "tested with 1.2.10–1.2.11").
pub const MIN_VERSION: Version = (1, 2, 10);

/// The plugin's settings boopis chooses: one spare `agy` while a task calls tools, gone a minute after the last request (the
/// plugin's default is two, for five minutes), and nothing moved to the trash (its default trashes unused spares' records).
pub const PLUGIN_SETTINGS: &[(&str, &str)] = &[
    ("ANTIGRAVITY_AGY_PREWARM", "1"),
    ("ANTIGRAVITY_AGY_PREWARM_TTL", "60"),
    ("ANTIGRAVITY_AGY_CLEANUP", "off"),
];

/// What `agy models` printed on the owner's computer (agy 1.5.31, signed in, 15 December 2026), word for word.
#[cfg(test)]
pub(crate) const OWNER_S_MODELS: &str = include_str!("owner-models.txt");

/// The launcher's template; [`launcher_script`] fills in the allowlist.
const LAUNCHER_TEMPLATE: &str = include_str!("launch.sh");

/// Where the program stands, in the words a person needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    /// No `agy` was found.
    NotInstalled,
    /// Installed, and it says it is not signed in (or could not say).
    SignedOut,
    /// Older than the plugin was tested with, or its version could not be read.
    OldVersion,
    /// Installed, signed in and new enough.
    SignedIn,
}

/// What a look at the program found. Nothing here is a credential.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Probe {
    /// Where it stands.
    pub state: State,
    /// The version it reported (`1.2.11`), when it reported one.
    pub version: Option<String>,
    /// One or two plain sentences: what is so, and what to do about it.
    pub detail: String,
}

impl Probe {
    /// Whether the plugin can run on it.
    #[must_use]
    pub fn usable(&self) -> bool {
        self.state == State::SignedIn
    }
}

/// Looking at the user's `agy`, behind a trait so tests use a scripted one.
#[async_trait]
pub trait AgyCli: Send + Sync {
    /// Find `agy`, read its version and ask whether it is signed in. Never fails: what could not be read is said in the probe.
    async fn probe(&self) -> Probe;
    /// The model ids `agy models` lists for the account ([`parse_models`]), or `None` when it did not answer.
    async fn models(&self) -> Option<Vec<String>> {
        None
    }
}

/// The ids of `agy models`: each line is an id, then its display name after a run of spaces or a tab. A line that does not read
/// as one (a header, a notice, an id with no name) is skipped, never the whole list.
#[must_use]
pub fn parse_models(text: &str) -> Vec<String> {
    let id_like = |w: &str| {
        w.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
            && w.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "-._".contains(c))
    };
    text.lines()
        .filter_map(|l| {
            let mut words = l.split_whitespace();
            let id = words.next().filter(|w| id_like(w))?;
            words.next().map(|_| id.to_owned())
        })
        .collect()
}

/// Whether the way is offered on this computer: the catalogue's rule (Linux and macOS).
#[must_use]
pub fn offered() -> bool {
    OfferedWhen::LinuxMacos.offered(false)
}

/// The first word of `text` that reads as a version: `agy 1.2.11 (abc123)` and `1.2.11` both give 1.2.11.
fn version_in(text: &str) -> Option<Version> {
    text.split_whitespace().find_map(parse_version)
}

/// A probe from what the program said: its `--version` output, and the exit code of `agy login --status` as `signed_in`
/// (`None` when it did not answer). Pure, so every state is testable without the program.
#[must_use]
pub fn assess(installed: bool, version_text: Option<&str>, signed_in: Option<bool>) -> Probe {
    let parsed = version_text.and_then(version_in);
    let version = parsed.map(show);
    let no = |state, detail: String| Probe {
        state,
        version: version.clone(),
        detail,
    };
    if !installed {
        return no(
            State::NotInstalled,
            format!(
                "The agy program is not installed. Install it with `{INSTALL_COMMAND}`, then sign in with `{LOGIN_COMMAND}` and choose Check again."
            ),
        );
    }
    let with_version = version
        .as_deref()
        .map_or_else(|| "agy".to_owned(), |v| format!("agy {v}"));
    if parsed.is_none_or(|v| v < MIN_VERSION) {
        return no(
            State::OldVersion,
            format!(
                "{with_version} is older than the oldest one boopis was checked with ({}), or its version could not be read. Update it with `{INSTALL_COMMAND}`, then choose Check again.",
                show(MIN_VERSION)
            ),
        );
    }
    if signed_in != Some(true) {
        return no(
            State::SignedOut,
            format!(
                "{with_version} is installed but not signed in. Run `{LOGIN_COMMAND}` in a terminal, then choose Check again."
            ),
        );
    }
    Probe {
        state: State::SignedIn,
        version,
        detail: format!("{with_version} is signed in."),
    }
}

/// The state of the way. Never an error: the program being absent or signed out is the person's to fix, and says how.
#[must_use]
pub fn provider_state(probe: &Probe) -> ProviderState {
    if probe.usable() {
        let mut s = ProviderState::connected(PROVIDER, WAY, WayKind::Signin);
        s.detail = Some(probe.detail.clone());
        s
    } else {
        let mut s = ProviderState::signed_out(PROVIDER, WAY);
        s.detail = Some(probe.detail.clone());
        s
    }
}

/// The environment `agy` gets, from the launcher and from this look alike: the variables a program boopis starts may get
/// ([`crate::hermes::cli::passes_isolated`]). No key or token passes.
#[must_use]
pub fn child_env_from(vars: impl IntoIterator<Item = (String, String)>) -> HashMap<String, String> {
    vars.into_iter()
        .filter(|(k, _)| crate::hermes::cli::passes_isolated(k))
        .collect()
}

/// Find `agy` as the launcher does: the first absolute folder of `PATH` holding one, then `~/.local/bin/agy` (Google's installer).
/// A relative folder or `HOME` could run a program planted in the working directory, so they give none.
#[must_use]
#[allow(clippy::implicit_hasher)] // the host builds these maps itself
pub fn resolve(env: &HashMap<String, String>) -> Option<PathBuf> {
    let on_path: Vec<PathBuf> = env
        .get("PATH")
        .map(|p| {
            p.split(':')
                .map(PathBuf::from)
                .filter(|d| d.is_absolute())
                .collect()
        })
        .unwrap_or_default();
    find_in(&on_path, "agy").or_else(|| {
        let home = env
            .get("HOME")
            .map(PathBuf::from)
            .filter(|h| h.is_absolute())?;
        find_in(&[home.join(".local").join("bin")], "agy")
    })
}

/// The launcher with the allowlist of [`crate::hermes::cli::passes_isolated`] filled in, as shell patterns. Only plain
/// variable names are written into a pattern.
#[must_use]
pub fn launcher_script() -> String {
    let plain = |n: &&str| {
        !n.is_empty()
            && !n.starts_with(|c: char| c.is_ascii_digit())
            && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    };
    // the host's list, each name and prefix kept only as `passes_isolated` itself answers for it
    let isolated = |n: &&str| crate::hermes::cli::passes_isolated(&format!("{n}X"));
    let names: Vec<&str> = crate::hermes::cli::PASS
        .iter()
        .copied()
        .filter(plain)
        .collect();
    let prefixes: Vec<String> = crate::hermes::cli::PASS_PREFIX
        .iter()
        .filter(|p| plain(p) && isolated(p))
        .map(|p| format!("{p}*"))
        .collect();
    LAUNCHER_TEMPLATE
        .replace("@NAMES@", &names.join(" | "))
        .replace("@PREFIXES@", &prefixes.join(" | "))
}

/// Where the launcher is placed in a home: beside `hx`, in boopis's own folder.
#[must_use]
pub fn launcher_path(home: &Path) -> PathBuf {
    home.join("boopis").join("bin").join("agy-launch")
}

/// Write the launcher to its place, executable, unless the same text is there; true when it wrote. Nothing on Windows, where
/// the way is not offered. An `Io` error when it cannot be written.
pub(crate) fn place_launcher(home: &Path) -> Result<bool> {
    if !cfg!(unix) {
        return Ok(false);
    }
    let target = launcher_path(home);
    let want = launcher_script();
    if std::fs::read_to_string(&target).is_ok_and(|have| have == want)
        && crate::claude::runnable(&target)
    {
        return Ok(false);
    }
    let dir = target
        .parent()
        .ok_or_else(|| crate::error::Error::Io("no bin dir".into()))?;
    std::fs::create_dir_all(dir)?;
    let tmp = target.with_extension("new");
    std::fs::write(&tmp, want)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&tmp, &target)?;
    Ok(true)
}

/// [`place_launcher`] where nobody waits on it (the engine's supervisor, at start): a failure is logged, and the plugin then
/// finds no program.
pub fn place_or_warn(home: &Path) {
    if let Err(e) = place_launcher(home) {
        tracing::warn!(error = %e, "could not write the launcher for the user's own agy");
    }
}

/// The variables every bundled engine process gets for the plugin: the launcher in `home` as its program, and [`PLUGIN_SETTINGS`].
/// Set whether or not the launcher is there yet, so the plugin never runs `agy` by itself.
#[must_use]
pub fn engine_vars(home: &Path) -> Vec<(String, String)> {
    std::iter::once((
        COMMAND_VAR.to_owned(),
        launcher_path(home).display().to_string(),
    ))
    .chain(
        PLUGIN_SETTINGS
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned())),
    )
    .collect()
}

/// The real thing: the `agy` on this computer, looked at with the environment the launcher gives it.
pub struct SystemAgy {
    env: HashMap<String, String>,
    timeout: Duration,
}

impl Default for SystemAgy {
    fn default() -> Self {
        Self::new()
    }
}

impl SystemAgy {
    /// A look with the host's own environment, cleaned as the launcher cleans it, and a 20 second limit per command.
    #[must_use]
    pub fn new() -> Self {
        Self::with_env(child_env_from(
            crate::hermes::children::vars_os()
                .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?))),
        ))
    }

    /// A look with exactly `env` (tests).
    #[must_use]
    pub fn with_env(env: HashMap<String, String>) -> Self {
        Self {
            env,
            timeout: Duration::from_secs(20),
        }
    }
}

#[async_trait]
impl AgyCli for SystemAgy {
    async fn probe(&self) -> Probe {
        if !offered() {
            return assess(false, None, None);
        }
        let Some(exe) = resolve(&self.env) else {
            return assess(false, None, None);
        };
        let version = ask_cli(&self.env, self.timeout, &exe, &["--version"], true).await;
        // Google's own check: exit 0 when signed in, 1 when not; it reads the login where agy keeps it and prints nothing of it
        let signed_in = run_cli_exit(&self.env, self.timeout, &exe, &["login", "--status"], false)
            .await
            .ok()
            .map(|(ok, _)| ok);
        assess(true, version.as_deref(), signed_in)
    }

    async fn models(&self) -> Option<Vec<String>> {
        let exe = resolve(&self.env)?;
        let text = ask_cli(&self.env, self.timeout, &exe, &["models"], false).await?;
        Some(parse_models(&text)).filter(|m| !m.is_empty())
    }
}
