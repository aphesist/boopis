use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Ask, Engine, Prepared, done_problem, toolsets};
use crate::hermes::config_file;

const SECTIONS: [&str; 3] = [
    "platform_toolsets",
    "known_plugin_toolsets",
    "known_builtin_toolsets",
];

#[derive(Serialize, Deserialize)]
struct Answer {
    asked: String,
    saved: Vec<(String, Value)>,
}

pub(super) struct Question {
    root: PathBuf,
    home: PathBuf,
    asked: String,
}

impl Question {
    pub(super) fn of(
        engine: &dyn Engine,
        root: &Path,
        home: &Path,
        on: &[String],
        off: &[String],
    ) -> Option<Self> {
        let code = engine.code()?;
        let tree = config_file::tree(home).ok()??;
        let untouched = SECTIONS
            .iter()
            .chain(&["agent", "mcp_servers", "toolsets"])
            .all(|s| tree.get(s).is_none());
        let plugins = tree.get("plugins")?;
        let asked = json!({
            "code": code,
            "on": on,
            "off": off,
            "enabled": plugins.get("enabled"),
            "disabled": plugins.get("disabled"),
        });
        untouched.then(|| Self {
            root: root.to_path_buf(),
            home: home.to_path_buf(),
            asked: asked.to_string(),
        })
    }

    fn file(&self) -> PathBuf {
        self.root.join("boopis").join("toolsets-answer.json")
    }

    pub(super) async fn give_known_answer(&self, engine: &dyn Engine) -> bool {
        let known = std::fs::read_to_string(self.file())
            .ok()
            .and_then(|t| serde_json::from_str::<Answer>(&t).ok());
        match known {
            Some(a) if a.asked == self.asked && !a.saved.is_empty() => {
                engine.write_together(&self.home, &a.saved).await
            }
            _ => false,
        }
    }

    pub(super) fn keep_answer(&self) {
        let Ok(Some(tree)) = config_file::tree(&self.home) else {
            return;
        };
        let mut saved = Vec::new();
        for section in SECTIONS {
            for (platform, list) in tree
                .get(section)
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
            {
                saved.push((format!("{section}.{platform}"), list.clone()));
            }
        }
        let answer = Answer {
            asked: self.asked.clone(),
            saved,
        };
        let path = self.file();
        let tmp = path.with_extension("json.tmp");
        let kept = serde_json::to_string(&answer)
            .map_err(std::io::Error::other)
            .and_then(|text| std::fs::write(&tmp, text))
            .and_then(|()| std::fs::rename(&tmp, &path));
        if let Err(e) = kept {
            tracing::debug!(error = %e, "the toolsets the engine saved could not be kept for the next bot");
        }
    }
}

pub(super) async fn give_toolsets(
    engine: &dyn Engine,
    root: &Path,
    home: &Path,
    name: &str,
    ask: Ask,
    done: &mut Prepared,
) {
    let defaults = toolsets::defaults();
    let kanban = ask.on_board == Some(true) && !ask.kanban_given;
    let (on, mut off) = toolsets::switch(defaults, ask.toolsets_first, kanban);
    if ask.on_board.is_none() {
        // whether it is on a board is not known: its kanban is left as it is
        off.retain(|t| !defaults.on_a_board.contains(t));
    }
    if on.is_empty() && off.is_empty() {
        done.toolsets_given = ask.toolsets_first;
        return;
    }
    let question = Question::of(engine, root, home, &on, &off);
    let known = match &question {
        Some(q) => q.give_known_answer(engine).await,
        None => false,
    };
    let switched = if known {
        Ok(())
    } else {
        let params = json!({"name": name, "on": on, "off": off});
        let said = engine
            .call(root, "plugin.boopis.bots.toolsets", params)
            .await;
        if let (Ok(_), Some(q)) = (&said, &question) {
            q.keep_answer();
        }
        said.map(|_| ())
    };
    match switched {
        Ok(()) => {
            done.toolsets_given = ask.toolsets_first;
            done.kanban_given = kanban;
            done.toolsets_on = on;
            done.toolsets_off = off;
        }
        Err(e) => done.problems.push(done_problem("its toolsets", &e)),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use async_trait::async_trait;

    use super::*;
    use crate::error::{Error, Result};

    struct Running {
        code: Mutex<&'static str>,
        takes: Mutex<bool>,
        switched: Mutex<Vec<String>>,
        root: PathBuf,
    }

    fn write(home: &Path, config: &Value) {
        std::fs::write(home.join("config.yaml"), config.to_string()).unwrap();
    }

    fn read(home: &Path) -> Value {
        config_file::tree(home).unwrap().unwrap()
    }

    #[async_trait]
    impl Engine for Running {
        async fn config_get(&self, _: &Path, _: &str) -> Result<Option<Value>> {
            unreachable!()
        }
        async fn config_set(&self, _: &Path, _: &str, _: &str) -> Result<()> {
            unreachable!()
        }
        async fn config_unset(&self, _: &Path, _: &str) -> Result<()> {
            unreachable!()
        }
        async fn enable_plugin(&self, _: &Path, _: &str) -> Result<()> {
            unreachable!()
        }
        async fn call(&self, _: &Path, method: &str, params: Value) -> Result<Value> {
            assert_eq!(method, "plugin.boopis.bots.toolsets");
            let name = params["name"].as_str().unwrap().to_owned();
            if name == "refused" {
                return Err(Error::Unavailable("no".into()));
            }
            let home = self.root.join("profiles").join(&name);
            let mut config = read(&home);
            for section in SECTIONS {
                config[section] = json!({"cli": params["on"], "api_server": params["on"]});
            }
            write(&home, &config);
            self.switched.lock().unwrap().push(name);
            Ok(params)
        }
        async fn reload_plugins(&self, _: &Path, _: &Path) -> Result<()> {
            unreachable!()
        }
        async fn restart_when_idle(&self, _: &Path) -> Result<bool> {
            unreachable!()
        }
        fn code(&self) -> Option<String> {
            Some((*self.code.lock().unwrap()).to_owned())
        }
        async fn write_together(&self, home: &Path, writes: &[(String, Value)]) -> bool {
            if !*self.takes.lock().unwrap() {
                return false;
            }
            let mut config = read(home);
            for (key, value) in writes {
                let (section, platform) = key.split_once('.').unwrap();
                if config.get(section).is_none() {
                    config[section] = json!({});
                }
                config[section][platform] = value.clone();
            }
            write(home, &config);
            true
        }
    }

    async fn new_bot(engine: &Running, name: &str, config: &Value) -> Prepared {
        let home = engine.root.join("profiles").join(name);
        std::fs::create_dir_all(&home).unwrap();
        write(&home, config);
        let ask = Ask {
            toolsets_first: true,
            on_board: Some(false),
            ..Ask::default()
        };
        let mut done = Prepared::default();
        give_toolsets(engine, &engine.root, &home, name, ask, &mut done).await;
        done
    }

    #[tokio::test]
    async fn the_next_new_bot_gets_what_the_engine_saved_for_the_same_question_and_no_other() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("boopis")).unwrap();
        let engine = Running {
            code: Mutex::new("a"),
            takes: Mutex::new(true),
            switched: Mutex::default(),
            root: dir.path().to_path_buf(),
        };
        let asked = || std::mem::take(&mut *engine.switched.lock().unwrap());
        let fresh = json!({"plugins": {"enabled": ["boopis"]}});
        let home = |name: &str| dir.path().join("profiles").join(name);

        assert!(
            !new_bot(&engine, "refused", &fresh)
                .await
                .problems
                .is_empty()
        );
        assert!(new_bot(&engine, "kai", &fresh).await.toolsets_given);
        assert_eq!(asked(), ["kai"], "a refusal is no answer to keep");

        let done = new_bot(&engine, "nina", &fresh).await;
        assert!(done.toolsets_given && done.problems.is_empty());
        assert!(asked().is_empty());
        assert_eq!(read(&home("nina")), read(&home("kai")));

        for (name, config) in [
            (
                "own",
                json!({"plugins": {"enabled": ["boopis"]}, "platform_toolsets": {"cli": ["web"]}}),
            ),
            (
                "stripped",
                json!({"plugins": {"enabled": ["boopis"]}, "agent": {"disabled_toolsets": ["web"]}}),
            ),
            ("more", json!({"plugins": {"enabled": ["a2a", "boopis"]}})),
        ] {
            assert!(new_bot(&engine, name, &config).await.toolsets_given);
            assert_eq!(asked(), [name], "another question is asked");
        }

        new_bot(&engine, "again", &fresh).await;
        asked();
        *engine.takes.lock().unwrap() = false;
        assert!(new_bot(&engine, "untaken", &fresh).await.toolsets_given);
        assert_eq!(
            asked(),
            ["untaken"],
            "what did not land is switched by the engine"
        );
        *engine.takes.lock().unwrap() = true;
        *engine.code.lock().unwrap() = "b";
        assert!(new_bot(&engine, "updated", &fresh).await.toolsets_given);
        assert_eq!(asked(), ["updated"], "another engine is asked again");
    }
}
