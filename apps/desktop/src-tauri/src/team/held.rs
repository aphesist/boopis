//! Team plans the owner holds to apply (`docs/specs/team-ops.md` section 3, ADR-0061): a fragment merged over the team's
//! export and planned ([`propose`]), applied only by plan hash after the checks and a snapshot ([`apply_held`]), the way
//! back to the snapshot planned as a new plan ([`undo`]), and a refusal kept with the owner's words ([`reject`]).
//!
//! The files are `boopis_hostops::plans`'s (`<app data>/house/plans/`, `snapshots/`); this module reads the team through
//! [`Backend`] and plans with [`plan::plan`], the same functions `boopis team apply` uses. A plan is never applied partly
//! changed: the merged file is planned again against the team as it is now, and an apply goes ahead only when that gives
//! the very actions the stored hash names, over the very export it was made against.

use std::collections::BTreeMap;
use std::path::Path;

use boopis_hostops::Refusal;
use boopis_hostops::plans::{self, PlanStore, Proposal};
use serde_json::{Value, json};

use super::apply::{self, Backend, Sink};
use super::export;
use super::looks;
use super::plan::{self, Action, Current, Plan};
use super::spec::Team;

/// The fields of a team file that name another file: a fragment may not use them (a plan reads no file of the machine).
const FILE_FIELDS: &[&str] = &["soul", "purpose_file", "prompt_file"];

fn unreadable() -> Refusal {
    Refusal::new(
        "hx.team.unreadable",
        "boopis could not read the team just now. Try again in a moment.",
    )
}

/// The team as it is, written as a team file and as JSON.
fn exported(now: &Current) -> Result<(Team, Value), Refusal> {
    let team = export::export(now).team;
    let v = serde_json::to_value(&team).map_err(|_| unreadable())?;
    Ok((team, v))
}

/// A plan's actions as the plan file keeps them: `{mark, target, what, op}`.
#[must_use]
pub fn actions_json(p: &Plan) -> Vec<Value> {
    p.actions
        .iter()
        .map(|a| {
            json!({
                "mark": a.mark.to_string(),
                "target": a.target,
                "what": a.what,
                "op": serde_json::to_value(&a.op).unwrap_or(Value::Null),
            })
        })
        .collect()
}

fn names_a_file(v: &Value) -> bool {
    match v {
        Value::Object(m) => m
            .iter()
            .any(|(k, v)| FILE_FIELDS.contains(&k.as_str()) || names_a_file(v)),
        Value::Array(a) => a.iter().any(names_a_file),
        _ => false,
    }
}

/// Make a plan from `fragment` (YAML) over the team as it is (section 3.1), and store it as a proposal.
///
/// # Errors
/// `hx.team.unreadable` when the team cannot be read; `hx.invalid_params` with every problem when the merged file is not a
/// usable team; `hx.host.store_failed` when the plan cannot be written.
pub async fn propose(
    backend: &dyn Backend,
    house: &Path,
    fragment: &str,
    reason: &str,
    job_id: Option<&str>,
    now_ms: u64,
) -> Result<Value, Refusal> {
    let frag: Value = serde_norway::from_str(fragment).map_err(|_| {
        Refusal::new(
            "hx.invalid_params",
            "The fragment is not YAML. Write it as a part of a team file.",
        )
    })?;
    if names_a_file(&frag) {
        return Err(Refusal::new(
            "hx.invalid_params",
            "A plan's fragment writes text, not the name of a file (soul_text, purpose, prompt).",
        ));
    }
    let now = backend.read().await.map_err(|_| unreadable())?;
    let (_, export_v) = exported(&now)?;
    let base = plans::export_hash(&export_v);
    let merged_v = plans::merge(&export_v, &frag)?;
    let mut team: Team = serde_json::from_value(merged_v).map_err(|e| {
        Refusal::new(
            "hx.invalid_params",
            &format!("The fragment does not make a team file: {e}"),
        )
    })?;
    let problems = team.check();
    if !problems.is_empty() {
        return Err(Refusal::new(
            "hx.invalid_params",
            &format!("The team would not be usable:\n{}", problems.join("\n")),
        ));
    }
    // a bot that is not there and has no look gets one no other bot wears, once, here: the card draws it before the bot is
    // made and the bot is made with it
    let _ = looks::assign(&mut team, &now);
    let p = plan::plan(&team, &now, false);
    let kept = kept_by(&frag, &team, &now, &p);
    let merged = team.to_yaml().map_err(|_| unreadable())?;
    PlanStore::under(house).propose(
        &Proposal {
            base_export_hash: base,
            actions: actions_json(&p),
            problems: p.problems,
            notes: p.notes,
            reason: reason.trim().to_owned(),
            fragment: fragment.to_owned(),
            merged,
            job_id: job_id.map(str::to_owned),
            kept,
            ..Proposal::default()
        },
        now_ms,
    )
}

/// The bots the fragment names that are there already and that the plan leaves as they are, `{name, look}`: a bot that is
/// there is never planned as new. The plan makes a name that is not there; one that is there is changed by an action of the
/// plan (`~`), or kept, and says so here.
fn kept_by(frag: &Value, team: &Team, now: &Current, p: &Plan) -> Vec<Value> {
    let Some(named) = frag.get("bots").and_then(Value::as_object) else {
        return Vec::new();
    };
    named
        .keys()
        .filter(|name| team.bots.contains_key(*name))
        .filter_map(|name| {
            let here = now.bots.get(name)?;
            let target = format!("bot {name}");
            if p.actions.iter().any(|a| a.target == target) {
                return None;
            }
            let look = here.look.clone().unwrap_or_else(|| looks::look_for(name));
            Some(json!({"name": name, "look": {"shape": look.shape, "color": look.color}}))
        })
        .collect()
}

/// The plan a stored file makes against `now`: its merged file planned again, with the file's prune, kept to its targets
/// for an undo.
fn replan(doc: &Value, now: &Current) -> Result<(Team, Plan), Refusal> {
    let tampered = || {
        Refusal::new(
            "hx.team.plan_tampered",
            "That plan's file was changed after it was made.",
        )
    };
    let merged = doc["merged"].as_str().ok_or_else(tampered)?;
    let team: Team = serde_norway::from_str(merged).map_err(|_| tampered())?;
    if !team.check().is_empty() {
        return Err(tampered());
    }
    let mut p = plan::plan(&team, now, doc["prune"].as_bool().unwrap_or(false));
    if let Some(only) = doc["only"].as_array() {
        let only: Vec<&str> = only.iter().filter_map(Value::as_str).collect();
        p.actions.retain(|a| only.contains(&a.target.as_str()));
    }
    Ok((team, p))
}

/// Where an apply of a stored plan says how it goes, action by action (the app turns it into events; the command line prints
/// it as lines). The plan's file keeps the same progress whether anyone listens or not.
pub trait Progress: Send + Sync {
    /// The plan `hash` is a retry of `retry_of`: the one the window follows from the failed plan.
    fn successor(&self, hash: &str, retry_of: &str);
    /// One action of the plan `hash`: `pending`, `making`, `made`, `failed` or `skipped`, with the reason in plain words for
    /// the last two.
    fn step(
        &self,
        hash: &str,
        index: usize,
        action: &Action,
        state: &'static str,
        reason: Option<&str>,
    );
}

/// Nobody is told (a plain apply).
pub struct Silent;

impl Progress for Silent {
    fn successor(&self, _: &str, _: &str) {}
    fn step(&self, _: &str, _: usize, _: &Action, _: &'static str, _: Option<&str>) {}
}

/// An apply's sink that keeps each step in the plan's file, then tells `outer`.
struct Recorder<'a> {
    store: &'a PlanStore,
    hash: &'a str,
    outer: &'a dyn Progress,
}

impl Sink for Recorder<'_> {
    fn step(
        &self,
        index: usize,
        action: &Action,
        state: &'static str,
        reason: Option<&str>,
        code: Option<&str>,
    ) {
        let id = format!("a{index}");
        // the code first: whoever hears of the step reads it from the plan's file (the app, from a command's progress line)
        if let Err(e) = self
            .store
            .code(self.hash, &id, code)
            .and_then(|()| self.store.progress(self.hash, &id, state, reason))
        {
            tracing::warn!(error = %e, "a plan's progress could not be kept");
        }
        self.outer.step(self.hash, index, action, state, reason);
    }
}

/// Apply the stored plan `hash` (section 3.2): only the owner's hold calls this (`team_plan_apply`, or `boopis team apply
/// --hash` in the owner's terminal). The checks first, then the snapshot, then the actions; the report is kept in the plan.
///
/// # Errors
/// The checks' refusals (`hx.team.plan_*`), `hx.team.unreadable`, `hx.host.store_failed`. An action that fails is not an
/// error: it is in the report, and the plan is `failed`.
pub async fn apply_held(
    backend: &dyn Backend,
    house: &Path,
    hash: &str,
    surface: &str,
    now_ms: u64,
) -> Result<Value, Refusal> {
    apply_held_with(backend, house, hash, surface, now_ms, &Silent).await
}

/// [`apply_held`], telling `progress` how each action goes. The plan's file shows the same: each action's `state`
/// (`pending`, `making`, `made`, `failed`, `skipped`) and `reason`, and the report's `summary`.
///
/// # Errors
/// As [`apply_held`].
pub async fn apply_held_with(
    backend: &dyn Backend,
    house: &Path,
    hash: &str,
    surface: &str,
    now_ms: u64,
    progress: &dyn Progress,
) -> Result<Value, Refusal> {
    let store = PlanStore::under(house);
    let doc = store.get(hash).ok_or_else(|| {
        Refusal::new("hx.team.plan_not_found", "That plan is not there any more.")
    })?;
    let now = backend.read().await.map_err(|_| unreadable())?;
    let (current, export_v) = exported(&now)?;
    let (team, live) = replan(&doc, &now)?;
    let live_ops: Vec<Value> = actions_json(&live)
        .into_iter()
        .map(|a| a["op"].clone())
        .collect();
    store.begin_apply(hash, &plans::export_hash(&export_v), &live_ops, now_ms)?;
    let snapshot = current.to_yaml().map_err(|_| unreadable())?;
    store.hold(hash, &snapshot, now_ms)?;
    store.start_progress(hash)?;
    let wanted: BTreeMap<String, Vec<String>> = team
        .bots
        .iter()
        .filter(|(_, b)| !b.skills.is_empty())
        .map(|(n, b)| (n.clone(), b.skills.clone()))
        .collect();
    let recorder = Recorder {
        store: &store,
        hash,
        outer: progress,
    };
    let (report, all_ok) = match apply::apply_with(backend, &live, &wanted, &recorder).await {
        Ok(r) => {
            let ok = r.all_ok();
            (serde_json::to_value(&r).unwrap_or(Value::Null), ok)
        }
        Err(e) => (
            json!({
                "done": [], "warnings": [], "error": e.to_string(), "summary": "That plan could not be applied.",
                "made": 0, "failed": 0, "skipped": 0,
            }),
            false,
        ),
    };
    let done = store.finish(hash, &report, all_ok, surface, now_ms)?;
    answer_line(
        house,
        "apply",
        hash,
        done["state"].as_str().unwrap_or("failed"),
        surface,
        now_ms,
    );
    Ok(store.public(hash, now_ms).unwrap_or(done))
}

/// Try a failed plan again: what is still to do, planned over the team as it is now (the plan's own file planned again, so
/// the bots that were made are not made twice), as a new plan that names the one it follows, applied at once: the owner's
/// hold on "Try again" is the go-ahead. Only the actions that failed or were skipped are left to plan, plus whatever a
/// half-made bot still lacks. Answers the new plan with its report (`retry_of` names the failed one, whose `successor` names
/// it). When nothing is left to do the failed plan is answered as it is, with `nothing_left`.
///
/// # Errors
/// `hx.team.plan_not_found`; `hx.team.plan_not_open` for a plan that did not fail; `hx.team.unreadable`;
/// `hx.host.store_failed`; the checks' refusals as [`apply_held`].
pub async fn retry(
    backend: &dyn Backend,
    house: &Path,
    hash: &str,
    surface: &str,
    now_ms: u64,
    progress: &dyn Progress,
) -> Result<Value, Refusal> {
    let store = PlanStore::under(house);
    let doc = store.get(hash).ok_or_else(|| {
        Refusal::new("hx.team.plan_not_found", "That plan is not there any more.")
    })?;
    if doc["state"] != "failed" {
        return Err(Refusal::new(
            "hx.team.plan_not_open",
            "Only a plan that failed can be tried again.",
        ));
    }
    let now = backend.read().await.map_err(|_| unreadable())?;
    let (_, export_v) = exported(&now)?;
    let (_, live) = replan(&doc, &now)?;
    if live.actions.is_empty() && live.problems.is_empty() {
        let mut shown = store.public(hash, now_ms).unwrap_or(Value::Null);
        shown["nothing_left"] = true.into();
        return Ok(shown);
    }
    let made = store.propose(
        &Proposal {
            base_export_hash: plans::export_hash(&export_v),
            actions: actions_json(&live),
            problems: live.problems,
            notes: live.notes,
            reason: doc["reason"].as_str().unwrap_or_default().to_owned(),
            fragment: doc["fragment"].as_str().unwrap_or_default().to_owned(),
            merged: doc["merged"].as_str().unwrap_or_default().to_owned(),
            job_id: doc["job_id"].as_str().map(str::to_owned),
            prune: doc["prune"].as_bool().unwrap_or(false),
            only: doc["only"].as_array().map(|o| {
                o.iter()
                    .filter_map(|t| t.as_str().map(str::to_owned))
                    .collect()
            }),
            undoes: doc["undoes"].as_str().map(str::to_owned),
            retry_of: Some(hash.to_owned()),
            kept: Vec::new(),
        },
        now_ms,
    )?;
    let next = made["plan_hash"]
        .as_str()
        .ok_or_else(|| Refusal::new("hx.team.plan_not_found", "That plan is not there any more."))?
        .to_owned();
    store.follow(hash, &next)?;
    progress.successor(&next, hash);
    answer_line(house, "retry", hash, "proposed", surface, now_ms);
    apply_held_with(backend, house, &next, surface, now_ms, progress).await
}

/// Plan the way back from an applied plan (section 3.3): its snapshot planned over the team as it is, with prune, kept to
/// what the plan touched. The result is a new proposal, applied by the same hold.
///
/// # Errors
/// `hx.team.plan_not_found`; `hx.team.plan_not_open` when the plan was not applied; `hx.team.unreadable`;
/// `hx.host.store_failed`.
pub async fn undo(
    backend: &dyn Backend,
    house: &Path,
    hash: &str,
    surface: &str,
    now_ms: u64,
) -> Result<Value, Refusal> {
    let store = PlanStore::under(house);
    let doc = store.get(hash).ok_or_else(|| {
        Refusal::new("hx.team.plan_not_found", "That plan is not there any more.")
    })?;
    if doc["state"] != "applied" && doc["state"] != "failed" {
        return Err(Refusal::new(
            "hx.team.plan_not_open",
            "Only a plan that was applied can be undone.",
        ));
    }
    let snapshot = store.snapshot(hash).ok_or_else(unreadable)?;
    let back: Team = serde_norway::from_str(&snapshot).map_err(|_| unreadable())?;
    let touched: Vec<String> = doc["plan"]["actions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| a["target"].as_str().map(str::to_owned))
        .collect();
    let now = backend.read().await.map_err(|_| unreadable())?;
    let (_, export_v) = exported(&now)?;
    let p = plan::plan(&back, &now, true);
    let (kept, mut notes) = plans::undo_filter(actions_json(&p), &touched);
    notes.extend(p.notes);
    let title = doc["title"].as_str().unwrap_or("the plan");
    let made = store.propose(
        &Proposal {
            base_export_hash: plans::export_hash(&export_v),
            actions: kept,
            problems: p.problems,
            notes,
            reason: format!("Undo {title}"),
            fragment: String::new(),
            merged: snapshot,
            job_id: None,
            prune: true,
            only: Some(touched),
            undoes: Some(hash.to_owned()),
            ..Proposal::default()
        },
        now_ms,
    )?;
    answer_line(
        house,
        "undo",
        hash,
        made["state"].as_str().unwrap_or(""),
        surface,
        now_ms,
    );
    Ok(made)
}

/// The owner says no to a plan; `words` are kept for the bot to read with `jobs.get`.
///
/// # Errors
/// `hx.team.plan_not_found`, `hx.team.plan_not_open`, `hx.host.store_failed`.
pub fn reject(
    house: &Path,
    hash: &str,
    words: Option<&str>,
    surface: &str,
    now_ms: u64,
) -> Result<Value, Refusal> {
    let store = PlanStore::under(house);
    store.reject(hash, words, surface, now_ms)?;
    answer_line(house, "reject", hash, "rejected", surface, now_ms);
    store
        .public(hash, now_ms)
        .ok_or_else(|| Refusal::new("hx.team.plan_not_found", "That plan is not there any more."))
}

/// One line in `audit/client-answers.jsonl` for an apply, an undo or a reject (section 3.2 step 6). `house` is
/// `<app data>/house`; the trail is beside it.
fn answer_line(house: &Path, choice: &str, hash: &str, outcome: &str, surface: &str, now_ms: u64) {
    let Some(data) = house.parent() else { return };
    let line = json!({
        "at": boopis_hostops::rfc3339(now_ms),
        "route": "team_plan",
        "choice": choice,
        "plan_hash": hash,
        "outcome": outcome,
        "surface": surface,
    });
    if boopis_hostops::append_private(
        &data.join("audit").join("client-answers.jsonl"),
        &line.to_string(),
        boopis_hostops::audit::ROTATE_AT,
    )
    .is_err()
    {
        tracing::warn!("the answers trail could not record a team plan's answer");
    }
}
