use serde_json::Value;

pub(super) fn only_another_app(e: &Value) -> bool {
    let adds = |k: &str| {
        e.pointer(&format!("/capabilities/{k}"))
            .and_then(Value::as_array)
            .is_none_or(|a| !a.is_empty())
    };
    let something = e
        .get("capabilities")
        .and_then(Value::as_object)
        .is_some_and(|c| {
            c.values()
                .any(|v| v.as_array().is_some_and(|a| !a.is_empty()))
        });
    e["category"] == "desktop"
        && !["provides_tools", "provides_hooks", "provides_middleware"]
            .iter()
            .any(|k| adds(k))
        && !something
        && !e["description"]
            .as_str()
            .is_some_and(|d| d.contains("Agent Plugin"))
}

#[cfg(test)]
mod tests {
    use super::super::normalize::engine_catalogue;
    use serde_json::Value;

    const ENGINE: &str = include_str!("fixtures/engine-plugin-catalog.json");
    const NOW: &str = "2026-11-21T09:00:00Z";

    #[test]
    fn a_plugin_that_only_draws_in_another_app_is_not_listed() {
        let ids = |doc: &Value| -> Vec<String> {
            engine_catalogue(doc, NOW)
                .into_iter()
                .map(|e| e.item.id)
                .collect()
        };
        let mut doc: Value = serde_json::from_str(ENGINE).unwrap();
        let picker = "engine-plugins:accent-picker".to_owned();
        assert!(!ids(&doc).contains(&picker));
        let at = doc["entries"]
            .as_array()
            .unwrap()
            .iter()
            .position(|e| e["name"] == "accent-picker")
            .unwrap();
        let shown = |change: &dyn Fn(&mut Value)| {
            let mut d = doc.clone();
            change(&mut d["entries"][at]);
            ids(&d).contains(&picker)
        };
        assert!(shown(
            &|e| e["capabilities"]["provides_tools"] = serde_json::json!(["pick"])
        ));
        assert!(shown(
            &|e| e["capabilities"]["provides_commands"] = serde_json::json!(["/accent"])
        ));
        assert!(shown(&|e| e["category"] = "tools".into()));
        assert!(shown(&|e| {
            e.as_object_mut().unwrap().remove("capabilities");
        }));
        doc["removed"] = serde_json::json!([{ "name": "accent-picker", "reason": "x" }]);
        assert!(ids(&doc).contains(&picker));
    }
}
