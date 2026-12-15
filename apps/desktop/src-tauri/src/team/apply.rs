//! `team apply`: run a plan through a [`Backend`], one operation at a time, in the plan's order. An operation that fails is
//! reported and everything that needed what it was making is skipped; the rest goes on, so a second run finishes the job.

use async_trait::async_trait;
use serde::Serialize;

use super::plan::{Action, Current, Op, Plan};
use crate::error::Result;

/// What `apply` reads and changes: the live engine in the app, a model in the tests.
#[async_trait]
pub trait Backend: Send + Sync {
    /// Everything the plan compares with.
    async fn read(&self) -> Result<Current>;
    /// Do one thing.
    async fn run(&self, op: &Op) -> Result<()>;
    /// Check a bot's skills once it exists (a new bot's, after it is made): the names that are not installed for it.
    async fn missing_skills(&self, bot: &str, wanted: &[String]) -> Result<Vec<String>>;
}

/// How one action went.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Default)]
pub struct Done {
    /// The action's place in the plan (`a0`, `a1`, ...), as the plan's public view names it.
    pub id: String,
    /// The bot it is about, when it is about one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// What kind of operation it is (`create_bot`, `add_connector`, ...), as the plan's public view says.
    pub kind: String,
    /// `made`, `failed` or `skipped`: the same as `result`, in the words the window uses.
    pub state: &'static str,
    /// The action.
    pub mark: char,
    /// What it was about.
    pub target: String,
    /// What it did.
    pub what: String,
    /// `ok`, `failed` or `skipped`.
    pub result: &'static str,
    /// Why it failed or was skipped.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// The catalog code of why, when it is a catalogued host error (`hx.bots.prepare_failed`, ...).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// How long it took, in milliseconds, as measured here (0 for an action that was skipped).
    pub took_ms: u64,
}

/// What `apply` did.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
pub struct Report {
    /// Each action's outcome.
    pub done: Vec<Done>,
    /// Things worth saying after (a new bot's skill that is not installed).
    pub warnings: Vec<String>,
    /// One plain line of what was done (`Made kai and pixel. sage could not be made.`).
    pub summary: String,
    /// How many actions were made.
    pub made: usize,
    /// How many failed.
    pub failed: usize,
    /// How many were left undone because what they needed failed.
    pub skipped: usize,
}

impl Report {
    /// Whether every action went well.
    #[must_use]
    pub fn all_ok(&self) -> bool {
        self.done.iter().all(|d| d.result == "ok")
    }
}

/// Where an apply says what it is doing, action by action: `state` is `pending` (all of them, before the first begins),
/// `making`, `made`, `failed` or `skipped`, and `reason` says why in plain words for the last two. `index` is the action's
/// place in the plan.
pub trait Sink: Send + Sync {
    /// One action's state; `code` is the catalog code of `reason` when it has one.
    fn step(
        &self,
        index: usize,
        action: &Action,
        state: &'static str,
        reason: Option<&str>,
        code: Option<&str>,
    );
}

/// A sink that says nothing (the command line's own apply prints its report at the end).
pub struct Quiet;

impl Sink for Quiet {
    fn step(&self, _: usize, _: &Action, _: &'static str, _: Option<&str>, _: Option<&str>) {}
}

/// Run `plan`. `wanted_skills` are a new bot's skills, checked after it is made.
///
/// # Errors
/// Never for an action that fails (that is in the report); only the plan's own problems are an error.
pub async fn apply(
    backend: &dyn Backend,
    plan: &Plan,
    wanted_skills: &std::collections::BTreeMap<String, Vec<String>>,
) -> Result<Report> {
    apply_with(backend, plan, wanted_skills, &Quiet).await
}

/// [`apply`], telling `sink` how each action goes as it goes.
///
/// # Errors
/// As [`apply`].
#[allow(clippy::too_many_lines)] // one pass over the plan, each action's outcome in one place
pub async fn apply_with(
    backend: &dyn Backend,
    plan: &Plan,
    wanted_skills: &std::collections::BTreeMap<String, Vec<String>>,
    sink: &dyn Sink,
) -> Result<Report> {
    if !plan.problems.is_empty() {
        return Err(crate::error::Error::InvalidInput(plan.problems.join("\n")));
    }
    let mut report = Report::default();
    let mut failed: Vec<String> = Vec::new();
    for (i, a) in plan.actions.iter().enumerate() {
        sink.step(i, a, "pending", None, None);
    }
    for (i, a) in plan.actions.iter().enumerate() {
        let blocked = a.needs.as_ref().filter(|n| failed.contains(n));
        if let Some(n) = blocked {
            let why = format!("{n} was not made.");
            sink.step(i, a, "skipped", Some(why.as_str()), None);
            report.done.push(done(i, a, "skipped", Some(why), None, 0));
            continue;
        }
        sink.step(i, a, "making", None, None);
        let began = std::time::Instant::now();
        let result = backend.run(&a.op).await;
        let took = || u64::try_from(began.elapsed().as_millis()).unwrap_or(u64::MAX);
        match result {
            Ok(()) => {
                if let Op::CreateBot { name, .. } = &a.op
                    && let Some(skills) = wanted_skills.get(name)
                    && !skills.is_empty()
                {
                    match backend.missing_skills(name, skills).await {
                        Ok(missing) if !missing.is_empty() => report.warnings.push(format!(
                            "bot {name}: the skill {} is not installed for it. Install it from the store, then apply again",
                            missing.join(", ")
                        )),
                        Ok(_) => {}
                        Err(e) => report.warnings.push(format!("bot {name}: its skills could not be checked: {e}")),
                    }
                }
                if let Op::CreateBot { name, .. } = &a.op
                    && let Some(skills) = wanted_skills.get(name)
                {
                    switch_on_wanted(backend, name, skills, &mut report).await;
                }
                // made is said when the bot has everything its plan gave it, not when its profile first exists
                sink.step(i, a, "made", None, None);
                report.done.push(done(i, a, "ok", None, None, took()));
            }
            Err(e) => {
                if let Op::CreateBot { name, .. } = &a.op {
                    failed.push(name.clone());
                }
                if let Op::CreateRoom { name, .. } = &a.op {
                    failed.push(name.clone());
                }
                // the one mapper's words: a sentence of the host's own is kept, the engine's own are the catalog's
                let code = crate::error::catalogued(e.code()).then(|| e.code().to_owned());
                let why = crate::error::shown(e);
                sink.step(i, a, "failed", Some(why.as_str()), code.as_deref());
                report
                    .done
                    .push(done(i, a, "failed", Some(why), code, took()));
            }
        }
    }
    report.made = report.done.iter().filter(|d| d.state == "made").count();
    report.failed = report.done.iter().filter(|d| d.state == "failed").count();
    report.skipped = report.done.iter().filter(|d| d.state == "skipped").count();
    report.summary = summary(&report.done);
    Ok(report)
}

/// `a`, `a and b`, `a, b and c`.
fn listed(names: &[&str]) -> String {
    match names {
        [] => String::new(),
        [one] => (*one).to_owned(),
        [init @ .., last] => format!("{} and {last}", init.join(", ")),
    }
}

/// One plain line of what an apply did: the bots it made, and the ones it could not.
fn summary(done: &[Done]) -> String {
    summary_of(done)
}

/// [`summary`], for the tests to reach.
pub(crate) fn summary_of(done: &[Done]) -> String {
    let bots = |state: &str| -> Vec<&str> {
        done.iter()
            .filter(|d| d.state == state && d.kind == "create_bot")
            .filter_map(|d| d.name.as_deref())
            .fold(Vec::new(), |mut all, n| {
                if !all.contains(&n) {
                    all.push(n);
                }
                all
            })
    };
    let made = bots("made");
    // a bot whose making failed; the skipped actions that needed it are not another bot
    let not_made = bots("failed");
    let mut parts = Vec::new();
    if !made.is_empty() {
        parts.push(format!("Made {}.", listed(&made)));
    }
    if !not_made.is_empty() {
        parts.push(format!("{} could not be made.", listed(&not_made)));
    } else if done.iter().any(|d| d.state == "failed") {
        parts.push("Some changes did not go through.".to_owned());
    }
    if parts.is_empty() {
        if done.iter().all(|d| d.state == "made") {
            "Done.".to_owned()
        } else {
            "Nothing was changed.".to_owned()
        }
    } else {
        parts.join(" ")
    }
}

/// A new bot starts with the bots' default skill index (ADR-0047), so the skills the file names are switched on once it exists;
/// one that is not installed is left to the check above.
async fn switch_on_wanted(
    backend: &dyn Backend,
    name: &str,
    wanted: &[String],
    report: &mut Report,
) {
    if wanted.is_empty() {
        return;
    }
    let op = Op::EnableSkills {
        bot: name.to_owned(),
        skills: wanted.to_vec(),
    };
    if let Err(e) = backend.run(&op).await {
        report.warnings.push(format!(
            "bot {name}: its skills ({}) could not be switched on: {}",
            wanted.join(", "),
            crate::error::unless_engine("hx.engine.refused", &e.to_string())
        ));
    }
}

fn done(
    index: usize,
    a: &Action,
    result: &'static str,
    error: Option<String>,
    code: Option<String>,
    took_ms: u64,
) -> Done {
    Done {
        id: format!("a{index}"),
        name: a.target.strip_prefix("bot ").map(str::to_owned),
        kind: serde_json::to_value(&a.op)
            .ok()
            .and_then(|v| v["op"].as_str().map(str::to_owned))
            .unwrap_or_else(|| "thing".to_owned()),
        state: match result {
            "ok" => "made",
            other => other,
        },
        mark: a.mark,
        target: a.target.clone(),
        what: a.what.clone(),
        result,
        error,
        code,
        took_ms,
    }
}
