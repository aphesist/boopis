//! What a command the app runs tells the app besides its answer: its progress lines become the window's events, and its log
//! (standard error) goes into the app's own log, scrubbed, with each error it kept for Diagnostics kept here too.

use serde_json::Value;
use tokio::io::AsyncBufReadExt;

use serde::Serialize;
use specta::Type;

use super::House;

/// One action of a plan being applied moved on: `pending`, `making`, then `made`, `failed` or `skipped`, the last two with their
/// `reason` and, for a catalogued error, its `code`. The plan's file keeps the same (`team_plan_get`: each action's fields).
#[derive(Debug, Clone, Serialize, Type, tauri_specta::Event)]
pub struct PlanProgressEvent {
    /// The plan.
    pub plan_hash: String,
    /// The action's id in the plan (`a0`, `a1`, ...), as `team_plan_get` names it.
    pub id: String,
    /// The action's place in the plan, from 0.
    pub action: u32,
    /// What it is about (`bot kai`).
    pub target: String,
    /// The bot it is about, when it is about one.
    pub name: Option<String>,
    /// `pending`, `making`, `made`, `failed` or `skipped`.
    pub state: String,
    /// Why it failed or was skipped, in plain words (for Diagnostics and the log).
    pub reason: Option<String>,
    /// The catalog code of why (`hx.bots.prepare_failed`, ...) when the cause is a catalogued host error.
    pub code: Option<String>,
}

/// The main bot is putting a team together (`onboarding_propose`): `asked`, `thinking`, `tool`, then `ready` (`plan_hash`,
/// a plan proposed again included) or `failed` (`reason` and its `code`); `attempt` is 2 once boopis asked a second time.
#[derive(Debug, Clone, Default, Serialize, Type, tauri_specta::Event)]
pub struct ProposeProgressEvent {
    /// `asked`, `thinking`, `tool`, `ready` or `failed`.
    pub state: String,
    /// The tool the main bot is using now, in a few words, while `state` is `tool`.
    pub tool: Option<String>,
    /// What the tool touches, in a few safe words, when it says.
    pub detail: Option<String>,
    /// The plan, when `state` is `ready`.
    pub plan_hash: Option<String>,
    /// Why, when `state` is `failed`, in plain words.
    pub reason: Option<String>,
    /// The catalog code of why, when `state` is `failed` (`hx.host.unavailable` when no plan came in time).
    pub code: Option<String>,
    /// Which ask this is: 1, or 2 after a retry.
    pub attempt: u32,
}

/// The line `crate::error::keep` logs; the command's copy of it is kept in the app's Diagnostics.
const KEPT: &str = "raw error text kept for Diagnostics";

/// A progress line of the command, as the window's event.
pub(super) fn window_hears(house: &House, v: &Value) {
    let said = |key: &str| {
        v.get(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    match v["type"].as_str() {
        Some("progress") => house.step(&PlanProgressEvent {
            plan_hash: said("plan_hash"),
            id: said("id"),
            action: v["action"]
                .as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .unwrap_or_default(),
            target: said("target"),
            name: v["name"].as_str().map(str::to_owned),
            state: said("state"),
            reason: v["reason"].as_str().map(str::to_owned),
            code: code_of(house, v),
        }),
        Some("successor") => house.followed(&said("plan_hash"), &said("retry_of")),
        _ => {}
    }
}

/// The code the plan's file keeps for a failed or skipped action (the command keeps it there before it tells the step).
fn code_of(house: &House, v: &Value) -> Option<String> {
    progress_code(house.dir(), v)
}

/// [`code_of`] over the house folder `dir`.
pub(crate) fn progress_code(dir: &std::path::Path, v: &Value) -> Option<String> {
    let (hash, id) = (v["plan_hash"].as_str()?, v["id"].as_str()?);
    let doc = boopis_hostops::plans::PlanStore::under(dir).get(hash)?;
    let step = doc["progress"].as_array()?.iter().find(|s| s["id"] == id)?;
    step["code"].as_str().map(str::to_owned)
}

/// Write each line of the command's standard error into the app's log until it closes.
pub(super) fn log_errors(stderr: Option<tokio::process::ChildStderr>) {
    let Some(stderr) = stderr else { return };
    tokio::spawn(async move {
        let mut lines = tokio::io::BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            hear(&line);
        }
    });
}

/// One line of the command's log, in the app's: an error it kept goes to Diagnostics (which logs it), any other line as it is.
fn hear(line: &str) {
    let clean = crate::error::scrub::scrub(&plain(line), &[]);
    if clean.trim().is_empty() {
        return;
    }
    if clean.contains(KEPT)
        && let (Some(code), Some(detail)) = (field(&clean, "code"), field(&clean, "detail"))
    {
        crate::error::keep(&code, &format!("in team apply: {detail}"));
        return;
    }
    tracing::info!(target: "boopis_host::team_apply", "{}", clean.trim());
}

/// The line without terminal colours.
fn plain(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            for d in chars.by_ref() {
                if d.is_ascii_alphabetic() {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// The value of `name="..."` (or `name=word`) in a log line, its quotes undone.
fn field(line: &str, name: &str) -> Option<String> {
    let at = line.find(&format!(" {name}="))? + name.len() + 2;
    let rest = &line[at..];
    if let Some(quoted) = rest.strip_prefix('"') {
        let mut out = String::new();
        let mut chars = quoted.chars();
        while let Some(c) = chars.next() {
            match c {
                '\\' => out.push(chars.next()?),
                '"' => return Some(out),
                _ => out.push(c),
            }
        }
        None
    } else {
        Some(rest.split_whitespace().next()?.to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_kept_error_line_gives_its_code_and_detail() {
        let line = "\u{1b}[2m2026-12-15T17:32:40Z\u{1b}[0m \u{1b}[33m WARN\u{1b}[0m boopis_host::error: raw error text kept for \
                    Diagnostics; the person read plain words code=\"hx.bots.engine_failed\" detail=\"could not enable boopis: \
                    exit 1: Plugin configuration changed since this selection was read; retry. \\\"x\\\"\"";
        let clean = plain(line);
        assert!(!clean.contains('\u{1b}'));
        assert_eq!(
            field(&clean, "code").as_deref(),
            Some("hx.bots.engine_failed")
        );
        assert_eq!(
            field(&clean, "detail").as_deref(),
            Some(
                "could not enable boopis: exit 1: Plugin configuration changed since this selection was read; retry. \"x\""
            )
        );
        assert_eq!(field(&clean, "missing"), None);
    }

    #[test]
    fn a_kept_error_of_the_command_reaches_the_apps_diagnostics_scrubbed() {
        let token = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
        hear(&format!(
            "WARN boopis_host::error: {KEPT}; the person read plain words code=\"hx.bots.engine_failed\" detail=\"refused {token}\""
        ));
        let kept = crate::error::recent();
        let mine = kept
            .iter()
            .rev()
            .find(|e| {
                e.code == "hx.bots.engine_failed" && e.detail.contains("in team apply: refused")
            })
            .expect("kept");
        assert!(!mine.detail.contains(token), "a secret reached Diagnostics");
    }
}
