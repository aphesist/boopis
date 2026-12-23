use super::*;

#[test]
fn text_is_typed_only_where_the_engines_own_reading_cannot_differ() {
    assert_eq!(typed("true"), Some(json!(true)));
    assert_eq!(typed("false"), Some(json!(false)));
    assert_eq!(typed("opus"), Some(json!("opus")));
    assert_eq!(typed("/a b/hx"), Some(json!("/a b/hx")));
    assert_eq!(typed(r#"{"tiers":[]}"#), Some(json!({"tiers": []})));
    for unsure in [
        "off", "On", "yes", "null", "None", "TRUE", "8", "1.5", "-1", "~", "", " x", "[a", "{a: 1}",
    ] {
        assert_eq!(typed(unsure), None, "{unsure:?}");
    }
}

#[test]
fn a_credential_or_a_setting_the_engine_keeps_elsewhere_too_goes_through_its_command_line() {
    let none = Value::Null;
    let ok = |key: &str, value: Value| can_go_together(&none, key, &value);
    assert!(ok("model.default", json!("opus")));
    assert!(ok(
        "secrets.boopis_host.env.OPENAI_API_KEY",
        json!("secret://provider.openai/api_key")
    ));
    assert!(ok("providers.main.key_env", json!("MAIN_KEY")));
    assert!(!ok(
        "secrets.boopis_host.env.OPENAI_API_KEY",
        json!("sk-a-real-one")
    ));
    assert!(!ok("providers.main.api_key", json!("sk-a-real-one")));
    assert!(!ok("providers.main", json!({"api_key": "sk-a-real-one"})));
    assert!(
        !ok("terminal.backend", json!("docker")),
        "the engine mirrors it into .env"
    );
    assert!(!ok("ZAI_BASE_URL", json!("https://x")), "it lives in .env");
    assert!(
        !ok("mcp_servers.x.enabled", json!(true)),
        "the connectors' own"
    );
    assert!(!ok("providers.a..b", json!(1)));
    assert!(!ok("model", json!("opus")));
    assert!(!ok("model.default", Value::Null));
    let bare = json!({"model": "opus"});
    assert!(
        !can_go_together(&bare, "model.provider", &json!("p")),
        "the engine splits a bare model itself"
    );
}

#[test]
fn a_credential_read_from_the_file_is_masked_as_the_command_line_masks_it() {
    let got = masked(
        "providers",
        json!({"main": {"api_key": "sk-real", "key_env": "MAIN_KEY", "base_url": "https://x", "token": "${T}"}}),
    );
    assert_eq!(
        got,
        json!({"main": {"api_key": "***", "key_env": "MAIN_KEY", "base_url": "https://x", "token": "${T}"}})
    );
    for name in [
        "apikey",
        "passwd",
        "authorization",
        "bearer",
        "jwt",
        "client-secret",
        "X-API-Key",
        "FAL_KEY",
    ] {
        assert_eq!(masked(name, json!("real")), json!("***"), "{name}");
        assert_eq!(
            masked(name, json!(12_345_678)),
            json!("***"),
            "{name}, all digits"
        );
        assert_eq!(masked(name, json!(true)), json!(true), "{name}");
    }
    for name in [
        "token_count",
        "auth",
        "key_env",
        "project_id",
        "API_KEY_URL",
    ] {
        assert_eq!(masked(name, json!("shown")), json!("shown"), "{name}");
    }
    let refs = json!({"OPENAI_API_KEY": "secret://provider.openai/api_key"});
    assert_eq!(masked("env", refs.clone()), refs);
}

#[cfg(unix)]
mod gateway {
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};

    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

    use super::*;
    use crate::config::Limits;
    use crate::hermes::discover::{Bundled, Environment};
    use crate::secrets::PeerPolicy;
    use crate::secrets::peer::{Proc, Procs};
    use crate::setup::ops::{CliOps, HermesOps};

    struct Processes(Option<String>);

    impl Procs for Processes {
        fn describe(&self, pid: u32) -> Option<Proc> {
            Some(Proc {
                pid,
                start: Some(1),
                exe: None,
            })
        }
        fn parent(&self, _: u32) -> Option<u32> {
            None
        }
        fn started_with(&self, _: u32, entry: &str) -> Option<bool> {
            self.0.as_ref().map(|e| e == entry)
        }
    }

    #[derive(Clone, Copy, PartialEq)]
    enum Takes {
        All,
        NothingButSaysOk,
        Refuses,
    }

    struct Rig {
        _dir: tempfile::TempDir,
        home: PathBuf,
        ops: CliOps,
        asked: Arc<Mutex<Vec<String>>>,
        instance: Arc<Mutex<String>>,
        sup: Arc<Supervisor>,
    }

    impl Rig {
        fn commands(&self) -> Vec<String> {
            std::fs::read_to_string(self.home.join("commands"))
                .unwrap_or_default()
                .lines()
                .map(str::to_owned)
                .collect()
        }
        fn asked(&self) -> Vec<String> {
            self.asked.lock().unwrap().clone()
        }
    }

    fn merge(into: &mut Value, from: &Value) {
        match (into, from) {
            (Value::Object(a), Value::Object(b)) => {
                for (k, v) in b {
                    merge(a.entry(k).or_insert(Value::Null), v);
                }
            }
            (a, b) => *a = b.clone(),
        }
    }

    async fn serve_http(
        listener: tokio::net::TcpListener,
        home: PathBuf,
        takes: Takes,
        asked: Arc<Mutex<Vec<String>>>,
    ) {
        while let Ok((s, _)) = listener.accept().await {
            let (r, mut w) = s.into_split();
            let mut r = BufReader::new(r);
            let (mut first, mut length, mut ticket) = (String::new(), 0usize, false);
            r.read_line(&mut first).await.unwrap();
            loop {
                let mut line = String::new();
                r.read_line(&mut line).await.unwrap();
                let low = line.to_ascii_lowercase();
                if let Some(n) = low.strip_prefix("content-length:") {
                    length = n.trim().parse().unwrap();
                }
                ticket |= line.trim() == "x-hermes-gateway-ticket: native-http-ticket"
                    || line.trim() == "X-Hermes-Gateway-Ticket: native-http-ticket";
                if line.trim().is_empty() {
                    break;
                }
            }
            let mut body = vec![0; length];
            r.read_exact(&mut body).await.unwrap();
            asked.lock().unwrap().push(
                first
                    .split_whitespace()
                    .take(2)
                    .collect::<Vec<_>>()
                    .join(" "),
            );
            let status = if ticket && takes != Takes::Refuses {
                "200 OK"
            } else {
                "401 Unauthorized"
            };
            if ticket && takes == Takes::All {
                let sent: Value = serde_json::from_slice(&body).unwrap();
                let file = home.join("config.yaml");
                let mut now = config_file::tree(&home).unwrap().unwrap();
                if now.is_null() {
                    now = json!({});
                }
                merge(&mut now, &sent["config"]);
                std::fs::write(&file, now.to_string()).unwrap();
            }
            let answer = r#"{"ok":true}"#;
            w.write_all(
                format!(
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                )
                .as_bytes(),
            )
            .await
            .unwrap();
        }
    }

    async fn serve_socket(
        listener: tokio::net::UnixListener,
        home: PathBuf,
        port: u16,
        instance: Arc<Mutex<String>>,
    ) {
        while let Ok((s, _)) = listener.accept().await {
            let (r, mut w) = s.into_split();
            let mut line = String::new();
            BufReader::new(r).read_line(&mut line).await.unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            let home = home.display().to_string();
            let result = if req["verb"] == "identify" {
                json!({"state": "ready", "instance_id": *instance.lock().unwrap(), "api_origin": format!("http://127.0.0.1:{port}"),
                    "served_profiles": [{"profile_id": home, "home": home}]})
            } else {
                json!({"ticket": format!("{}-ticket", req["params"]["purpose"].as_str().unwrap())})
            };
            let answer = json!({"ok": true, "protocol": 1, "id": 1, "result": result});
            w.write_all(format!("{answer}\n").as_bytes()).await.unwrap();
        }
    }

    enum Engine {
        OfThisInstall,
        Unknown,
        WithAChannel(&'static str),
    }

    async fn rig(bundled: bool, takes: Option<Takes>) -> Rig {
        rig_of(bundled, takes, Engine::OfThisInstall).await
    }

    async fn rig_of(bundled: bool, takes: Option<Takes>, engine: Engine) -> Rig {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::set_permissions(&home, std::fs::Permissions::from_mode(0o700)).unwrap();
        let hermes = dir.path().join("hermes");
        std::fs::write(
            &hermes,
            "#!/bin/sh\n[ \"$1\" = --version ] && echo 'Hermes Agent v0.23.2 (x)' && exit\necho \"$*\" >> \"$HERMES_HOME/commands\"\n[ \"$3\" = delegation.backend ] && [ -e \"$HERMES_HOME/refuse\" ] && exit 1\necho '\"asked\"'\n",
        )
        .unwrap();
        std::fs::set_permissions(&hermes, std::fs::Permissions::from_mode(0o755)).unwrap();
        let env = Environment {
            hermes_home: Some(home.display().to_string()),
            path: Some(dir.path().as_os_str().to_owned()),
            bundled: bundled.then(|| Bundled {
                binary: hermes,
                home: home.clone(),
                pycache: dir.path().join("pycache"),
                locks: dir.path().join("locks"),
            }),
            ..Environment::default()
        };
        let asked = Arc::new(Mutex::new(Vec::new()));
        let instance = Arc::new(Mutex::new("i".to_owned()));
        if let Some(takes) = takes {
            let http = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = http.local_addr().unwrap().port();
            let socket = tokio::net::UnixListener::bind(home.join("gateway.sock")).unwrap();
            tokio::spawn(serve_http(http, home.clone(), takes, asked.clone()));
            tokio::spawn(serve_socket(socket, home.clone(), port, instance.clone()));
        }
        let locks = format!(
            "HERMES_GATEWAY_LOCK_DIR={}",
            dir.path().join("locks").display()
        );
        let sup = Supervisor::new(env, Limits::default());
        let sup = Arc::new(match engine {
            Engine::OfThisInstall => sup.with_procs(Arc::new(Processes(Some(locks)))),
            Engine::Unknown => sup.with_procs(Arc::new(Processes(None))),
            Engine::WithAChannel(token) => {
                let procs = Arc::new(Processes(Some(token.to_owned())));
                let peers = PeerPolicy::with_procs(procs).holding("TOKEN=now".to_owned());
                sup.with_secret_channel(Vec::new(), Arc::new(peers))
            }
        });
        Rig {
            ops: CliOps::new(sup.clone(), home.clone()),
            home,
            asked,
            instance,
            sup,
            _dir: dir,
        }
    }

    fn two() -> Vec<(String, Value)> {
        vec![
            ("delegation.backend".to_owned(), json!("boopis")),
            ("updates.check".to_owned(), json!(false)),
        ]
    }

    #[tokio::test]
    async fn a_running_engine_takes_every_setting_in_one_request_and_no_command_starts() {
        let r = rig(true, Some(Takes::All)).await;
        r.ops.config_set_all(&two()).await.unwrap();
        r.ops.config_set("model.default", "opus").await.unwrap();
        assert_eq!(r.asked(), ["PUT /api/config", "PUT /api/config"]);
        assert_eq!(
            r.ops.config_get("delegation.backend").await.unwrap(),
            Some(json!("boopis"))
        );
        assert_eq!(
            r.ops.config_get("updates.check").await.unwrap(),
            Some(json!(false))
        );
        assert_eq!(
            r.ops.config_get("model").await.unwrap(),
            Some(json!({"default": "opus"}))
        );
        assert_eq!(r.ops.config_get("model.provider").await.unwrap(), None);
        assert!(r.commands().is_empty(), "{:?}", r.commands());
    }

    #[tokio::test]
    async fn a_setting_that_did_not_land_is_written_by_the_command_line_and_its_refusal_is_the_answer()
     {
        for takes in [Some(Takes::NothingButSaysOk), Some(Takes::Refuses), None] {
            let r = rig(true, takes).await;
            r.ops.config_set_all(&two()).await.unwrap();
            assert_eq!(
                r.commands(),
                [
                    "config set delegation.backend boopis",
                    "config set updates.check false"
                ]
            );
            std::fs::write(r.home.join("refuse"), "").unwrap();
            let e = r.ops.config_set_all(&two()).await.unwrap_err();
            assert!(e.to_string().contains("delegation.backend"), "{e}");
        }
    }

    #[tokio::test]
    async fn an_engine_that_cannot_be_shown_to_be_ours_is_never_asked() {
        for engine in [Engine::Unknown, Engine::WithAChannel("TOKEN=old")] {
            let r = rig_of(true, Some(Takes::All), engine).await;
            r.ops.config_set_all(&two()).await.unwrap();
            assert!(r.asked().is_empty());
            assert_eq!(r.commands().len(), 2);
        }
        let ours = Engine::WithAChannel("TOKEN=now");
        let r = rig_of(true, Some(Takes::All), ours).await;
        r.ops.config_set_all(&two()).await.unwrap();
        assert!(r.commands().is_empty(), "{:?}", r.commands());
    }

    #[tokio::test]
    async fn nobody_vouches_for_an_engine_that_answered_before_it_was_started() {
        let r = rig(true, Some(Takes::All)).await;
        let there = r.sup.instance(&r.home).await;
        let at = Instant::now();
        r.sup.note_launch(&r.home, there, at).await;
        r.ops.vouch(7, at).await;
        assert_eq!(r.ops.vouches().await, None, "started by nobody we know");

        let earlier = Instant::now();
        r.sup.note_launch(&r.home, None, earlier).await;
        let later = Instant::now();
        r.sup.note_launch(&r.home, None, later).await;
        assert_eq!(
            r.ops.launched().await,
            Some(earlier),
            "the first of two launchers"
        );
        r.ops.vouch(7, later).await;
        assert_eq!(
            r.ops.vouches().await,
            None,
            "it may not have what was written since"
        );
        r.ops.vouch(7, earlier).await;
        assert_eq!(r.ops.vouches().await, Some(7));

        *r.instance.lock().unwrap() = "another".to_owned();
        assert_eq!(r.ops.launched().await, None);
    }

    #[tokio::test]
    async fn what_is_vouched_for_ends_with_the_engine_it_was_said_of() {
        let r = rig(true, Some(Takes::All)).await;
        let at = Instant::now();
        r.sup.note_launch(&r.home, None, at).await;
        r.ops.vouch(7, at).await;
        assert_eq!(r.ops.vouches().await, Some(7));
        *r.instance.lock().unwrap() = "another".to_owned();
        assert_eq!(r.ops.vouches().await, None, "another engine answers now");
        *r.instance.lock().unwrap() = "i".to_owned();
        let _ = r.sup.stop(&r.home, true).await;
        assert_eq!(r.ops.vouches().await, None, "it was stopped");
    }

    #[tokio::test]
    async fn another_engine_and_a_file_that_cannot_be_told_are_asked_as_before() {
        let r = rig(false, Some(Takes::All)).await;
        std::fs::write(r.home.join("config.yaml"), "model: {default: opus}\n").unwrap();
        assert_eq!(
            r.ops.config_get("model.default").await.unwrap(),
            Some(json!("asked"))
        );
        r.ops.config_set("model.default", "opus").await.unwrap();
        assert_eq!(r.commands().len(), 2);
        assert!(r.asked().is_empty());

        let r = rig(true, None).await;
        for unsure in ["tools: [\n", "tools:\n  tool_search:\n    enabled: off\n"] {
            std::fs::write(r.home.join("config.yaml"), unsure).unwrap();
            let got = r.ops.config_get("tools.tool_search.enabled").await.unwrap();
            assert_eq!(got, Some(json!("asked")), "{unsure}");
        }
        std::fs::write(
            r.home.join("config.yaml"),
            "tools:\n  tool_search:\n    enabled: 'off'\n",
        )
        .unwrap();
        assert_eq!(
            r.ops.config_get("tools.tool_search.enabled").await.unwrap(),
            Some(json!("off"))
        );
        assert_eq!(
            r.ops.config_get("ZAI_BASE_URL").await.unwrap(),
            Some(json!("asked"))
        );
    }

    #[tokio::test]
    async fn a_settings_file_that_cannot_be_read_is_an_error_and_never_an_unset_key() {
        let r = rig(true, None).await;
        std::fs::create_dir(r.home.join("config.yaml")).unwrap();
        assert!(r.ops.config_get("model.default").await.is_err());
        assert!(r.commands().is_empty());
    }

    #[tokio::test]
    #[ignore = "needs a running engine: tests/e2e/test_settings_e2e.py runs it"]
    async fn the_running_engine_takes_and_shows_settings_and_boards_with_no_command_started() {
        let Ok(path) = std::env::var("BOOPIS_E2E_SETTINGS") else {
            return;
        };
        let spec: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let at = |key: &str| PathBuf::from(spec[key].as_str().unwrap());
        let env = Environment {
            bundled: Some(Bundled {
                binary: at("hermes"),
                home: at("home"),
                pycache: at("pycache"),
                locks: at("locks"),
            }),
            ..Environment::default()
        };
        let at_home = at("home");
        let sup = Arc::new(Supervisor::new(env, Limits::default()));
        let ops = CliOps::new(sup.clone(), at("home"));
        let ladder = json!({"tiers": [{"name": "opus", "model": "openrouter/claude-opus-5-5"}]});
        let writes = [
            ("updates.check", json!(false)),
            ("tools.tool_search.enabled", json!("off")),
            ("delegation.backend", json!("boopis")),
            ("approvals.approvers", json!([])),
            ("plugins.entries.boopis.settings.ladder", ladder),
            (
                "secrets.boopis_host.env.E2E_KEY",
                json!("secret://provider.e2e/api_key"),
            ),
        ]
        .map(|(key, value)| (key.to_owned(), value));
        ops.config_set_all(&writes).await.unwrap();
        ops.config_set("model.default", "claude-fable-5-2")
            .await
            .unwrap();
        for (key, value) in &writes {
            assert_eq!(
                ops.config_get(key).await.unwrap().as_ref(),
                Some(value),
                "{key}"
            );
        }
        let boards = crate::kanban::boards(&sup).await.unwrap();
        assert!(boards.iter().any(|b| b.slug == "default"), "{boards:?}");
        let cards = crate::kanban::assignees(&sup, "default").await.unwrap();
        assert_eq!(cards, ["kai"]);
        let since = Instant::now();
        sup.note_launch(&at_home, None, since).await;
        ops.vouch(3, since).await;
        assert_eq!(
            ops.vouches().await,
            Some(3),
            "the engine names its instance"
        );
        let started = at("commands");
        assert!(!started.exists(), "{:?}", std::fs::read_to_string(started));
    }
}
