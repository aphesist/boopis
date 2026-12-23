//! The host's side of the first run's bot part (ADR-0066; boards O-H01, O-B01 to O-B10): what the boopis bot's chat reads and
//! answers through `DataProvider.onboarding`, which the app offers only where the host says `onboarding-v1`.
//!
//! - **The ledger** (`<app data>/house/onboarding.json`, written atomically, a governance file no bot may write): each answer
//!   as it was given (the goals, the place, the name), where the bot part stands (`todo`, `later`, `done`; none for an install
//!   that never started it) and the plan the bot proposed.
//! - **Names** ([`names`]): the operating system's own account name and login, read on this computer and sent nowhere.
//! - **Places** ([`offered`]): the places of `crate::places` (ADR-0067) that can take a bot now: this computer, a container
//!   where `docker` or `podman` answers, a server that passed its test. The answer becomes where new bots work, so the bots
//!   the plan makes work there; a container's image download is the setup watch.
//! - **Propose** ([`propose`]): a real turn of the main bot, asked for a starter team; the plan arrives through team ops (its
//!   `house_propose_team` tool, the host-ops channel's `team.plan`), so it is a plan like any other, applied only by the
//!   owner's hold. The turn names the job `onboarding`, and the plan of that job is the answer. While it waits, the host says
//!   what the main bot is doing (`propose-progress-event`: `asked`, `thinking`, `tool`, `ready`, `failed`) from the local
//!   API's presence of the bot, and a turn that ends without a plan is asked once more before it is called a failure.
//! - **The connector** ([`connector`]): one connector of the store's own collection that the plan's bots would use, picked by
//!   a fixed rule from what the plan says and what the collection says, or none.
//!
//! What the answers change beyond the ledger: the place is where new bots work (`places::Record::default`). What bots call
//! the person has no documented engine setting (the engine's user profile is its memory's `USER.md`, written only by its
//! `memory` tool inside a turn), so the name is kept in the ledger only.

pub mod gateway;
pub mod names;
#[cfg(test)]
mod repropose_tests;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
use std::time::Duration;

use async_trait::async_trait;
use boopis_hostops::Refusal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// What the host says it has when the app may offer the bot part.
pub const CAPABILITY: &str = "onboarding-v1";
/// The job the main bot's onboarding plan belongs to (its tool's `job_id`).
pub const JOB: &str = "onboarding";
/// How long `propose` waits for the main bot's plan, the second ask included: a turn with a tool call is seconds on a good
/// model and a minute on a slow one, so anything longer is a turn that is not going to come back.
pub const PROPOSE_WAIT: Duration = Duration::from_secs(100);
/// How long a turn that has ended is given for its plan to arrive before it is called an answer with no team.
const AFTER_END: Duration = Duration::from_secs(3);
/// A second ask is made only while at least this much of the wait is left.
const SECOND_ASK_NEEDS: Duration = Duration::from_secs(30);
/// The id of the one place that exists today.
pub const HERE: &str = "here";
const FILE: &str = "onboarding.json";
const PARTS: &[&str] = &["todo", "later", "done"];
const MAX_GOALS: usize = 6;
const MAX_WORDS: usize = 64;

/// The answers kept, each as it was given.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Answers {
    /// The goals picked (O-B03).
    pub goals: Option<Vec<String>>,
    /// Where bots work (O-B04), a place's id.
    pub place: Option<String>,
    /// What to call the person (O-B05); empty for no name.
    pub name: Option<String>,
}

/// The ledger as it is kept.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    /// The schema version (1).
    pub version: u32,
    /// Where the bot part stands: `todo`, `later` or `done`; none when it never started on this computer.
    pub bots: Option<String>,
    /// The answers.
    pub answers: Answers,
    /// The plan the main bot proposed for the goals.
    pub plan: Option<String>,
    /// When it last changed (RFC 3339).
    pub updated_at: Option<String>,
}

impl State {
    /// What the window reads (`onboarding_state`) when nothing is being set up.
    #[must_use]
    pub fn view(&self) -> Value {
        self.view_with(&Value::Null)
    }

    /// What the window reads (`onboarding_state`): the ledger, the capability and what is being set up for the chosen place
    /// (`{label, done, total}`, the container's download; null when nothing is).
    #[must_use]
    pub fn view_with(&self, setup: &Value) -> Value {
        json!({
            "capability": CAPABILITY, "bots": self.bots, "answers": self.answers, "plan": self.plan,
            "setup": setup, "updated_at": self.updated_at,
        })
    }
}

fn invalid(message: &str) -> Refusal {
    Refusal::new("hx.invalid_params", message)
}

/// The ledger's file, under the host's `house/` folder.
#[derive(Debug, Clone)]
pub struct Ledger {
    path: PathBuf,
}

static WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

impl Ledger {
    /// The ledger under `house` (`<app data>/house`).
    #[must_use]
    pub fn under(house: &Path) -> Self {
        Self {
            path: house.join(FILE),
        }
    }

    /// What is kept; a missing or unreadable file is an empty ledger (nothing was answered).
    #[must_use]
    pub fn read(&self) -> State {
        std::fs::read_to_string(&self.path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    /// Read, change and write it back, as one step against every other change in this process.
    fn change(&self, now_ms: u64, f: impl FnOnce(&mut State)) -> Result<State, Refusal> {
        let _one = WRITE
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut state = self.read();
        f(&mut state);
        state.version = 1;
        state.updated_at = Some(boopis_hostops::rfc3339(now_ms));
        let text = serde_json::to_vec_pretty(&state).map_err(|_| {
            Refusal::new(
                "hx.host.store_failed",
                "Your answer was not saved. Try again.",
            )
        })?;
        boopis_hostops::write_private(&self.path, &text)?;
        Ok(state)
    }

    /// Keep one answer as it was given: `goals` (a list), `place` (a place's id), `name` (`""` for none), or `bots`, where the
    /// bot part stands (`todo`, `later`, `done`).
    ///
    /// # Errors
    /// `hx.invalid_params` for another step or a value that does not fit it; `hx.host.store_failed` when it cannot be written.
    pub fn answer(&self, step: &str, value: &Value, now_ms: u64) -> Result<State, Refusal> {
        self.answer_with(step, value, now_ms, &[HERE.to_owned()])
    }

    /// [`Self::answer`], with `places` the ids a `place` may be (the places offered now).
    ///
    /// # Errors
    /// As [`Self::answer`].
    pub fn answer_with(
        &self,
        step: &str,
        value: &Value,
        now_ms: u64,
        places: &[String],
    ) -> Result<State, Refusal> {
        match step {
            "goals" => {
                let goals = goals_of(value)?;
                self.change(now_ms, |s| s.answers.goals = Some(goals))
            }
            "place" => {
                let id = value.as_str().unwrap_or_default();
                if !places.iter().any(|p| p == id) {
                    return Err(invalid("That place cannot take bots now."));
                }
                self.change(now_ms, |s| s.answers.place = Some(id.to_owned()))
            }
            "name" => {
                let name = value
                    .as_str()
                    .ok_or_else(|| invalid("A name is a short line of text."))?
                    .trim();
                if name.chars().count() > MAX_WORDS || name.chars().any(char::is_control) {
                    return Err(invalid("That name is too long."));
                }
                let name = name.to_owned();
                self.change(now_ms, |s| s.answers.name = Some(name))
            }
            "bots" => {
                let part = value.as_str().unwrap_or_default();
                if !PARTS.contains(&part) {
                    return Err(invalid("The bot part is todo, later or done."));
                }
                let part = part.to_owned();
                self.change(now_ms, |s| s.bots = Some(part))
            }
            _ => Err(invalid("There is no such step.")),
        }
    }

    /// Keep the plan the main bot proposed.
    ///
    /// # Errors
    /// `hx.host.store_failed` when it cannot be written.
    pub fn keep_plan(&self, hash: &str, now_ms: u64) -> Result<State, Refusal> {
        self.change(now_ms, |s| s.plan = Some(hash.to_owned()))
    }
}

fn goals_of(value: &Value) -> Result<Vec<String>, Refusal> {
    let list = value
        .as_array()
        .ok_or_else(|| invalid("Goals are a list."))?;
    if list.len() > MAX_GOALS {
        return Err(invalid("Pick up to three goals."));
    }
    let mut goals: Vec<String> = Vec::new();
    for g in list {
        let g = g.as_str().map(str::trim).unwrap_or_default();
        if g.is_empty() || g.chars().count() > MAX_WORDS || g.chars().any(char::is_control) {
            return Err(invalid("Each goal is a short line."));
        }
        if !goals.iter().any(|x| x == g) {
            goals.push(g.to_owned());
        }
    }
    Ok(goals)
}

/// The places the onboarding offers, from `crate::places`'s list: This computer, and those that can take a bot now, as
/// `{id, label, hint, recommended?, state, waiting}` (`waiting`: the bots that wait for it to take bots).
#[must_use]
pub fn offered(list: &[Value]) -> Vec<Value> {
    list.iter()
        .filter(|p| crate::places::offerable(p))
        .map(|p| {
            let mut o =
                json!({"id": p["id"], "label": p["label"], "hint": p["hint"], "state": p["state"], "waiting": p["waiting"]});
            if p["recommended"] == true {
                o["recommended"] = json!(true);
            }
            o
        })
        .collect()
}

/// This computer alone, as the onboarding offers it (the place that is always there).
#[must_use]
pub fn places() -> Vec<Value> {
    vec![
        json!({"id": HERE, "label": "This computer", "hint": "Works right away, with nothing to download.", "recommended": true}),
    ]
}

/// What the main bot's turn is doing, as the host sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seen {
    /// Thinking, or writing words (`tool` is none), or using a tool (`tool` says which, in a few words).
    Working {
        /// The tool in use, in words, when one is.
        tool: Option<String>,
        /// What it touches, in a few safe words, when it says.
        detail: Option<String>,
    },
    /// The turn ended (it finished, failed or was stopped).
    Ended,
}

/// How the window's propose reaches the main bot: one new conversation with it and one message, as the owner's own.
#[async_trait]
pub trait Asker: gateway::Gateway + Send + Sync {
    /// Start a conversation with `bot` and send `text` with `submission_id`.
    async fn ask(&self, bot: &str, text: &str, submission_id: &str) -> Result<(), Refusal>;

    /// What `bot` does from now on, where the host can see it; `None` where it cannot (then only a plan or the clock ends
    /// the wait).
    fn watch(&self, _bot: &str) -> Option<tokio::sync::mpsc::UnboundedReceiver<Seen>> {
        None
    }
}

/// What the main bot is asked for the goals (the job it names is how its plan is told apart).
#[must_use]
pub fn ask_text(goals: &[String]) -> String {
    format!(
        "Propose a starter team for: {}. Use house_propose_team. Job: {JOB}.",
        goals.join(", ")
    )
}

/// A tool of the main bot's in the words a person reads: its own tool is named by what it does, any other as the host's
/// presence words it.
#[must_use]
pub fn tool_words(tool: &str) -> String {
    let t = tool.to_ascii_lowercase().replace(' ', "_");
    if t.contains("house_propose_team") {
        "Putting the team together".to_owned()
    } else {
        tool.to_owned()
    }
}

fn event(state: &str, attempt: u32) -> crate::house::ProposeProgressEvent {
    crate::house::ProposeProgressEvent {
        state: state.to_owned(),
        attempt,
        ..Default::default()
    }
}

/// How one wait for a plan ended.
enum Waited {
    Plan(String),
    /// The turn ended and no plan came.
    Ended,
    /// The clock ran out first.
    Late,
}

/// The next thing the watcher says; for ever when there is no watcher.
async fn next(seen: &mut Option<tokio::sync::mpsc::UnboundedReceiver<Seen>>) -> Option<Seen> {
    match seen {
        Some(rx) => rx.recv().await,
        None => std::future::pending().await,
    }
}

/// Wait for the plan of the job [`JOB`] until `deadline`, telling `progress` what the main bot does meanwhile.
async fn wait_for_plan(
    ledger: &Ledger,
    house: &crate::house::House,
    proposals: &mut tokio::sync::broadcast::Receiver<String>,
    seen: &mut Option<tokio::sync::mpsc::UnboundedReceiver<Seen>>,
    deadline: tokio::time::Instant,
    attempt: u32,
    progress: &(dyn Fn(&crate::house::ProposeProgressEvent) + Sync),
) -> Result<Waited, Refusal> {
    let mut active = false;
    let mut ended: Option<tokio::time::Instant> = None;
    loop {
        let until = ended.map_or(deadline, |e| e.min(deadline));
        tokio::select! {
            got = proposals.recv() => {
                let hash = match got {
                    Ok(hash) => hash,
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => return Ok(Waited::Late),
                };
                let Some(doc) = house.plans().get(&hash) else { continue };
                if doc["job_id"] == JOB && doc["state"] == "proposed" {
                    ledger.keep_plan(&hash, boopis_hostops::now_ms())?;
                    return Ok(Waited::Plan(hash));
                }
            }
            said = next(seen) => match said {
                Some(Seen::Working { tool, detail }) => {
                    active = true;
                    ended = None;
                    let mut e = event(if tool.is_some() { "tool" } else { "thinking" }, attempt);
                    e.tool = tool.as_deref().map(tool_words);
                    e.detail = detail;
                    progress(&e);
                }
                Some(Seen::Ended) => {
                    if active && ended.is_none() {
                        ended = Some(tokio::time::Instant::now() + AFTER_END);
                    }
                }
                None => *seen = None,
            },
            () = tokio::time::sleep_until(until) => {
                return Ok(if ended.is_some() { Waited::Ended } else { Waited::Late });
            }
        }
    }
}

/// Ask the main bot for a starter team for `goals` and wait for its plan: a real turn on its profile, whose plan arrives
/// through team ops (`team.plan`), with `job_id` [`JOB`]. Keeps the goals first and the plan's hash after. `main_ready` says
/// the main bot exists and is marked; `wait` is how long its turns may take in all.
///
/// `progress` hears each step as it happens: `asked`, then `thinking` and `tool` while the main bot works, then `ready` with
/// the plan's hash or `failed` with the reason. A turn that ends without a plan is asked once more (the main bot's tool was not
/// there yet, or the model did not call it) while at least half a minute of `wait` is left; a second end is a failure, and so
/// is the clock.
///
/// # Errors
/// `hx.invalid_params` for goals that do not fit; `hx.bots.not_found` when the main bot is not there yet;
/// `hx.host.unavailable` when no plan came in time or the main bot answered without one; the asker's refusal.
pub async fn propose(
    ledger: &Ledger,
    house: &crate::house::House,
    asker: &dyn Asker,
    main_ready: bool,
    goals: &[String],
    wait: Duration,
    progress: &(dyn Fn(&crate::house::ProposeProgressEvent) + Sync),
) -> Result<String, Refusal> {
    let mut attempt = 1;
    let result = ask_for_team(
        ledger,
        house,
        asker,
        main_ready,
        goals,
        wait,
        &mut attempt,
        progress,
    )
    .await;
    let done = match &result {
        Ok(hash) => {
            let mut e = event("ready", attempt);
            e.plan_hash = Some(hash.clone());
            e
        }
        Err(r) => {
            let mut e = event("failed", attempt);
            e.reason = Some(r.message.clone());
            e.code = Some(r.code.to_owned());
            e
        }
    };
    progress(&done);
    result
}

#[allow(clippy::too_many_arguments)] // `propose`'s own, with the attempt it counts
async fn ask_for_team(
    ledger: &Ledger,
    house: &crate::house::House,
    asker: &dyn Asker,
    main_ready: bool,
    goals: &[String],
    wait: Duration,
    attempt: &mut u32,
    progress: &(dyn Fn(&crate::house::ProposeProgressEvent) + Sync),
) -> Result<String, Refusal> {
    let goals = goals_of(&json!(goals))?;
    if goals.is_empty() {
        return Err(invalid("Pick a goal first."));
    }
    gateway::ready(asker, main_ready).await?;
    let now = boopis_hostops::now_ms();
    ledger.answer("goals", &json!(goals), now)?;
    // listening before the turn starts: the plan can come back before `ask` returns
    let mut proposals = house.proposals();
    let deadline = tokio::time::Instant::now() + wait;
    loop {
        let key = if *attempt == 1 {
            format!("house/{JOB}/{now}")
        } else {
            format!("house/{JOB}/{now}/{attempt}")
        };
        let mut seen = asker.watch(crate::bots::main::NAME);
        progress(&event("asked", *attempt));
        asker
            .ask(
                crate::bots::main::NAME,
                &ask_text(&goals),
                &boopis_hostops::protocol::submission_id(&key),
            )
            .await?;
        match wait_for_plan(
            ledger,
            house,
            &mut proposals,
            &mut seen,
            deadline,
            *attempt,
            progress,
        )
        .await?
        {
            Waited::Plan(hash) => return Ok(hash),
            Waited::Ended
                if *attempt == 1
                    && deadline.saturating_duration_since(tokio::time::Instant::now())
                        >= SECOND_ASK_NEEDS =>
            {
                *attempt = 2;
            }
            Waited::Ended => {
                return Err(Refusal::new(
                    "hx.host.unavailable",
                    "boopis answered without a team. Try again.",
                ));
            }
            Waited::Late => {
                return Err(Refusal::new(
                    "hx.host.unavailable",
                    "boopis took too long to put a team together. Try again.",
                ));
            }
        }
    }
}

/// The collection's connector the plan's bots would use, or none: `{id, name, why, bots}` (`bots`: the profiles `why` names).
///
/// The rule, fixed: a connector a bot of the plan names (`connectors:` in the fragment) that is in the collection comes
/// first, the bots in the plan's order; otherwise each connector of the collection scores the words of the plan's bots'
/// roles that are its name (2) or one of its categories (1), and the highest score wins, then the most stars, then the id.
/// A plan whose bots say nothing the collection knows gets none.
#[must_use]
pub fn connector(plan: &Value, catalog: &[Item]) -> Option<Value> {
    let fragment: serde_norway::Value =
        serde_norway::from_str(plan["fragment"].as_str().unwrap_or_default()).ok()?;
    let listed = fragment.get("bots")?.as_mapping()?;
    let text = |v: Option<&serde_norway::Value>| {
        v.and_then(serde_norway::Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    let mut roles: Vec<(String, String)> = Vec::new();
    for (name, bot) in listed {
        let name = name.as_str().unwrap_or_default().to_owned();
        if let Some(list) = bot
            .get("connectors")
            .and_then(serde_norway::Value::as_sequence)
        {
            for c in list {
                let wanted = text(c.get("name"));
                if let Some(item) = catalog.iter().find(|i| i.id == wanted) {
                    return Some(
                        json!({"id": item.id, "name": item.name, "why": format!("{name} uses it."), "bots": [name]}),
                    );
                }
            }
        }
        roles.push((name, text(bot.get("role")).to_lowercase()));
    }
    let words = |role: &str| -> Vec<String> {
        role.split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_owned)
            .collect()
    };
    let mut best: Option<(u32, u64, &str, Value)> = None;
    for Item {
        id,
        name: label,
        categories,
        stars,
    } in catalog
    {
        let mut score = 0u32;
        let mut first: Option<(String, String)> = None;
        for (bot, role) in &roles {
            let w = words(role);
            if w.iter().any(|x| *x == label.to_lowercase() || x == id) {
                score += 2;
                first.get_or_insert_with(|| (bot.clone(), String::new()));
            }
            for c in categories {
                if w.iter().any(|x| x == c) {
                    score += 1;
                    first.get_or_insert_with(|| (bot.clone(), c.clone()));
                }
            }
        }
        let Some((bot, why)) = first else { continue };
        let why = if why.is_empty() {
            format!("{bot} uses it.")
        } else {
            format!("For {bot}'s {why} work.")
        };
        let better = best.as_ref().is_none_or(|(s, st, i, _)| {
            (score, *stars, std::cmp::Reverse(id.as_str())) > (*s, *st, std::cmp::Reverse(*i))
        });
        if better {
            best = Some((
                score,
                *stars,
                id.as_str(),
                json!({"id": id, "name": label, "why": why, "bots": [bot]}),
            ));
        }
    }
    best.map(|(.., v)| v)
}

/// One connector of the collection, as [`connector`] reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    /// Its id in the collection.
    pub id: String,
    /// Its name.
    pub name: String,
    /// Its categories (`code`, `docs`, ...).
    pub categories: Vec<String>,
    /// Its stars when the collection was read; 0 when unknown.
    pub stars: u64,
}

/// The store's own collection (`apps/shared/data/connectors.json`), as [`connector`] reads it.
#[must_use]
pub fn collection() -> Vec<Item> {
    crate::connectors::catalog::load()
        .map(|c| {
            c.connectors
                .iter()
                .map(|e| Item {
                    id: e.id.clone(),
                    name: e.name.clone(),
                    categories: e.categories.clone(),
                    stars: e.popularity.as_ref().and_then(|p| p.stars).unwrap_or(0),
                })
                .collect()
        })
        .unwrap_or_default()
}
