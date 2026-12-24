use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

use crate::{Refusal, canonical, rfc3339, sha256_hex, write_private};

pub const TTL_MS: u64 = 24 * 3600 * 1000;
pub const CLEAR_AFTER_MS: u64 = 30 * 24 * 3600 * 1000;
pub const OPEN_PER_JOB: usize = 4;
pub const LIST_MAX: usize = 50;

const MAPS: &[&str] = &["bots", "rooms", "boards"];

fn invalid(what: &str) -> Refusal {
    Refusal::new("hx.invalid_params", what)
}

pub fn merge(export: &Value, fragment: &Value) -> Result<Value, Refusal> {
    let frag = fragment
        .as_object()
        .ok_or_else(|| invalid("The fragment is not a team file: it must be a map."))?;
    let mut out = export.as_object().cloned().unwrap_or_default();
    for (key, value) in frag {
        if MAPS.contains(&key.as_str()) {
            let items = value
                .as_object()
                .ok_or_else(|| invalid(&format!("{key} in the fragment must be a map by name.")))?;
            let section = out
                .entry(key.clone())
                .or_insert_with(|| Value::Object(Map::new()));
            if !section.is_object() {
                *section = Value::Object(Map::new());
            }
            if let Some(section) = section.as_object_mut() {
                for (name, fields) in items {
                    merge_entry(section.entry(name.clone()).or_insert(Value::Null), fields)
                        .map_err(|()| {
                            invalid(&format!("{key}.{name} in the fragment must be a map."))
                        })?;
                }
            }
        } else if key == "cron" {
            let jobs = value
                .as_array()
                .ok_or_else(|| invalid("cron in the fragment must be a list."))?;
            let list = out
                .entry("cron")
                .or_insert_with(|| Value::Array(Vec::new()));
            if !list.is_array() {
                *list = Value::Array(Vec::new());
            }
            if let Some(list) = list.as_array_mut() {
                for job in jobs {
                    let id = |j: &Value| (j.get("bot").cloned(), j.get("name").cloned());
                    if !job.is_object() || job.get("bot").is_none() || job.get("name").is_none() {
                        return Err(invalid(
                            "Each cron job in the fragment names its bot and its name.",
                        ));
                    }
                    match list.iter_mut().find(|j| id(j) == id(job)) {
                        Some(have) => merge_entry(have, job)
                            .map_err(|()| invalid("A cron job must be a map."))?,
                        None => list.push(job.clone()),
                    }
                }
            }
        } else {
            out.insert(key.clone(), value.clone());
        }
    }
    Ok(Value::Object(out))
}

fn merge_entry(have: &mut Value, want: &Value) -> Result<(), ()> {
    let want = want.as_object().ok_or(())?;
    if !have.is_object() {
        *have = Value::Object(Map::new());
    }
    if let Some(have) = have.as_object_mut() {
        for (k, v) in want {
            have.insert(k.clone(), v.clone());
        }
    }
    Ok(())
}

#[must_use]
pub fn export_hash(export: &Value) -> String {
    sha256_hex(canonical(export).as_bytes())
}

#[must_use]
pub fn plan_hash(ops: &[Value], base_export_hash: &str) -> String {
    sha256_hex(canonical(&json!({"actions": ops, "base_export_hash": base_export_hash})).as_bytes())
}

fn ops_of(actions: &[Value]) -> Vec<Value> {
    actions
        .iter()
        .map(|a| a.get("op").cloned().unwrap_or(Value::Null))
        .collect()
}

fn bot_of(action: &Value) -> Option<&str> {
    action["target"].as_str()?.strip_prefix("bot ")
}

fn look_of(action: &Value) -> Option<Value> {
    let op = &action["op"];
    let look = match op["op"].as_str()? {
        "create_bot" => &op["bot"]["look"],
        "update_bot" => &op["look"],
        _ => return None,
    };
    (look["shape"].is_string() && look["color"].is_string())
        .then(|| json!({"shape": look["shape"], "color": look["color"]}))
}

#[must_use]
pub fn shown_action(index: usize, action: &Value) -> Value {
    let mut out = json!({
        "id": format!("a{index}"), "mark": action["mark"], "target": action["target"], "what": action["what"],
        "kind": action["op"]["op"].as_str().unwrap_or("thing"),
    });
    if let Some(name) = bot_of(action) {
        out["name"] = name.into();
    }
    if let Some(look) = look_of(action) {
        out["look"] = look;
    }
    out
}

fn shown_actions(actions: &[Value]) -> Vec<Value> {
    actions
        .iter()
        .enumerate()
        .map(|(i, a)| shown_action(i, a))
        .collect()
}

#[must_use]
pub fn counts(actions: &[Value]) -> Value {
    let n = |kind: &str| {
        actions
            .iter()
            .filter(|a| {
                a["target"]
                    .as_str()
                    .is_some_and(|t| t.starts_with(&format!("{kind} ")))
            })
            .count()
    };
    json!({"bots": n("bot"), "rooms": n("room"), "boards": n("board"), "jobs": n("job")})
}

#[must_use]
pub fn title(actions: &[Value]) -> String {
    let mut parts = Vec::new();
    for (mark, verb) in [("+", "Add"), ("~", "Change"), ("-", "Remove")] {
        let mut kinds: Vec<(String, usize)> = Vec::new();
        for a in actions.iter().filter(|a| a["mark"].as_str() == Some(mark)) {
            let kind = a["target"]
                .as_str()
                .and_then(|t| t.split(' ').next())
                .unwrap_or("thing")
                .to_owned();
            match kinds.iter_mut().find(|(k, _)| *k == kind) {
                Some((_, n)) => *n += 1,
                None => kinds.push((kind, 1)),
            }
        }
        if kinds.is_empty() {
            continue;
        }
        let said: Vec<String> = kinds
            .into_iter()
            .map(|(k, n)| {
                if n == 1 {
                    format!("1 {k}")
                } else {
                    format!("{n} {k}s")
                }
            })
            .collect();
        parts.push(format!("{verb} {}", said.join(" and ")));
    }
    if parts.is_empty() {
        "Nothing to change".to_owned()
    } else {
        parts.join("; ")
    }
}

#[must_use]
pub fn undo_filter(actions: Vec<Value>, touched: &[String]) -> (Vec<Value>, Vec<String>) {
    let mut kept = Vec::new();
    let mut notes = Vec::new();
    for a in actions {
        let target = a["target"].as_str().unwrap_or_default().to_owned();
        if touched.contains(&target) {
            if a["mark"] == "-" && target.starts_with("room ") {
                notes.push(format!(
                    "Disbanding {target} is permanent: it cannot be undone."
                ));
            }
            kept.push(a);
        } else {
            notes.push(format!("{target} changed after this plan; left as it is."));
        }
    }
    (kept, notes)
}

#[derive(Debug, Clone, Default)]
pub struct Proposal {
    pub base_export_hash: String,
    pub actions: Vec<Value>,
    pub problems: Vec<String>,
    pub notes: Vec<String>,
    pub reason: String,
    pub fragment: String,
    pub merged: String,
    pub job_id: Option<String>,
    pub prune: bool,
    pub only: Option<Vec<String>>,
    pub undoes: Option<String>,
    pub retry_of: Option<String>,
    pub kept: Vec<Value>,
}

#[must_use]
pub fn is_hash(hash: &str) -> bool {
    hash.len() == 64
        && hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub(crate) fn no_plan() -> Refusal {
    Refusal::new(
        "hx.team.plan_not_found",
        "There is no such plan. Make a new one.",
    )
}

#[derive(Debug, Clone)]
pub struct PlanStore {
    house: PathBuf,
}

impl PlanStore {
    #[must_use]
    pub fn under(house: &Path) -> Self {
        Self {
            house: house.to_path_buf(),
        }
    }

    fn file(&self, hash: &str) -> PathBuf {
        self.house.join("plans").join(format!("{hash}.json"))
    }

    #[must_use]
    pub fn get(&self, hash: &str) -> Option<Value> {
        if !is_hash(hash) {
            return None;
        }
        std::fs::read(self.file(hash))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
    }

    pub(crate) fn save(&self, doc: &Value) -> Result<(), Refusal> {
        let hash = doc["plan_hash"].as_str().unwrap_or_default();
        if !is_hash(hash) {
            return Err(no_plan());
        }
        let bytes = serde_json::to_vec_pretty(doc).map_err(|_| no_plan())?;
        write_private(&self.file(hash), &bytes)
    }

    fn set_state(&self, doc: &mut Value, state: &str) -> Result<(), Refusal> {
        doc["state"] = state.into();
        self.save(doc)
    }

    pub fn propose(&self, p: &Proposal, now: u64) -> Result<Value, Refusal> {
        let hash = plan_hash(&ops_of(&p.actions), &p.base_export_hash);
        let mut answer = json!({
            "plan_hash": hash,
            "base_export_hash": p.base_export_hash,
            "plan": {"actions": shown_actions(&p.actions), "problems": p.problems, "notes": p.notes, "kept": p.kept},
            "state": "nothing_to_do",
            "expires_at": Value::Null,
        });
        if p.actions.is_empty() {
            return Ok(answer);
        }
        let doc = if let Some(mut d) = self.get(&hash) {
            if crate::plans_code::reopen(&mut d, p.retry_of.is_some(), &p.reason, now) {
                self.save(&d)?;
            }
            d
        } else {
            let mut doc = json!({
                "schema_version": 1,
                "plan_hash": hash,
                "base_export_hash": p.base_export_hash,
                "reason": p.reason,
                "title": title(&p.actions),
                "fragment": p.fragment,
                "merged": p.merged,
                "prune": p.prune,
                "plan": {"actions": p.actions, "problems": p.problems, "notes": p.notes, "kept": p.kept},
                "lints": [],
                "estimate": Value::Null,
                "state": "proposed",
                "created_ms": now,
                "created_at": rfc3339(now),
                "expires_ms": now + TTL_MS,
                "expires_at": rfc3339(now + TTL_MS),
            });
            if let Some(j) = &p.job_id {
                doc["job_id"] = j.as_str().into();
            }
            if let Some(o) = &p.only {
                doc["only"] = json!(o);
            }
            if let Some(u) = &p.undoes {
                doc["undoes"] = u.as_str().into();
            }
            if let Some(r) = p.retry_of.as_ref().filter(|r| **r != hash) {
                doc["retry_of"] = r.as_str().into();
            }
            self.save(&doc)?;
            doc
        };
        answer["state"] = doc["state"].clone();
        answer["expires_at"] = doc["expires_at"].clone();
        Ok(answer)
    }

    fn all(&self) -> Vec<Value> {
        let mut out: Vec<Value> = std::fs::read_dir(self.house.join("plans"))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                name.strip_suffix(".json")
                    .filter(|h| is_hash(h))
                    .and_then(|h| self.get(h))
            })
            .collect();
        out.sort_by_key(|d| std::cmp::Reverse(d["created_ms"].as_u64().unwrap_or(0)));
        out
    }

    #[must_use]
    pub fn open_for_job(&self, job_id: &str, now: u64) -> usize {
        self.all()
            .iter()
            .filter(|d| d["job_id"] == job_id && d["state"] == "proposed" && !expired(d, now))
            .count()
    }

    #[must_use]
    pub fn list(&self, all: bool, now: u64) -> Vec<Value> {
        self.all()
            .into_iter()
            .filter(|d| all || (d["state"] == "proposed" && !expired(d, now)))
            .take(LIST_MAX)
            .map(|d| {
                let actions = d["plan"]["actions"].as_array().cloned().unwrap_or_default();
                json!({
                    "plan_hash": d["plan_hash"], "title": d["title"], "reason": d["reason"],
                    "counts": counts(&actions), "state": shown_state(&d, now),
                    "created_at": d["created_at"], "expires_at": d["expires_at"],
                    "undoes": d.get("undoes").cloned().unwrap_or(Value::Null),
                })
            })
            .collect()
    }

    #[must_use]
    pub fn public(&self, hash: &str, now: u64) -> Option<Value> {
        let d = self.get(hash)?;
        let mut actions = shown_actions(
            d["plan"]["actions"]
                .as_array()
                .map_or(&[][..], Vec::as_slice),
        );
        for step in d["progress"].as_array().into_iter().flatten() {
            if let Some(a) = actions.iter_mut().find(|a| a["id"] == step["id"]) {
                a["state"] = step["state"].clone();
                crate::plans_code::show(a, step);
            }
        }
        Some(json!({
            "plan_hash": d["plan_hash"], "title": d["title"], "reason": d["reason"],
            "job_id": d.get("job_id").cloned().unwrap_or(Value::Null),
            "actions": actions, "problems": d["plan"]["problems"], "notes": d["plan"]["notes"],
            "counts": counts(d["plan"]["actions"].as_array().map_or(&[][..], Vec::as_slice)),
            "state": shown_state(&d, now), "created_at": d["created_at"], "expires_at": d["expires_at"],
            "report": d.get("report").cloned().unwrap_or(Value::Null),
            "answered_by": d.get("answered_by").cloned().unwrap_or(Value::Null),
            "undoes": d.get("undoes").cloned().unwrap_or(Value::Null),
            "retry_of": d.get("retry_of").cloned().unwrap_or(Value::Null),
            "successor": d.get("successor").cloned().unwrap_or(Value::Null),
            "kept": d["plan"].get("kept").cloned().unwrap_or_else(|| json!([])),
            "words": d.get("words").cloned().unwrap_or(Value::Null), "history": d.get("history").cloned().unwrap_or_else(|| json!([])),
            "permanent": d["plan"]["actions"].as_array().is_some_and(|a| a.iter().any(|x| x["mark"] == "-" && x["target"].as_str().is_some_and(|t| t.starts_with("room ")))),
        }))
    }

    pub fn begin_apply(
        &self,
        hash: &str,
        export_hash: &str,
        live_ops: &[Value],
        now: u64,
    ) -> Result<Value, Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        if doc["state"] != "proposed" {
            return Err(Refusal::new(
                "hx.team.plan_not_open",
                "That plan was answered already.",
            ));
        }
        if expired(&doc, now) {
            self.set_state(&mut doc, "expired")?;
            return Err(Refusal::new(
                "hx.team.plan_expired",
                "That plan is more than a day old. Ask for a new one.",
            ));
        }
        let stored = doc["plan"]["actions"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        let base = doc["base_export_hash"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        if doc["plan_hash"] != hash || plan_hash(&ops_of(&stored), &base) != hash {
            self.set_state(&mut doc, "failed")?;
            return Err(Refusal::new(
                "hx.team.plan_tampered",
                "That plan's file was changed after it was made. Ask for a new one.",
            ));
        }
        if doc["plan"]["problems"]
            .as_array()
            .is_some_and(|p| !p.is_empty())
        {
            return Err(Refusal::new(
                "hx.team.plan_problems",
                "That plan has problems, so it cannot be applied.",
            ));
        }
        if export_hash != base || plan_hash(live_ops, export_hash) != hash {
            self.set_state(&mut doc, "expired")?;
            return Err(Refusal::new(
                "hx.team.plan_stale",
                "The team changed since this plan was made. Ask for a new one.",
            ));
        }
        Ok(doc)
    }

    pub fn hold(&self, hash: &str, snapshot_yaml: &str, now: u64) -> Result<PathBuf, Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        let at = rfc3339(now).replace(':', "-");
        let path = self
            .house
            .join("snapshots")
            .join(format!("{at}-{hash}.yaml"));
        write_private(&path, snapshot_yaml.as_bytes())?;
        doc["snapshot"] = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .into();
        self.set_state(&mut doc, "held")?;
        Ok(path)
    }

    #[must_use]
    pub fn snapshot(&self, hash: &str) -> Option<String> {
        let doc = self.get(hash)?;
        let name = doc["snapshot"].as_str()?;
        if name.contains('/') || name.contains('\\') {
            return None;
        }
        std::fs::read_to_string(self.house.join("snapshots").join(name)).ok()
    }

    pub fn finish(
        &self,
        hash: &str,
        report: &Value,
        all_ok: bool,
        surface: &str,
        now: u64,
    ) -> Result<Value, Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        doc["report"] = report.clone();
        doc["answered_by"] = json!({"surface": surface, "at": rfc3339(now)});
        self.set_state(&mut doc, if all_ok { "applied" } else { "failed" })?;
        Ok(doc)
    }

    pub fn start_progress(&self, hash: &str) -> Result<(), Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        let steps: Vec<Value> = (0..doc["plan"]["actions"].as_array().map_or(0, Vec::len))
            .map(|i| json!({"id": format!("a{i}"), "state": "pending", "reason": Value::Null}))
            .collect();
        doc["progress"] = Value::Array(steps);
        self.save(&doc)
    }

    pub fn progress(
        &self,
        hash: &str,
        id: &str,
        state: &str,
        reason: Option<&str>,
    ) -> Result<(), Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        let reason = reason.map_or(Value::Null, |r| Value::String(r.to_owned()));
        if let Some(steps) = doc["progress"].as_array_mut() {
            if let Some(step) = steps.iter_mut().find(|s| s["id"] == id) {
                step["state"] = state.into();
                step["reason"] = reason;
            }
            self.save(&doc)?;
        }
        Ok(())
    }

    pub fn follow(&self, hash: &str, successor: &str) -> Result<(), Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        if hash == successor {
            return Ok(());
        }
        doc["successor"] = successor.into();
        self.save(&doc)
    }

    #[must_use = "how many plans were cut short"]
    pub fn recover_held(&self, now: u64) -> usize {
        let mut n = 0;
        for mut d in self.all() {
            if d["state"] != "held" {
                continue;
            }
            let done: Vec<Value> = d["progress"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|s| {
                    let mut s = s.clone();
                    if s["state"] == "pending" || s["state"] == "making" {
                        s["state"] = "failed".into();
                        s["reason"] = "boopis closed before it was made.".into();
                    }
                    s
                })
                .collect();
            d["progress"] = Value::Array(done);
            d["report"] = json!({"done": [], "warnings": [], "summary": "boopis closed before it finished.", "interrupted": true});
            d["answered_by"] = json!({"surface": "gui", "at": rfc3339(now)});
            if self.set_state(&mut d, "failed").is_ok() {
                n += 1;
            }
        }
        n
    }

    pub fn reject(
        &self,
        hash: &str,
        words: Option<&str>,
        surface: &str,
        now: u64,
    ) -> Result<Value, Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        if doc["state"] != "proposed" {
            return Err(Refusal::new(
                "hx.team.plan_not_open",
                "That plan was answered already.",
            ));
        }
        if let Some(w) = words.map(str::trim).filter(|w| !w.is_empty()) {
            doc["words"] = w.chars().take(2000).collect::<String>().into();
        }
        doc["answered_by"] = json!({"surface": surface, "at": rfc3339(now)});
        self.set_state(&mut doc, "rejected")?;
        Ok(doc)
    }

    #[must_use = "how many plans were deleted"]
    pub fn clear_old(&self, now: u64) -> usize {
        let mut n = 0;
        for d in self.all() {
            let old = now.saturating_sub(d["created_ms"].as_u64().unwrap_or(0)) > CLEAR_AFTER_MS;
            if old
                && d["state"] != "applied"
                && d["state"] != "failed"
                && let Some(h) = d["plan_hash"].as_str().filter(|h| is_hash(h))
                && std::fs::remove_file(self.file(h)).is_ok()
            {
                n += 1;
            }
        }
        n
    }
}

fn expired(doc: &Value, now: u64) -> bool {
    doc["expires_ms"].as_u64().is_none_or(|e| now >= e)
}

fn shown_state(doc: &Value, now: u64) -> Value {
    if doc["state"] == "proposed" && expired(doc, now) {
        "expired".into()
    } else if doc["state"] == "held" {
        "applying".into()
    } else {
        doc["state"].clone()
    }
}
