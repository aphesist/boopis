//! Why a connector's test failed, as a catalog code the window shows in its own words, and the programs it lacks as data.

use super::ops::TestReport;
use crate::error::{Error, Result, sentence};

/// The programs a connector's command may need that the host can name in a failed test's words.
const PROGRAMS: &[&str] = &[
    "npx", "npm", "node", "uvx", "uv", "docker", "podman", "python3", "python", "pipx", "bun",
    "deno",
];

/// The catalog code of a failed test, and the programs it names as missing: a program that is not installed first, then a
/// sign-in it needs, then the clock. `None` for a cause the host cannot tell (the words stay in `error`).
#[must_use]
pub fn why_failed(error: Option<&str>, signin_needed: bool) -> (Option<&'static str>, Vec<String>) {
    let text = error.unwrap_or_default().to_lowercase();
    let missing = [
        "not installed",
        "command not found",
        "no such file or directory",
        "executable file not found",
        "not found in path",
        "missing executable",
    ]
    .iter()
    .any(|m| text.contains(m));
    if missing {
        let mut named: Vec<(usize, String)> = Vec::new();
        for p in PROGRAMS {
            let at = text
                .match_indices(p)
                .find(|(i, _)| word_at(&text, *i, p.len()))
                .map(|(i, _)| i);
            if let Some(i) = at {
                named.push((i, (*p).to_owned()));
            }
        }
        if !named.is_empty() {
            named.sort();
            return (
                Some("hx.connectors.program_missing"),
                named.into_iter().map(|(_, p)| p).collect(),
            );
        }
    }
    if let Some(p) = text
        .split_once("missing executable '")
        .or_else(|| text.split_once("no such file or directory: '"))
        .and_then(|(_, rest)| rest.split_once('\''))
        .and_then(|(p, _)| p.rsplit(['/', '\\']).next().map(str::to_owned))
        .filter(|p| !p.is_empty())
    {
        return (Some("hx.connectors.program_missing"), vec![p]);
    }
    if signin_needed || text.contains("authentication required") {
        return (Some("hx.connectors.signin_needed"), Vec::new());
    }
    if text.contains("timed out") || text.contains("timeout") {
        return (Some("hx.connectors.timed_out"), Vec::new());
    }
    if text.contains("connection closed") {
        return (Some("hx.connectors.stopped"), Vec::new());
    }
    if text.contains("connection attempts failed") || text.contains("connection refused") {
        return (Some("hx.connectors.unreachable"), Vec::new());
    }
    (None, Vec::new())
}

pub(crate) fn step_words(step: &crate::setup::Step, test: Option<&TestReport>) -> String {
    match connected(test.filter(|_| step.id == "test").cloned()) {
        Err(e) => {
            crate::error::keep(e.code(), &step.detail);
            e.to_string()
        }
        Ok(()) => step.detail.clone(),
    }
}

pub(crate) fn connected(test: Option<TestReport>) -> Result<()> {
    match test {
        Some(t) if !t.ok && !t.signin_needed => {
            let code = why_failed(t.error.as_deref(), false)
                .0
                .unwrap_or("hx.connectors.not_connected");
            Err(Error::Connector(code, sentence(code)))
        }
        _ => Ok(()),
    }
}

/// Whether `text[at..at + len]` is a whole word (`node` in "node, npm", not in "nodejs-like").
fn word_at(text: &str, at: usize, len: usize) -> bool {
    let edge = |c: Option<char>| c.is_none_or(|c| !(c.is_alphanumeric() || c == '_' || c == '-'));
    edge(text[..at].chars().next_back()) && edge(text[at + len..].chars().next())
}

impl TestReport {
    /// The report with `code` and `needs` read from its words, when it failed.
    #[must_use]
    pub fn why(mut self) -> Self {
        if !self.ok {
            let (code, needs) = why_failed(self.error.as_deref(), self.signin_needed);
            self.code = code.map(str::to_owned);
            self.needs = needs;
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::connectors::ops::test_report;
    use serde_json::json;

    #[test]
    fn a_failed_test_names_its_cause_as_a_catalog_code_and_the_missing_program_in_data() {
        let npm = "npm: not installed and lazy installs are disabled: node, npm — enable security.allow_lazy_installs or run `hermes pm install`";
        let r = test_report(&json!({"ok": false, "error": npm}));
        assert_eq!(r.code.as_deref(), Some("hx.connectors.program_missing"));
        assert_eq!(r.needs, ["npm", "node"]);
        assert_eq!(
            r.error.as_deref(),
            Some(npm),
            "the engine's words stay for Diagnostics"
        );
        let uvx =
            test_report(&json!({"ok": false, "error": "spawn uvx: No such file or directory"}));
        assert_eq!(
            (uvx.code.as_deref(), uvx.needs.clone()),
            (
                Some("hx.connectors.program_missing"),
                vec!["uvx".to_owned()]
            )
        );
        let oauth = test_report(
            &json!({"ok": false, "error": "OAuth authentication required", "oauth_needed": true}),
        );
        assert_eq!(oauth.code.as_deref(), Some("hx.connectors.signin_needed"));
        let slow = test_report(&json!({"ok": false, "error": "Connection timed out after 30s"}));
        assert_eq!(slow.code.as_deref(), Some("hx.connectors.timed_out"));
        // a cause the host cannot tell has no code, and a test that passed has none
        assert_eq!(
            test_report(&json!({"ok": false, "error": "401 Unauthorized"})).code,
            None
        );
        assert_eq!(test_report(&json!({"ok": true, "tools": []})).code, None);
        for (said, code, needs) in [
            (
                "missing executable '/opt/tools/no-such-program'",
                "hx.connectors.program_missing",
                vec!["no-such-program".to_owned()],
            ),
            (
                "[Errno 2] No such file or directory: 'no-such-program'",
                "hx.connectors.program_missing",
                vec!["no-such-program".to_owned()],
            ),
            ("Connection closed", "hx.connectors.stopped", vec![]),
            (
                "All connection attempts failed",
                "hx.connectors.unreachable",
                vec![],
            ),
        ] {
            let r = test_report(&json!({"ok": false, "error": said}));
            assert_eq!((r.code.as_deref(), r.needs), (Some(code), needs), "{said}");
        }
        // "node" inside another word is not the program
        assert_eq!(
            why_failed(Some("nodejs-tools: not installed"), false).1,
            Vec::<String>::new()
        );
        // every code it gives is in the catalog, with its sentence
        for code in [
            "hx.connectors.program_missing",
            "hx.connectors.signin_needed",
            "hx.connectors.timed_out",
            "hx.connectors.stopped",
            "hx.connectors.unreachable",
            "hx.connectors.not_connected",
        ] {
            assert!(crate::error::catalogued(code), "{code}");
        }
    }

    #[test]
    fn a_failed_test_s_step_is_said_in_boopis_s_words() {
        let step = |id: &str| crate::setup::Step {
            id: id.into(),
            detail: "Connection closed by hermes".into(),
            ..Default::default()
        };
        let t = test_report(&json!({"ok": false, "error": "Connection closed by hermes"}));
        assert_eq!(
            step_words(&step("test"), Some(&t)),
            "Its program stopped before it connected."
        );
        assert_eq!(
            step_words(&step("add"), Some(&t)),
            "Connection closed by hermes"
        );
    }
}
