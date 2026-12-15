//! A bot carried to a server and back: what goes, what stays, and the commands the e2e runs.

use super::*;
use crate::places::carry::{arrive_script, cat_script, drop_script, pack_script, profile_tar};
use crate::places::connect::scripts;

fn profile(dir: &Path) {
    std::fs::create_dir_all(dir.join("memories")).unwrap();
    std::fs::create_dir_all(dir.join("skills/one")).unwrap();
    std::fs::create_dir_all(dir.join("logs")).unwrap();
    std::fs::write(dir.join("config.yaml"), "model:\n  provider: openrouter\n").unwrap();
    std::fs::write(dir.join("memories/MEMORY.md"), "likes tea\n").unwrap();
    std::fs::write(dir.join("skills/one/SKILL.md"), "# one\n").unwrap();
    std::fs::write(dir.join("state.db"), [0u8, 1, 2, 3]).unwrap();
    std::fs::write(dir.join(".env"), "LOCAL_ONLY=1\n").unwrap();
    std::fs::write(dir.join("gateway.pid"), "123").unwrap();
    std::fs::write(dir.join("logs/agent.log"), "noise").unwrap();
}

fn names(tar: &[u8]) -> Vec<String> {
    let mut a = tar::Archive::new(tar);
    a.entries()
        .unwrap()
        .map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned())
        .collect()
}

#[test]
fn everything_that_makes_the_bot_goes_and_the_process_s_own_files_stay() {
    let d = tempfile::tempdir().unwrap();
    profile(d.path());
    #[cfg(unix)]
    std::os::unix::fs::symlink("/etc/passwd", d.path().join("memories/out")).unwrap();
    let tar = profile_tar(d.path(), b"OPENROUTER_API_KEY=sk-test\n").unwrap();
    let got = names(&tar);
    for want in [
        "config.yaml",
        "memories/MEMORY.md",
        "skills/one/SKILL.md",
        "state.db",
        ".env",
        ".boopis-manifest",
    ] {
        assert!(got.iter().any(|n| n == want), "{want} in {got:?}");
    }
    for not in ["gateway.pid", "logs/agent.log", "memories/out"] {
        assert!(!got.iter().any(|n| n == not), "{not}");
    }
    // the keys are the host's, not the folder's own `.env`; the `.env` has mode 0600 inside the tar
    let mut a = tar::Archive::new(&tar[..]);
    let mut env = None;
    for e in a.entries().unwrap() {
        let mut e = e.unwrap();
        if e.path().unwrap().to_string_lossy() == ".env" {
            let mut s = String::new();
            std::io::Read::read_to_string(&mut e, &mut s).unwrap();
            env = Some((s, e.header().mode().unwrap()));
        }
    }
    assert_eq!(
        env,
        Some(("OPENROUTER_API_KEY=sk-test\n".to_owned(), 0o600))
    );
    // the same folder is the same bytes
    assert_eq!(
        &tar[..],
        &profile_tar(d.path(), b"OPENROUTER_API_KEY=sk-test\n").unwrap()[..]
    );
}

#[test]
fn the_arrival_checks_the_tar_and_every_file_and_leaves_nothing_on_a_failure() {
    let script = arrive_script("kai", &"a".repeat(64));
    for need in [
        "sha256sum -c --status",
        "sha256sum -c --quiet .boopis-manifest",
        "exit 73",
        "trap 'rm -rf",
        "stat -c %a",
        "mv \"$d/p\" \"$P/$n\"",
    ] {
        assert!(script.contains(need), "{need}");
    }
    assert!(!script.contains("sk-"));
}

/// The commands the e2e runs against a real `sshd` (`tests/e2e/fixtures/connect_argv.json`); refresh with `HX_UPDATE_FIXTURES=1`.
#[test]
fn the_argv_the_e2e_runs_is_the_one_built_here() {
    let s = Server {
        id: "server-b".into(),
        name: "b".into(),
        host: "bare.invalid".into(),
        port: 65535,
        user: "adminuser".into(),
        key: Key::File {
            path: "/keys/id".into(),
        },
        folder: "~".into(),
        trusted: vec![],
        seen: vec![],
        tested: None,
        set_up: None,
        paired: None,
        unfinished: false,
    };
    let kh = Path::new("/kh/known_hosts");
    let d = tempfile::tempdir().unwrap();
    profile(d.path());
    let tar = profile_tar(d.path(), b"OPENROUTER_API_KEY=sk-test\n").unwrap();
    let sha = crate::places::setup::args::sha256(&tar[..]);
    let key = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEXAMPLE boopis";
    let run = |script: String| scripts::run_args(&s, kh, &script, false);
    let built = json!({
        "first_login": scripts::first_login_args(&s, kh, &scripts::authorize(key)),
        "authorize": run(scripts::authorize(key)),
        "authorize_for": scripts::run_args(&s, kh, &scripts::authorize_for("kai", key), true),
        "revoke": run(scripts::revoke(key)),
        "detect": run(scripts::detect()),
        "arrive": run(arrive_script("kai", &sha)),
        "pack": run(pack_script("kai")),
        "cat": run(cat_script("kai")),
        "drop": run(drop_script("kai", true)),
        "key": key,
        "tar_sha256": sha,
        "tar_b64": crate::places::b64::encode(&tar[..]),
    });
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../tests/e2e/fixtures/connect_argv.json"
    );
    let text = serde_json::to_string_pretty(&built).unwrap() + "\n";
    if std::env::var_os("HX_UPDATE_FIXTURES").is_some() {
        std::fs::write(path, &text).unwrap();
    }
    assert_eq!(
        std::fs::read_to_string(path).unwrap_or_default(),
        text,
        "run with HX_UPDATE_FIXTURES=1 to refresh {path}"
    );
}

fn server(id: &str, set_up: bool, paired: bool) -> Server {
    Server {
        id: id.into(),
        name: id.into(),
        host: "box.invalid".into(),
        port: 22,
        user: "kai".into(),
        key: Key::File {
            path: "/keys/id".into(),
        },
        folder: "~".into(),
        trusted: vec![],
        seen: vec![],
        tested: None,
        set_up: set_up.then(|| SetUp {
            engine: "existing".into(),
            plugin: None,
            at: "2026-12-14T00:00:00Z".into(),
            own: false,
            login_user: None,
            held_before: None,
        }),
        paired: paired.then(|| crate::places::yours::Paired {
            os: "linux".into(),
            mac: None,
            broadcast: None,
            gateway: None,
            addresses: vec![],
            tag: "t".into(),
            relay: None,
            at: None,
        }),
        unfinished: false,
    }
}

fn on(record: &mut Record, bot: &str, place: &str) {
    record.bots.insert(
        bot.into(),
        Assignment {
            place: place.into(),
            ..Assignment::default()
        },
    );
}

#[test]
fn a_computer_of_yours_takes_and_gives_back_a_bot_by_its_configuration_and_only_a_set_up_server_takes_it_whole()
 {
    use crate::places::commands_carry::{Route, route};
    let mut r = Record::default();
    r.servers.push(server("server-laptop", false, true));
    r.servers.push(server("server-vps", true, false));
    r.servers.push(server("server-other", true, false));
    // to a lent computer, from here or from the container: its configuration, as at b14a378f
    on(&mut r, "kai", HERE);
    assert_eq!(route(&r, "kai", "server-laptop"), Route::Place);
    on(&mut r, "kai", CONTAINER);
    assert_eq!(route(&r, "kai", "server-laptop"), Route::Place);
    // back from it: its configuration again, never a bring home from a computer that holds no copy
    on(&mut r, "kai", "server-laptop");
    assert_eq!(route(&r, "kai", HERE), Route::Place);
    assert_eq!(route(&r, "kai", CONTAINER), Route::Place);
    // from a lent computer to a set-up server: sent whole
    assert_eq!(route(&r, "kai", "server-vps"), Route::Carry);
    // from a set-up server: home first, then placed here or on the lent computer, or sent to another server
    on(&mut r, "kai", "server-vps");
    assert_eq!(route(&r, "kai", "server-vps"), Route::Stay);
    assert_eq!(route(&r, "kai", HERE), Route::Home("server-vps".into()));
    assert_eq!(
        route(&r, "kai", "server-laptop"),
        Route::Home("server-vps".into())
    );
    assert_eq!(
        route(&r, "kai", "server-other"),
        Route::HomeThenCarry("server-vps".into())
    );
    // a bot with no record works here
    assert_eq!(route(&r, "new", "server-laptop"), Route::Place);
    assert_eq!(route(&r, "new", "server-vps"), Route::Carry);
}

#[test]
fn a_carried_bot_keeps_the_name_of_its_archived_copy_and_its_folders_here() {
    use crate::places::commands_carry::carried;
    // the plugin numbered the archive: that is the name the way home restores
    let named = crate::bots::engine::archived_as(
        &json!({"name": "archived--kai-2", "path": "/x", "was": "kai"}),
        "kai",
    );
    assert_eq!(named, "archived--kai-2");
    for bad in [
        json!({}),
        json!({"name": "kai"}),
        json!({"name": "archived--../x"}),
    ] {
        assert_eq!(
            crate::bots::engine::archived_as(&bad, "kai"),
            "archived--kai"
        );
    }
    let config = "terminal:\n  backend: docker\n  cwd: /home/ana/work\n  docker_volumes: ['/home/ana/site:/project']\n";
    let was = Assignment {
        place: CONTAINER.into(),
        project: Some("/home/ana/site".into()),
        follows_default: true,
        ..Assignment::default()
    };
    let a = carried(&was, config, "server-vps", named.clone());
    assert_eq!(a.place, "server-vps");
    assert_eq!(a.archived.as_deref(), Some("archived--kai-2"));
    assert_eq!(a.project.as_deref(), Some("/home/ana/site"));
    assert_eq!(a.local_cwd.as_deref(), Some("/home/ana/work"));
    assert!(!a.landed);
    // from a lent computer the configuration's folder is that computer's: the one kept from here is the one that comes back
    let was = Assignment {
        place: "server-laptop".into(),
        local_cwd: Some("/home/ana/here".into()),
        ..Assignment::default()
    };
    let config = "terminal:\n  backend: ssh\n  cwd: '~'\n";
    assert_eq!(
        carried(&was, config, "server-vps", named)
            .local_cwd
            .as_deref(),
        Some("/home/ana/here")
    );
    // the record of an earlier build reads as it was
    let old: Record =
        serde_json::from_str(r#"{"version":2,"bots":{"kai":{"place":"server-vps"}}}"#).unwrap();
    assert_eq!(old.bots["kai"].archived, None);
    assert!(!old.bots["kai"].landed);
}

#[test]
fn the_server_gets_no_folder_of_this_computer_and_a_set_up_server_gives_each_bot_a_container() {
    use crate::places::carry::{cwd_of, for_server};
    let config = "model:\n  provider: openrouter\nterminal:\n  backend: docker\n  docker_image: x\n  cwd: /home/ana/work\n  docker_volumes:\n  - /home/ana/site:/project\n  timeout: 60\n";
    let own = for_server(config, true).unwrap();
    for gone in ["/home/ana", "/project", "docker_image: x"] {
        assert!(!own.contains(gone), "{gone} in {own}");
    }
    let read: serde_norway::Value = serde_norway::from_str(&own).unwrap();
    assert_eq!(read["terminal"]["backend"].as_str(), Some("docker"));
    assert_eq!(read["terminal"]["docker_image"].as_str(), Some(IMAGE));
    assert_eq!(read["terminal"]["timeout"].as_u64(), Some(60));
    assert_eq!(read["model"]["provider"].as_str(), Some("openrouter"));
    assert_eq!(cwd_of(&own), None);
    // a joined engine keeps its own way of running bots
    let joined = for_server(
        "terminal:\n  backend: ssh\n  ssh_host: laptop\n  ssh_key: /k\n  cwd: /w\n",
        false,
    )
    .unwrap();
    assert!(!joined.contains("terminal"), "{joined}");
    // settings that are not a mapping are not sent as they are
    assert_eq!(for_server("- a\n- b\n", true), None);
    assert_eq!(for_server("terminal: 3\n", true), None);
    assert!(for_server("", true).unwrap().contains("docker"));
    // and the tar carries the server's copy, checked by the manifest
    let d = tempfile::tempdir().unwrap();
    profile(d.path());
    std::fs::write(d.path().join("config.yaml"), config).unwrap();
    let tar = crate::places::carry::profile_tar_with(d.path(), b"", Some(own.as_bytes())).unwrap();
    let mut a = tar::Archive::new(&tar[..]);
    let mut seen = String::new();
    let mut manifest = String::new();
    for e in a.entries().unwrap() {
        let mut e = e.unwrap();
        let p = e.path().unwrap().to_string_lossy().into_owned();
        if p == "config.yaml" {
            std::io::Read::read_to_string(&mut e, &mut seen).unwrap();
        } else if p == ".boopis-manifest" {
            std::io::Read::read_to_string(&mut e, &mut manifest).unwrap();
        }
    }
    assert_eq!(seen, own);
    let sha = hex::encode(<sha2::Sha256 as sha2::Digest>::digest(own.as_bytes()));
    assert!(
        manifest.contains(&format!("{sha}  config.yaml")),
        "{manifest}"
    );
}

#[test]
fn only_the_providers_the_configuration_names_send_their_keys() {
    use crate::places::carry::providers_of;
    let config = "model:\n  provider: openrouter\n  default: anthropic/claude-sonnet-4\nfallback_providers:\n- provider: xai\n  model: grok-4\n- deepseek\nauxiliary:\n  vision:\n    provider: gemini\n# openai is in a comment\nplugins:\n  entries:\n    boopis:\n      settings:\n        ladder:\n          tiers:\n          - name: low\n            model: mistral/small\n";
    let got: Vec<String> = providers_of(config).into_iter().collect();
    assert_eq!(got, ["deepseek", "gemini", "mistral", "openrouter", "xai"]);
    // a slug that holds a provider's name is not that provider
    let slug = "model:\n  provider: openrouter\n  default: anthropic/claude-sonnet-4\n";
    let got = providers_of(slug);
    assert!(!got.contains("anthropic"), "{got:?}");
    assert!(providers_of("not: [yaml").is_empty());
}

#[tokio::test]
async fn a_move_waits_for_the_conversation_to_end_and_refuses_when_it_cannot_tell() {
    use crate::places::commands_carry::{running_in, wait_quiet};
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::Duration;
    let asked = AtomicU32::new(0);
    let busy_twice = || {
        let n = asked.fetch_add(1, Ordering::SeqCst);
        async move { Ok(n < 2) }
    };
    wait_quiet(
        busy_twice,
        Duration::from_millis(50),
        Duration::from_millis(1),
    )
    .await
    .unwrap();
    assert_eq!(asked.load(Ordering::SeqCst), 3);
    let always = || async { Ok(true) };
    let e = wait_quiet(always, Duration::from_millis(3), Duration::from_millis(1))
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.places.refused");
    let cannot = || async { Err(crate::error::Error::Unavailable("down".into())) };
    assert!(
        wait_quiet(cannot, Duration::from_secs(1), Duration::from_millis(1))
            .await
            .is_err()
    );
    // `session.active_list`: a turn working, waiting on a question or starting is under way
    let rows = |statuses: &[&str]| json!({"sessions": statuses.iter().map(|s| json!({"id": "a", "status": s})).collect::<Vec<_>>()});
    assert_eq!(running_in(&rows(&["idle", "working"])), Some(true));
    assert_eq!(running_in(&rows(&["waiting"])), Some(true));
    assert_eq!(running_in(&rows(&["starting"])), Some(true));
    assert_eq!(running_in(&rows(&["idle", "idle"])), Some(false));
    assert_eq!(running_in(&rows(&[])), Some(false));
    // a row that does not say, or says something else, cannot tell: the move refuses
    assert_eq!(running_in(&json!({"sessions": [{"id": "a"}]})), None);
    assert_eq!(
        running_in(&json!({"sessions": [{"id": "a", "running": true}]})),
        None
    );
    assert_eq!(running_in(&rows(&["idle", "reaped"])), None);
    assert_eq!(running_in(&json!({"error": "x"})), None);
}

#[tokio::test]
async fn a_bot_restored_here_is_not_restored_again_when_a_later_step_failed() {
    use crate::places::commands_carry::restore_once;
    let d = tempfile::tempdir().unwrap();
    let root = d.path();
    Record::update(root, |r| {
        r.bots.insert(
            "kai".into(),
            Assignment {
                place: "server-vps".into(),
                archived: Some("archived--kai-2".into()),
                ..Assignment::default()
            },
        );
        Ok(())
    })
    .unwrap();
    let asked = Mutex::new(Vec::<String>::new());
    let restore = async |n: String| {
        asked.lock().unwrap().push(n);
        Ok(())
    };
    let was = Record::load(root).bots["kai"].clone();
    restore_once(root, "kai", &was, restore).await.unwrap();
    assert_eq!(*asked.lock().unwrap(), ["archived--kai-2"]);
    // the unpack failed after this: the record says it is here, under no archived name
    let now = Record::load(root).bots["kai"].clone();
    assert!(now.landed && now.archived.is_none() && now.place == "server-vps");
    // the next try refreshes and places it, and does not ask for a name that is gone
    let again = async |n: String| -> crate::error::Result<()> { panic!("restored twice: {n}") };
    restore_once(root, "kai", &now, again).await.unwrap();
    // a restore that fails changes nothing
    let fresh = Assignment {
        place: "server-vps".into(),
        ..Assignment::default()
    };
    let refused = async |_: String| Err(crate::error::Error::Unavailable("down".into()));
    Record::update(root, |r| {
        r.bots.insert("mo".into(), fresh.clone());
        Ok(())
    })
    .unwrap();
    assert!(restore_once(root, "mo", &fresh, refused).await.is_err());
    assert!(!Record::load(root).bots["mo"].landed);
}
