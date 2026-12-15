//! Setup's choice for the user's own `agy` (ADR-0071), in the Grok program's shape (`xai_ways::program`): look, enable the
//! plugin, place the launcher, and write a ladder of the frontier Gemini models the program lists (Carbon only once it is on).

use serde_json::json;

use super::ops::HermesOps;
use super::providers::{
    GEMINI_RUNGS, Input, Outcome, heavy_rungs, ladder_from_catalogue, ladder_models, write_route,
};
use crate::commands::Json;
use crate::error::{Error, Result};
use crate::providers::agy::{self, State};
use crate::setup::Form;

/// The choice that runs on the user's own `agy` program.
pub(super) const AGY_CLI: &str = "antigravity-cli";
const AGY_CLI_LABEL: &str = "Your own Antigravity program (runs on the agy program installed and signed in on this computer)";

/// Add the choice to the model question where the way is offered (Linux and macOS).
pub(super) fn add_choice(ids: &mut Vec<String>, labels: &mut Vec<String>) {
    if agy::offered() {
        ids.push(AGY_CLI.to_owned());
        labels.push(AGY_CLI_LABEL.to_owned());
    }
}

fn program_form(probe: &agy::Probe) -> Form {
    let title = match probe.state {
        State::NotInstalled => "Install the agy program to use your Antigravity subscription",
        State::SignedOut => "Sign in to the agy program",
        State::OldVersion => "Update the agy program",
        State::SignedIn => "The agy program is ready",
    };
    let mut steps: Vec<(String, String)> = Vec::new();
    let tail = match probe.state {
        State::NotInstalled => {
            steps.push(("Install it".into(), format!("`{}`", agy::INSTALL_COMMAND)));
            "Run it in a terminal, then sign in with `agy login` and choose Check again."
        }
        State::OldVersion => {
            steps.push(("Update it".into(), format!("`{}`", agy::INSTALL_COMMAND)));
            "Run it in a terminal, then choose Check again."
        }
        State::SignedOut => {
            steps.push(("Sign in".into(), format!("`{}`", agy::LOGIN_COMMAND)));
            "Run it in a terminal, then choose Check again."
        }
        State::SignedIn => "",
    };
    let mut form = Form::new(
        "setup.agy",
        "setup",
        title,
        &format!(
            "{}\n\n{tail} agy is Google's own program: it does the signing in and keeps your login. boopis never sees, reads or stores it; it only asks the program whether it is signed in.",
            probe.detail
        ),
        json!({"type": "object", "properties": {}}),
    );
    form.contents = steps;
    form.submit = Json(json!({"label": "Check again"}));
    form.cancel = Json(json!({"label": "Choose another model"}));
    form
}

/// A rung's model (`provider/id`) at the effort the plugin itself picks for a bare family: medium, else high, else low, else
/// xhigh, among the variants the catalogue lists; an id with no effort suffix stays as it is.
fn at_effort(model: &str, catalogue: &[String]) -> String {
    const EFFORTS: [&str; 4] = ["-medium", "-high", "-low", "-xhigh"];
    let (provider, id) = crate::frontier::split(model);
    let Some(base) = EFFORTS.iter().find_map(|e| id.strip_suffix(e)) else {
        return model.to_owned();
    };
    EFFORTS
        .iter()
        .map(|e| format!("{base}{e}"))
        .find(|v| catalogue.contains(v))
        .map_or_else(|| model.to_owned(), |v| format!("{provider}/{v}"))
}

/// The user's own `agy` program, as the module says. `hx.setup.subscription_unavailable` when the engine does not carry the
/// plugin; otherwise whatever the engine or the file system refuses.
pub(super) async fn program(
    ops: &dyn HermesOps,
    input: &Input<'_>,
    restart: &mut bool,
) -> Result<Outcome> {
    let probe = input.agy.probe().await;
    if !probe.usable() {
        return Ok(Outcome::Form(program_form(&probe)));
    }
    match ops
        .plugins()
        .await?
        .iter()
        .find(|p| p.name == agy::PROVIDER_ID)
    {
        None => {
            return Err(Error::Setup(
                "hx.setup.subscription_unavailable",
                "This engine does not include the Antigravity program route.".into(),
            ));
        }
        Some(p) if !p.enabled => {
            ops.enable_plugin(agy::PROVIDER_ID).await?;
            *restart = true;
        }
        Some(_) => {}
    }
    let home = ops.home();
    tokio::task::spawn_blocking(move || agy::place_launcher(&home))
        .await
        .map_err(|e| crate::error::joined(&e))??;
    // the program's own list first (the plugin reads it by a tab only; agy pads its columns with spaces), else the engine's
    let catalogue = match input.agy.models().await {
        Some(listed) => listed,
        None => ops.provider_models(agy::PROVIDER_ID).await?,
    };
    let mut tiers = ladder_from_catalogue(agy::PROVIDER_ID, &catalogue, GEMINI_RUNGS);
    tiers.extend(heavy_rungs(agy::PROVIDER_ID, &catalogue, &input.optins));
    for (_, model) in &mut tiers {
        *model = at_effort(model, &catalogue);
    }
    if tiers.is_empty() {
        return Ok(Outcome::Done(format!(
            "Your agy program is ready, but it lists no Gemini Hydrogen or Neon 4 or later, so governed mode is unavailable on it. It runs only on {}. Sessions that are not governed can use it now",
            crate::frontier::allowed_sentence()
        )));
    }
    *restart |= write_route(ops, &tiers).await?;
    Ok(Outcome::Done(format!(
        "Your agy program: {}",
        ladder_models(&tiers)
    )))
}
