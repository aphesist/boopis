//! A bare server's setup, the parts that need no server: the arguments, the script's checksum, the stage lines, the plugin's tar.

use super::*;
use crate::places::setup::{Line, Password, Progress, args, parse, plugin};

const DIR: &str = "/home/adminuser/.boopis-setup.AbC123";
const PASSWORD: &str = "hunter2-correct-horse";

fn password() -> Password {
    Password::take(PASSWORD.to_owned()).unwrap()
}

#[test]
fn the_password_shows_nothing_of_itself() {
    let p = password();
    assert_eq!(format!("{p:?}"), "Password(..)");
    assert!(p.is_in(&format!("x{PASSWORD}y")) && !p.is_in("nothing"));
    assert_eq!(p.scrub(&format!("a {PASSWORD} b")), "a *** b");
    // not a password sudo could read from a line
    for bad in ["", "two\nlines", "nul\0"] {
        assert!(Password::take(bad.to_owned()).is_err());
    }
}

#[test]
fn the_ssh_arguments_pin_the_host_key_and_forward_nothing() {
    let s = Server {
        id: "server-b".into(),
        name: "b".into(),
        host: "h".into(),
        port: 2200,
        user: "deploy".into(),
        key: Key::File { path: "/k".into() },
        folder: "~".into(),
        trusted: vec![],
        seen: vec![],
        tested: None,
        set_up: None,
        paired: None,
        unfinished: false,
    };
    let kh = Path::new("/kh");
    let sha = args::sha256(b"x");
    for a in [
        args::upload_args(&s, kh, DIR, "setup.sh", &sha),
        args::sudo_args(&s, kh, DIR, IMAGE, args::ENGINE_TAG, &sha, &sha, true),
        args::cleanup_args(&s, kh),
    ] {
        let text = a.join(" ");
        for want in [
            "StrictHostKeyChecking=yes",
            "UserKnownHostsFile=/kh",
            "GlobalKnownHostsFile=/dev/null",
            "BatchMode=yes",
            "ClearAllForwardings=yes",
            "-p 2200",
            "-i /k",
            "deploy@h",
            "-T",
            "-a",
            "-x",
            "-F /dev/null",
            "IdentitiesOnly=yes",
        ] {
            assert!(text.contains(want), "{want} in {text}");
        }
        assert!(!text.contains("accept-new") && !text.contains("PasswordAuthentication=yes"));
    }
    let sudo = args::sudo_args(&s, kh, DIR, IMAGE, args::ENGINE_TAG, &sha, &sha, true)
        .last()
        .cloned()
        .unwrap();
    assert!(sudo.starts_with("sudo -S -p '' -k sh -c "), "{sudo}");
    // the script's own checksum is checked again as the administrator, and the user and tag are plain words
    assert!(
        sudo.contains(&args::script_sha256())
            && sudo.contains("--user boopis")
            && sudo.contains("--tag v0.23.2")
            && sudo.contains(&format!("--commit {}", args::ENGINE_COMMIT))
            && sudo.contains("exec setsid -w bash \"$file\" \"$@\" </dev/null"),
        "{sudo}"
    );
    assert!(sudo.contains(&format!("--plugin-sha256 {sha}")));
    assert!(sudo.contains(&format!("--key-sha256 {sha}")));
    assert_eq!(args::ENGINE_COMMIT.len(), 40);
    let up = args::upload_args(&s, kh, DIR, "plugin.tar", &sha)
        .last()
        .cloned()
        .unwrap();
    assert!(
        up.contains("umask 077") && up.contains("sha256sum -c --status -") && up.contains(&sha),
        "{up}"
    );
}

#[test]
fn the_script_s_checksum_is_the_files_and_the_tag_is_the_bundled_engine_s() {
    let file = std::fs::read(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packaging/server/setup.sh"
    ))
    .unwrap();
    assert_eq!(args::script_sha256(), args::sha256(&file));
    assert_eq!(args::script_sha256().len(), 64);
    let build = include_str!("../../../../../../scripts/build-runtime.sh");
    assert!(build.contains(&format!(
        "HERMES_TAG=\"${{HERMES_TAG:-{}}}\"",
        args::ENGINE_TAG
    )));
    // the script must be the one thing the person's sudo runs: no network fetch of a script, no password read
    let text = String::from_utf8(file).unwrap();
    for l in text.lines().filter(|l| !l.trim_start().starts_with('#')) {
        let piped = ["| sh", "| bash"]
            .iter()
            .any(|p| l.contains(p) && !l.contains("| sha"));
        assert!(
            !piped && !l.contains("curl -") && !l.contains("curl http"),
            "{l}"
        );
        assert!(!l.contains("read -s") && !l.contains("sudo -S"), "{l}");
    }
}

#[test]
fn the_script_s_stage_lines_are_read_and_nothing_else_is() {
    let stage = |s: &'static str, done| {
        Some(Line::Stage {
            stage: s,
            done,
            total: 3,
        })
    };
    assert_eq!(
        parse(r#"{"stage":"engine","done":0,"total":3}"#),
        stage("engine", 0)
    );
    assert_eq!(
        parse(r#"{"stage":"boopis","done":1,"total":3}"#),
        stage("boopis", 1)
    );
    assert_eq!(
        parse(r#"{"stage":"docker","done":2,"total":3}"#),
        stage("docker", 2)
    );
    assert_eq!(
        parse(r#"{"stage":"done","done":3,"total":3}"#),
        Some(Line::Done)
    );
    assert_eq!(
        parse(r#"{"stage":"failed","failed":"docker","reason":"docker_install"}"#),
        Some(Line::Failed {
            stage: "docker",
            reason: "docker_install"
        })
    );
    for junk in [
        "",
        "Setting up...",
        r#"{"stage":"engine"}"#,
        r#"{"stage":"engine","done":1,"total":3}"#,
        r#"{"stage":"docker","done":0,"total":3}"#,
        r#"{"stage":"rm -rf","done":0,"total":3}"#,
        r#"{"stage":"engine","done":0,"total":99}"#,
        r#"{"stage":"failed","failed":"engine","reason":"free text from a server"}"#,
        r#"{"stage":"failed","failed":"elsewhere","reason":"service"}"#,
        r#"[{"stage":"done"}]"#,
    ] {
        assert_eq!(parse(junk), None, "{junk}");
    }
    let mut p = Progress::started();
    for l in ["engine:0", "boopis:1", "docker:2"] {
        let (s, d) = l.split_once(':').unwrap();
        p = p.after(&parse(&format!(r#"{{"stage":"{s}","done":{d},"total":3}}"#)).unwrap());
        assert_eq!(
            (p.state, p.stage, p.done),
            (
                "running",
                Some(match s {
                    "engine" => "engine",
                    "boopis" => "boopis",
                    _ => "docker",
                }),
                d.parse().unwrap()
            )
        );
    }
    assert_eq!(p.after(&Line::Done).state, "done");
    assert_eq!(p.after(&Line::Done).done, 3);
}

#[test]
fn an_address_is_a_host_and_maybe_a_port() {
    use crate::places::split_address as split;
    assert_eq!(
        split(" 203.0.113.24 ").unwrap(),
        ("203.0.113.24".to_owned(), None)
    );
    assert_eq!(
        split("box.example.org:2222").unwrap(),
        ("box.example.org".to_owned(), Some(2222))
    );
    for bad in [
        "",
        "-oProxyCommand=x",
        "a b",
        "h:0",
        "h:99999",
        "http://h",
        "h:22:22",
    ] {
        assert!(split(bad).is_err(), "{bad}");
    }
}

#[test]
fn the_plugin_goes_as_the_same_bytes_without_caches_or_tests() {
    let tmp = tempfile::tempdir().unwrap();
    let d = tmp.path();
    std::fs::create_dir_all(d.join("sub").join("__pycache__")).unwrap();
    std::fs::create_dir_all(d.join("tests")).unwrap();
    std::fs::write(d.join("plugin.yaml"), "version: 1\n").unwrap();
    std::fs::write(d.join("sub").join("a.py"), "a\n").unwrap();
    std::fs::write(d.join("sub").join("b.pyc"), "x").unwrap();
    std::fs::write(d.join("tests").join("t.py"), "t\n").unwrap();
    let (one, two) = (plugin::tar_of(d).unwrap(), plugin::tar_of(d).unwrap());
    assert_eq!(one, two);
    let mut names: Vec<String> = tar::Archive::new(one.as_slice())
        .entries()
        .unwrap()
        .map(|e| e.unwrap().path().unwrap().to_string_lossy().into_owned())
        .collect();
    names.sort();
    assert_eq!(names, ["plugin.yaml", "sub", "sub/a.py"]);
}

/// The arguments the app builds, for the e2e to run as they are (`tests/e2e/fixtures/setup_argv.json`): the e2e puts its own
/// sshd's address, user, key and known-hosts file where the sentinels are. Refresh with `HX_UPDATE_FIXTURES=1`.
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
    let sha = "0".repeat(64);
    let built = serde_json::json!({
        "script_sha256": args::script_sha256(),
        "upload": args::upload_args(&s, kh, DIR, "setup.sh", &sha),
        "sudo": args::sudo_args(&s, kh, DIR, IMAGE, args::ENGINE_TAG, &sha, &sha, true),
        "check": crate::places::ssh::check_args(&s, kh),
        "stopped": args::stopped_args(&s, kh),
        "cleanup": args::cleanup_args(&s, kh),
        "mkdir": args::make_dir_args(&s, kh),
        "tickets": crate::places::tunnel::tickets_args(&s, kh),
        "config": crate::places::tunnel::config_args(&s, kh, "approvals.mode", "MARK"),
        "put": args::put_args(&s, kh, &sha),
        "forward": crate::places::tunnel::forward_args(
            &s,
            kh,
            Path::new("/run/gw.sock"),
            &crate::places::tunnel::Gateway { v6: false, port: 65533 },
        ),
    });
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../tests/e2e/fixtures/setup_argv.json"
    );
    let text = serde_json::to_string_pretty(&built).unwrap() + "\n";
    if std::env::var_os("HX_UPDATE_FIXTURES").is_some() {
        std::fs::create_dir_all(std::path::Path::new(path).parent().unwrap()).unwrap();
        std::fs::write(path, &text).unwrap();
    }
    let kept = std::fs::read_to_string(path).unwrap_or_default();
    assert_eq!(
        kept, text,
        "run with HX_UPDATE_FIXTURES=1 to refresh {path}"
    );
}

#[test]
fn the_pinned_key_type_must_still_be_shown() {
    use crate::places::setup::session::still_shown;
    let trusted = parse_scan(&format!("h ssh-ed25519 {ED}\n"));
    assert!(still_shown(&trusted, &format!("h ssh-ed25519 {ED}\n")));
    // the same type with another key, and a scan with no key of that type, are both refused
    assert!(!still_shown(&trusted, &format!("h ssh-ed25519 {OTHER}\n")));
    assert!(!still_shown(
        &trusted,
        "h ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC\n"
    ));
    assert!(!still_shown(&trusted, ""));
    assert!(!still_shown(&[], &format!("h ssh-ed25519 {ED}\n")));
}

#[tokio::test]
async fn what_a_server_prints_is_bounded_per_line_and_in_all() {
    use crate::places::setup::run::bounded_lines;
    let got = Mutex::new(Vec::<String>::new());
    let keep = |l: &str| got.lock().unwrap().push(l.to_owned());
    let long = "x".repeat(100);
    let text = format!("one\n{long}\ntwo\n{long}");
    bounded_lines(text.as_bytes(), 10, 1000, &keep).await;
    // the long lines are dropped whole, the rest read, and a last line with no end is read too
    assert_eq!(*got.lock().unwrap(), ["one", "two"]);
    got.lock().unwrap().clear();
    bounded_lines("a\nb\nc\nd\n".as_bytes(), 10, 4, &keep).await;
    assert_eq!(*got.lock().unwrap(), ["a", "b"]);
}
