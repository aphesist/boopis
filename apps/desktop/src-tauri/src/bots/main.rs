//! The boopis bot, the main bot (ADR-0066): the named profile `boopis` that makes the owner's other bots and runs them. The
//! first-run's bot part talks through it, and the onboarding's `propose` asks it for a starter team.
//!
//! [`ensure`] makes it the way the Bots form makes any bot, through the same calls (`profiles.create` with the plugin's role
//! and instructions, `bots.write` with its look and the settings every new bot gets), then marks it with the plugin's
//! `bots.main`. The start-up repair that follows prepares it like every other bot (`super::prepare`: its plugins, its
//! settings, its seat in groups, its skills, the role's toolsets): nothing here is a second way to make a bot. It runs before
//! that repair at every start, so a fresh install gets it once setup has put the plugin in place, and an install made before
//! it existed gets it at its next start, without a question. It is made on the main profile's model, the one the person
//! chose in setup (the engine's `profiles.create` copies it).
//!
//! It stays: the plugin's `bots.archive` and `bots.delete` refuse it, and the host's own steps that follow an archive or a
//! delete refuse it too ([`stays`]). A bot the owner called `boopis` before this existed is the owner's own: it is left as it
//! is, never marked, and the problem says so.

use std::path::Path;

use serde_json::{Value, json};

use super::{Engine, Layout, Marker};
use crate::error::{Error, Result};

/// The main bot's profile name (the plugin's `bots/main.py` `NAME`; the UI's `BOOPIS_ID`).
pub const NAME: &str = "boopis";

/// What [`ensure`] did.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Made {
    /// The profile was made now.
    pub created: bool,
    /// Its record was marked the main bot now.
    pub marked: bool,
    /// What went wrong, in plain words.
    pub problems: Vec<String>,
}

/// Whether the profile `home` is the main bot: it is called `boopis` and its own record (`boopis/bot.json`, the plugin's)
/// says `main`. A record that cannot be read says no.
#[must_use]
pub fn is_main(home: &Path) -> bool {
    home.file_name().and_then(|n| n.to_str()) == Some(NAME)
        && std::fs::read_to_string(home.join("boopis").join("bot.json"))
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .is_some_and(|r| r.get("main") == Some(&Value::Bool(true)))
}

/// Refuse a step that would take the bot `name` away when it is the main bot: it stays.
///
/// # Errors
/// `hx.bots.refused` for the main bot.
pub fn stays(layout: &Layout, name: &str) -> Result<()> {
    if name == NAME && is_main(&layout.root.join("profiles").join(name)) {
        return Err(Error::Bots(
            "hx.bots.refused",
            "The boopis bot stays. It runs your other bots.".into(),
        ));
    }
    Ok(())
}

fn exists(layout: &Layout) -> bool {
    layout.bots().iter().any(|b| b == NAME)
}

/// Make the main bot when it is not there, and mark it when it was made but not marked (a start that stopped half-way).
/// Idempotent: a start that finds it marked does nothing but look at its record.
///
/// # Errors
/// The plugin's or the engine's, when the bot could not be made or marked; the next start tries again.
pub async fn ensure(engine: &dyn Engine, layout: &Layout) -> Result<Made> {
    let mut done = Made::default();
    if !layout.ready() {
        return Ok(done);
    }
    let home = layout.root.join("profiles").join(NAME);
    if exists(layout) {
        if is_main(&home) {
            return Ok(done);
        }
        if !Marker::load(&layout.root).main_made {
            done.problems.push(format!(
                "a bot of yours is called {NAME}, so the main bot was not made"
            ));
            return Ok(done);
        }
    } else {
        let main = engine
            .call(&layout.root, "plugin.boopis.bots.main", json!({}))
            .await?;
        let text = |k: &str| main.get(k).and_then(Value::as_str).unwrap_or_default();
        if main.get("name").and_then(Value::as_str) != Some(NAME) {
            return Err(Error::Bots(
                "hx.bots.not_saved",
                "the plugin does not name the main bot".into(),
            ));
        }
        let mut params =
            json!({"name": NAME, "description": text("role").trim(), "no_alias": true});
        if !text("soul").trim().is_empty() {
            params["soul"] = json!(format!("{}\n", text("soul").trim()));
        }
        engine
            .call(&layout.root, "profiles.create", params)
            .await?;
        done.created = true;
        // remembered at once: from here on a profile called boopis without the mark is the one boopis made
        Marker::update(&layout.root, |m| m.main_made = true)?;
        // a bot is ungoverned until the owner turns Governed on (ADR-0042); no cap and no tiers (ADR-0050)
        let mut body = json!({"name": NAME, "settings": {"gov": "ungoverned", "workspace": "worktree"}});
        if let Some(look) = main.get("look").filter(|l| l.is_object()) {
            body["look"] = look.clone();
        }
        if let Err(e) = engine
            .call(&layout.root, "plugin.boopis.bots.write", body)
            .await
        {
            done.problems.push(format!("its look was not saved: {e}"));
        }
    }
    engine
        .call(
            &layout.root,
            "plugin.boopis.bots.main",
            json!({"mark": true}),
        )
        .await?;
    done.marked = true;
    Ok(done)
}
