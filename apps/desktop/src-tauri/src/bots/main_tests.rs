//! The main bot (ADR-0066) over a temporary engine root and an in-memory gateway: made once, through the Bots form's calls,
//! marked, given to an install that had none, never taken from a bot the owner called `boopis`, and never released.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use async_trait::async_trait;
use serde_json::{Value, json};

use super::main::{self, NAME};
use super::{Engine, Layout, Marker};
use crate::error::{Error, Result};

/// The gateway as far as `ensure` asks it: the plugin's `bots.main` and `bots.write` (which keep the record in the profile's
/// `boopis/bot.json`, as the plugin does) and the engine's `profiles.create` (which makes the folder with its `SOUL.md`).
struct Gateway {
    root: PathBuf,
    calls: Mutex<Vec<(String, Value)>>,
    /// `profiles.create` refuses.
    create_fails: bool,
}

impl Gateway {
    fn new(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
            calls: Mutex::new(Vec::new()),
            create_fails: false,
        }
    }
    fn methods(&self) -> Vec<String> {
        self.calls
            .lock()
            .unwrap()
            .iter()
            .map(|(m, _)| m.clone())
            .collect()
    }
    fn record(&self, name: &str) -> Value {
        std::fs::read_to_string(
            self.root
                .join("profiles")
                .join(name)
                .join("boopis/bot.json"),
        )
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
    }
    fn write_record(&self, name: &str, patch: &Value) {
        let mut r = self.record(name);
        if !r.is_object() {
            r = json!({"schema_version": 1});
        }
        for (k, v) in patch.as_object().unwrap() {
            r[k] = v.clone();
        }
        let dir = self.root.join("profiles").join(name).join("boopis");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("bot.json"), r.to_string()).unwrap();
    }
}

#[async_trait]
impl Engine for Gateway {
    async fn config_get(&self, _home: &Path, _key: &str) -> Result<Option<Value>> {
        Ok(None)
    }
    async fn config_set(&self, _home: &Path, _key: &str, _value: &str) -> Result<()> {
        Ok(())
    }
    async fn config_unset(&self, _home: &Path, _key: &str) -> Result<()> {
        Ok(())
    }
    async fn enable_plugin(&self, _home: &Path, _name: &str) -> Result<()> {
        Ok(())
    }
    async fn call(&self, _root: &Path, method: &str, params: Value) -> Result<Value> {
        self.calls
            .lock()
            .unwrap()
            .push((method.to_owned(), params.clone()));
        match method {
            "plugin.boopis.bots.main" if params["mark"] == true => {
                let home = self.root.join("profiles").join(NAME);
                if !home.is_dir() {
                    return Err(Error::Bots(
                        "hx.bots.not_found",
                        "there is no profile called boopis".into(),
                    ));
                }
                self.write_record(NAME, &json!({"main": true}));
                Ok(json!({"name": NAME, "record": self.record(NAME), "written": true}))
            }
            "plugin.boopis.bots.main" => Ok(json!({
                "name": "boopis", "role": "Your main bot. It makes and runs the others.",
                "soul": "You are boopis.", "look": {"shape": "squircle", "color": "#1d1d1f"}, "skill": "boopis-team"})),
            "profiles.create" => {
                if self.create_fails {
                    return Err(Error::Unavailable("the engine refused".into()));
                }
                let home = self
                    .root
                    .join("profiles")
                    .join(params["name"].as_str().unwrap());
                std::fs::create_dir_all(&home).unwrap();
                std::fs::write(home.join("SOUL.md"), params["soul"].as_str().unwrap_or(""))
                    .unwrap();
                std::fs::write(home.join("config.yaml"), "model: {}\n").unwrap();
                Ok(json!({"path": home}))
            }
            "plugin.boopis.bots.write" => {
                let name = params["name"].as_str().unwrap().to_owned();
                let mut patch = json!({"settings": params["settings"]});
                if let Some(l) = params.get("look") {
                    patch["look"] = l.clone();
                }
                self.write_record(&name, &patch);
                Ok(json!({"record": self.record(&name)}))
            }
            other => Err(Error::Unavailable(format!("the double has no {other}"))),
        }
    }
    async fn reload_plugins(&self, _root: &Path, _home: &Path) -> Result<()> {
        Ok(())
    }
    async fn restart_when_idle(&self, _root: &Path) -> Result<bool> {
        Ok(true)
    }
}

/// An engine root that setup has finished with (the plugin in place), with the bots `bots` the owner made before.
fn installed(bots: &[&str]) -> (tempfile::TempDir, Layout) {
    let tmp = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(tmp.path()).unwrap().join("engine");
    let plugin = root.join("plugins").join(super::BOOPIS);
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(plugin.join("plugin.yaml"), "name: boopis\nversion: 1.0.0\n").unwrap();
    std::fs::write(plugin.join("__init__.py"), "").unwrap();
    for b in bots {
        let home = root.join("profiles").join(b);
        std::fs::create_dir_all(&home).unwrap();
        std::fs::write(home.join("config.yaml"), "").unwrap();
    }
    (tmp, Layout::new(root, &[]))
}

#[tokio::test]
async fn a_fresh_install_gets_the_main_bot_through_the_bots_form_s_calls_and_marked() {
    let (_tmp, layout) = installed(&[]);
    let gw = Gateway::new(&layout.root);
    let made = main::ensure(&gw, &layout).await.unwrap();
    assert!(
        made.created && made.marked && made.problems.is_empty(),
        "{made:?}"
    );
    assert_eq!(
        gw.methods(),
        [
            "plugin.boopis.bots.main",
            "profiles.create",
            "plugin.boopis.bots.write",
            "plugin.boopis.bots.main"
        ]
    );
    let calls = gw.calls.lock().unwrap().clone();
    assert_eq!(
        calls[1].1,
        json!({"name": "boopis", "description": "Your main bot. It makes and runs the others.", "no_alias": true, "soul": "You are boopis.\n"})
    );
    assert_eq!(
        calls[2].1["settings"],
        json!({"gov": "ungoverned", "workspace": "worktree"}),
        "every new bot's settings: ungoverned, no cap, no tiers"
    );
    assert_eq!(calls[2].1["look"]["shape"], "squircle");
    let home = layout.root.join("profiles/boopis");
    assert!(main::is_main(&home));
    assert!(
        layout.bots().contains(&"boopis".to_owned()),
        "the repair prepares it next, like any bot"
    );
    assert!(Marker::load(&layout.root).main_made);
}

#[tokio::test]
async fn it_is_made_once_and_a_later_start_only_looks() {
    let (_tmp, layout) = installed(&[]);
    let gw = Gateway::new(&layout.root);
    main::ensure(&gw, &layout).await.unwrap();
    gw.calls.lock().unwrap().clear();
    let again = main::ensure(&gw, &layout).await.unwrap();
    assert_eq!(again, main::Made::default());
    assert!(gw.methods().is_empty(), "{:?}", gw.methods());
}

#[tokio::test]
async fn an_existing_install_gets_it_at_its_next_start_without_a_question() {
    let (_tmp, layout) = installed(&["kai", "iris"]);
    let gw = Gateway::new(&layout.root);
    let made = main::ensure(&gw, &layout).await.unwrap();
    assert!(made.created && made.marked);
    assert_eq!(layout.bots(), ["boopis", "iris", "kai"]);
    for b in ["kai", "iris"] {
        assert_eq!(
            gw.record(b),
            Value::Null,
            "the owner's bots are not touched"
        );
    }
}

#[tokio::test]
async fn nothing_is_made_before_setup_put_the_plugin_in_place() {
    let tmp = tempfile::tempdir().unwrap();
    let layout = Layout::new(tmp.path().join("engine"), &[]);
    let gw = Gateway::new(&layout.root);
    assert_eq!(
        main::ensure(&gw, &layout).await.unwrap(),
        main::Made::default()
    );
    assert!(gw.methods().is_empty());
}

#[tokio::test]
async fn a_bot_the_owner_called_boopis_before_is_left_as_theirs() {
    let (_tmp, layout) = installed(&["boopis"]);
    let gw = Gateway::new(&layout.root);
    let made = main::ensure(&gw, &layout).await.unwrap();
    assert!(!made.created && !made.marked);
    assert_eq!(made.problems.len(), 1, "{made:?}");
    assert!(gw.methods().is_empty());
    assert!(!main::is_main(&layout.root.join("profiles/boopis")));
    assert!(
        main::stays(&layout, "boopis").is_ok(),
        "the owner's own bot may go"
    );
}

#[tokio::test]
async fn a_start_that_stopped_before_the_mark_marks_it_next_time() {
    let (_tmp, layout) = installed(&[]);
    let gw = Gateway::new(&layout.root);
    // made, remembered, but the mark never went through
    gw.call(&layout.root, "profiles.create", json!({"name": "boopis"}))
        .await
        .unwrap();
    Marker::update(&layout.root, |m| m.main_made = true).unwrap();
    gw.calls.lock().unwrap().clear();
    let made = main::ensure(&gw, &layout).await.unwrap();
    assert!(!made.created && made.marked);
    assert_eq!(gw.methods(), ["plugin.boopis.bots.main"]);
    assert!(main::is_main(&layout.root.join("profiles/boopis")));
}

#[tokio::test]
async fn an_engine_that_refuses_leaves_nothing_half_remembered() {
    let (_tmp, layout) = installed(&[]);
    let mut gw = Gateway::new(&layout.root);
    gw.create_fails = true;
    assert!(main::ensure(&gw, &layout).await.is_err());
    assert!(!Marker::load(&layout.root).main_made);
    gw.create_fails = false;
    assert!(
        main::ensure(&gw, &layout).await.unwrap().created,
        "the next start makes it"
    );
}

#[tokio::test]
async fn the_main_bot_cannot_be_archived_or_deleted_from_the_app() {
    let (_tmp, layout) = installed(&["kai"]);
    let gw = Gateway::new(&layout.root);
    main::ensure(&gw, &layout).await.unwrap();
    let refused = main::stays(&layout, "boopis").unwrap_err();
    assert!(
        matches!(&refused, Error::Bots("hx.bots.refused", m) if m.contains("stays")),
        "{refused:?}"
    );
    assert!(main::stays(&layout, "kai").is_ok());
}
