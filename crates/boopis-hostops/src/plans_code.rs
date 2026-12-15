//! The catalog code of a failed or skipped action, kept beside its reason (`progress`): the window shows the code's own sentence.

use serde_json::Value;

use crate::Refusal;
use crate::plans::{PlanStore, no_plan};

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
