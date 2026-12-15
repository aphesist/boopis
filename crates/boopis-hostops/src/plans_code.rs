//! The catalog code of a failed or skipped action, kept beside its reason (`progress`): the window shows the code's own sentence.

use serde_json::{Value, json};

use crate::plans::{PlanStore, TTL_MS, no_plan};
use crate::{Refusal, rfc3339};

impl PlanStore {
    /// Keep `code` (a catalog code such as `hx.bots.prepare_failed`; `None` clears it) as the code of the action `id` of the plan
    /// `hash`, beside its reason. `hx.team.plan_not_found` or `hx.host.store_failed` when it cannot be kept.
    pub fn code(&self, hash: &str, id: &str, code: Option<&str>) -> Result<(), Refusal> {
        let mut doc = self.get(hash).ok_or_else(no_plan)?;
        if let Some(step) = doc["progress"]
            .as_array_mut()
            .and_then(|steps| steps.iter_mut().find(|s| s["id"] == id))
        {
            step["code"] = code.map_or(Value::Null, Into::into);
            self.save(&doc)?;
        }
        Ok(())
    }
}

/// An action's progress as the window is shown it, besides its state: why, and the catalog code of why.
pub(crate) fn show(action: &mut Value, step: &Value) {
    for key in ["reason", "code"] {
        if step[key].is_string() {
            action[key] = step[key].clone();
        }
    }
}

/// Open the stored plan `d` again when it is proposed once more: a failed one only for a retry (its report and progress go);
/// one said no to, expired, or not answered in time always, its earlier answer kept in `history`. Whether it changed.
pub(crate) fn reopen(d: &mut Value, retry: bool, reason: &str, now: u64) -> bool {
    let lapsed = d["state"] == "proposed" && d["expires_ms"].as_u64().is_none_or(|e| now >= e);
    let answered = d["state"] == "rejected" || d["state"] == "expired" || lapsed;
    if retry && d["state"] == "failed" {
        d["attempts"] = (d["attempts"].as_u64().unwrap_or(1) + 1).into();
        if let Some(m) = d.as_object_mut() {
            for gone in ["report", "progress", "successor"] {
                m.remove(gone);
            }
        }
    } else if answered {
        let was = json!({
            "state": if lapsed { "expired" } else { d["state"].as_str().unwrap_or_default() },
            "answered_by": d.get("answered_by").cloned().unwrap_or(Value::Null),
            "words": d.get("words").cloned().unwrap_or(Value::Null),
            "reopened_at": rfc3339(now),
        });
        match d["history"].as_array_mut() {
            Some(h) => h.push(was),
            None => d["history"] = json!([was]),
        }
        if let Some(m) = d.as_object_mut() {
            m.remove("answered_by");
            m.remove("words");
        }
        if !reason.trim().is_empty() {
            d["reason"] = reason.into();
        }
    } else {
        return false;
    }
    d["state"] = "proposed".into();
    d["created_ms"] = now.into();
    d["created_at"] = rfc3339(now).into();
    d["expires_ms"] = (now + TTL_MS).into();
    d["expires_at"] = rfc3339(now + TTL_MS).into();
    true
}
