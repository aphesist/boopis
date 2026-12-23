use std::sync::LazyLock;

use serde::Deserialize;

use super::{NO_SELF_UPDATE, UPDATE_COMMAND, Version, parse_version, show};

const MODELS_JSON: &str = include_str!("../../../../shared/data/claude-models.json");

#[derive(Debug, Deserialize)]
pub(crate) struct ApiKeyDefault {
    pub(crate) tier: String,
    pub(crate) model: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Newest {
    name: String,
    #[serde(rename = "claude_code", deserialize_with = "version")]
    oldest: Version,
}

#[derive(Debug, Deserialize)]
pub(crate) struct Alias {
    #[serde(rename = "alias")]
    pub(crate) name: String,
    #[serde(rename = "claude_code", deserialize_with = "version")]
    pub(crate) oldest: Version,
    lowest: String,
    newest: Option<Newest>,
}

#[derive(Debug, Deserialize)]
struct File {
    api_key_default: ApiKeyDefault,
    aliases: Vec<Alias>,
}

fn version<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Version, D::Error> {
    let text = String::deserialize(d)?;
    parse_version(&text).ok_or_else(|| serde::de::Error::custom(format!("not a version: {text}")))
}

#[allow(clippy::expect_used)]
static FILE: LazyLock<File> =
    LazyLock::new(|| serde_json::from_str(MODELS_JSON).expect("claude-models.json is valid"));

pub(crate) fn api_key_default() -> &'static ApiKeyDefault {
    &FILE.api_key_default
}

impl ApiKeyDefault {
    pub(crate) fn name(&self) -> String {
        let name = crate::frontier::name_of("anthropic", &self.model);
        let name = name.unwrap_or_else(|| self.model.clone());
        name.strip_prefix("Claude ").unwrap_or(&name).to_owned()
    }
}

pub(crate) fn no_self_update() -> (String, String) {
    (NO_SELF_UPDATE.0.to_owned(), NO_SELF_UPDATE.1.to_owned())
}

pub(crate) fn aliases() -> &'static [Alias] {
    &FILE.aliases
}

pub(crate) fn may_be(alias: &str, id: &str) -> bool {
    let alias = alias.split('[').next().unwrap_or_default().trim();
    aliases()
        .iter()
        .any(|a| a.name.eq_ignore_ascii_case(alias) && a.may_be(id))
}

impl Alias {
    fn may_be(&self, id: &str) -> bool {
        crate::frontier::same_line_at_least(id, &self.lowest)
    }
}

pub(super) fn newer_models(aliases: &[Alias], version: Version) -> Option<String> {
    let behind: Vec<(&Alias, &Newest)> = aliases
        .iter()
        .filter(|a| version >= a.oldest)
        .filter_map(|a| Some((a, a.newest.as_ref()?)))
        .filter(|(_, n)| version < n.oldest)
        .collect();
    let needs = behind.iter().map(|(_, n)| n.oldest).max()?;
    let names: Vec<String> = behind.iter().map(|(_, n)| n.name.clone()).collect();
    let short: Vec<String> = behind.iter().map(|(a, _)| a.name.clone()).collect();
    let one = behind.len() == 1;
    Some(format!(
        "{} {} Claude Code {} or later. Until you update it with `{UPDATE_COMMAND}`, {} {}.",
        crate::bots::and_list(&names),
        if one { "needs" } else { "need" },
        show(needs),
        crate::bots::and_list(&short),
        if one {
            "runs an earlier model"
        } else {
            "run earlier models"
        }
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bots::model::{Reach, keeps_alias};
    use crate::hermes::cli::Cli;
    use serde_json::json;

    const SUB: &str = crate::claude::PROVIDER_ID;

    fn with_newest() -> Vec<Alias> {
        serde_json::from_value(json!([
            {"alias": "haiku", "claude_code": "2.1.293", "lowest": "claude-haiku-5-5"},
            {"alias": "sonnet", "claude_code": "2.1.284", "lowest": "claude-sonnet-5-5",
             "newest": {"name": "Claude Sonnet 5.6", "model": "claude-sonnet-5-6", "claude_code": "2.1.354"}},
            {"alias": "opus", "claude_code": "2.1.280", "lowest": "claude-opus-5-5",
             "newest": {"name": "Claude Opus 5.6", "model": "claude-opus-5-6", "claude_code": "2.1.354"}},
        ]))
        .unwrap()
    }

    #[test]
    fn the_plugins_copy_is_this_file() {
        let copy = include_str!("../../../../../plugins/boopis/data/claude-models.json");
        assert_eq!(copy, MODELS_JSON, "run scripts/sync-shared-data.sh");
    }

    #[test]
    fn every_alias_agrees_with_the_two_alias_tables() {
        for a in aliases() {
            let routed = crate::frontier::route_alias(SUB, &a.name).unwrap();
            assert_eq!(crate::model_names::pinned(&a.name), Some(routed));
            assert!(a.may_be(&a.lowest) && a.may_be(routed), "{}", a.name);
            assert!(a.newest.as_ref().is_none_or(|n| n.oldest > a.oldest));
        }
        let raw: serde_json::Value = serde_json::from_str(MODELS_JSON).unwrap();
        for row in raw["aliases"].as_array().unwrap() {
            let alias = row["alias"].as_str().unwrap();
            let named = row["newest"]["model"].as_str().or(row["lowest"].as_str());
            assert_eq!(named, crate::frontier::route_alias(SUB, alias), "{alias}");
        }
        for alias in ["haiku", "sonnet", "opus", "fable"] {
            assert!(aliases().iter().any(|a| a.name == alias), "{alias}");
        }
    }

    #[test]
    fn the_api_key_default_is_a_frontier_model_that_is_not_heavy() {
        let d = api_key_default();
        let anthropic = crate::setup::providers::ANTHROPIC;
        assert!(crate::frontier::is_frontier(anthropic, &d.model));
        assert!(!crate::frontier::is_heavy(anthropic, &d.model));
    }

    #[test]
    fn an_alias_may_be_its_own_line_from_the_lowest_version_up() {
        for id in [
            "claude-opus-5-5",
            "claude-opus-5-5[1m]",
            "claude-opus-5-6[1m]",
            "claude-opus-5.6",
            "claude-opus-6",
            "claude-opus-5-6-20261201",
        ] {
            assert!(may_be("opus", id), "{id}");
        }
        for id in [
            "claude-opus-5",
            "claude-opus-5-4[1m]",
            "claude-sonnet-5-6[1m]",
            "claude-opus-5-6-fast",
            "claude-opus",
            "opus",
            "",
        ] {
            assert!(!may_be("opus", id), "{id}");
        }
        assert!(may_be("Opus[1m]", "claude-opus-5-5[1m]"));
        assert!(!may_be("claude-opus-5-5", "claude-opus-5-6"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn no_engine_child_may_update_claude_code_whatever_the_person_exported() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("fake-hermes");
        std::fs::write(
            &script,
            "#!/bin/sh\necho \"${DISABLE_AUTOUPDATER:-unset}\"\n",
        )
        .unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let limits = crate::config::Limits::default();
        let exported = vec![(NO_SELF_UPDATE.0.to_owned(), "0".to_owned())];
        for cli in [
            Cli::new(&limits).isolated(),
            Cli::new(&limits),
            Cli::new(&limits).with_env(exported),
        ] {
            let wait = std::time::Duration::from_secs(10);
            let out = cli.run(&script, dir.path(), &[], wait).await.unwrap();
            assert_eq!(out.stdout.trim(), "1");
        }
    }

    #[test]
    fn a_bot_keeps_an_alias_pinned_to_any_model_it_may_be_and_only_on_a_provider_that_floats_it() {
        let pair = |p: &str, m: &str| (p.to_owned(), m.to_owned());
        for (provider, id, kept) in [
            (SUB, "claude-opus-5-5[1m]", true),
            (SUB, "claude-opus-5-6[1m]", true),
            (SUB, "claude-opus-5-4[1m]", false),
            (SUB, "claude-sonnet-5-6[1m]", false),
            ("anthropic", "claude-opus-5-6", false),
        ] {
            let got = keeps_alias(&pair(provider, "opus"), &pair(provider, id));
            assert_eq!(got, kept, "{provider}/{id}");
        }
    }

    #[test]
    fn an_alias_is_reachable_through_any_model_it_may_be() {
        let listing = |slug: &str, models: &[&str]| {
            Reach::from_options(&json!({"providers": [
                {"slug": slug, "authenticated": true, "models": models}]}))
        };
        for listed in ["claude-opus-5-5[1m]", "claude-opus-5-6[1m]"] {
            let r = listing(SUB, &[listed]);
            assert_eq!(r.check("nimbus", SUB, "opus"), Ok(()), "{listed}");
        }
        let newer = listing(SUB, &["claude-opus-5-6[1m]"]);
        assert!(newer.check("nimbus", SUB, "claude-opus-5-5").is_err());
        assert!(newer.check("nimbus", SUB, "sonnet").is_err());
        let older = listing(SUB, &["claude-opus-5-4[1m]"]);
        assert!(older.check("nimbus", SUB, "opus").is_err());
        let key = listing("anthropic", &["claude-opus-5-7"]);
        assert!(key.check("nimbus", "anthropic", "opus").is_err());
    }

    #[test]
    fn a_claude_code_between_the_two_floors_is_told_what_the_newer_one_adds() {
        let rows = with_newest();
        assert_eq!(
            newer_models(&rows, (2, 1, 353)).as_deref(),
            Some(
                "Claude Sonnet 5.6 and Claude Opus 5.6 need Claude Code 2.1.354 or later. Until you update it with `claude update`, sonnet and opus run earlier models."
            )
        );
        assert_eq!(
            newer_models(&rows, (2, 1, 283)).as_deref(),
            Some(
                "Claude Opus 5.6 needs Claude Code 2.1.354 or later. Until you update it with `claude update`, opus runs an earlier model."
            )
        );
        assert_eq!(newer_models(&rows, (2, 1, 354)), None);
        assert_eq!(newer_models(&rows, (2, 1, 279)), None);
        assert!(rows.iter().all(|a| a.may_be(&a.lowest)));
    }
}
