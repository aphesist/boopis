#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Item {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) categories: Vec<String>,
    pub(crate) stars: u64,
}

pub(crate) fn collection() -> Vec<Item> {
    collection_where(|v| v.missing().is_none())
}

fn collection_where(works: impl Fn(&crate::connectors::catalog::Variant) -> bool) -> Vec<Item> {
    crate::connectors::catalog::load()
        .map(|c| {
            c.connectors
                .iter()
                .filter(|e| e.variants.iter().any(&works))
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

#[cfg(test)]
mod tests {
    use super::super::connector;
    use super::*;
    use serde_json::{Value, json};

    fn plan(fragment: &str) -> Value {
        json!({"fragment": fragment})
    }

    #[test]
    fn the_collection_is_the_store_s_own() {
        let all = collection_where(|_| true);
        assert!(
            all.iter()
                .any(|i| i.id == "github" && i.categories.contains(&"code".to_owned()))
        );
        let p = plan("version: 1\nbots:\n  kai:\n    role: Writes and reviews code\n");
        let picked = connector(&p, &all).unwrap();
        assert!(
            all.iter().any(|i| i.id == picked["id"]),
            "never one outside the collection"
        );
        assert!(picked["why"].as_str().unwrap().split_whitespace().count() <= 10);
    }

    #[test]
    fn a_connector_with_no_way_to_run_on_this_computer_is_not_offered() {
        let p = plan(
            "version: 1\nbots:\n  kai:\n    role: Writes code\n    connectors:\n      - name: github\n        command: docker\n",
        );
        let offered = |here: &'static [&'static str]| {
            let all =
                collection_where(move |v| v.command.as_deref().is_none_or(|c| here.contains(&c)));
            connector(&p, &all).unwrap()["id"].clone()
        };
        assert_eq!(offered(&["docker"]), "github");
        assert_eq!(offered(&[]), "context7", "its hosted way needs no program");
    }
}
