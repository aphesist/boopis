//! A bare server's setup, the parts that need no server: the arguments, the script's checksum, the stage lines, the plugin's tar.

use super::*;
use crate::places::setup::{Line, Password, Progress, args, parse, plugin};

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
    };
    let kh = Path::new("/kh");
    let sha = args::sha256(b"x");
    for a in [
        args::upload_args(&s, kh, "setup.sh", &sha),
        args::sudo_args(&s, kh, IMAGE, args::ENGINE_TAG, &sha),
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
        ] {
            assert!(text.contains(want), "{want} in {text}");
        }
        assert!(!text.contains("accept-new") && !text.contains("PasswordAuthentication=yes"));
    }
    let sudo = args::sudo_args(&s, kh, IMAGE, args::ENGINE_TAG, &sha)
        .last()
        .cloned()
        .unwrap();
    assert!(sudo.starts_with("sudo -S -p '' -k sh -c "), "{sudo}");
    // the script's own checksum is checked again as the administrator, and the user and tag are plain words
    assert!(
        sudo.contains(&args::script_sha256())
            && sudo.contains("--user deploy")
            && sudo.contains("--tag v0.23.2"),
        "{sudo}"
    );
    assert!(sudo.contains(&format!("--plugin-sha256 {sha}")));
    let up = args::upload_args(&s, kh, "plugin.tar", &sha)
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
