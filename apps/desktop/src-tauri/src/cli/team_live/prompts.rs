//! The jobs' whole prompts, which the engine's list shortens.

use std::collections::BTreeMap;

use serde_json::Value;

/// The whole prompt of each job of a home, from its `cron/jobs.json` (read only; the engine owns the file). Empty when the
/// file is not there or is not a shape this reads.
pub(super) fn whole_prompts(home: &std::path::Path) -> BTreeMap<String, String> {
    let Ok(raw) = std::fs::read_to_string(home.join("cron").join("jobs.json")) else {
        return BTreeMap::new();
    };
    let Ok(v) = serde_json::from_str::<Value>(&raw) else {
        return BTreeMap::new();
    };
    let rows = v
        .get("jobs")
        .and_then(Value::as_array)
        .or_else(|| v.as_array());
    rows.map(|rows| {
        rows.iter()
            .filter_map(|j| {
                Some((
                    j.get("id")?.as_str()?.to_owned(),
                    j.get("prompt")?.as_str()?.to_owned(),
                ))
            })
            .collect()
    })
    .unwrap_or_default()
}
