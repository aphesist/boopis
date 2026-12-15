//! The look at the user's own `agy` and the launcher that keeps every key away from it (ADR-0071). The launcher is run for
//! real, against a stand-in `agy` that prints the environment it got.

use std::collections::HashMap;
use std::path::Path;

use super::*;
use crate::providers::{ProviderStatus, catalogue};
use crate::secrets::refs::SecretRef;

fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect()
}

#[test]
fn says_each_state_with_the_command_that_fixes_it() {
    let missing = assess(false, None, None);
    assert_eq!(missing.state, State::NotInstalled);
    assert!(missing.detail.contains(INSTALL_COMMAND) && missing.detail.contains(LOGIN_COMMAND));
    assert!(!missing.usable());

    let old = assess(true, Some("agy 1.2.9"), Some(true));
    assert_eq!(old.state, State::OldVersion);
    assert_eq!(old.version.as_deref(), Some("1.2.9"));
    assert!(old.detail.contains("1.2.10") && old.detail.contains(INSTALL_COMMAND));

    let unreadable = assess(true, Some("no version here"), Some(true));
    assert_eq!(
        unreadable.state,
        State::OldVersion,
        "an unreadable version fails closed"
    );

    let out = assess(true, Some("1.2.11"), Some(false));
    assert_eq!(out.state, State::SignedOut);
    assert!(
        out.detail
            .starts_with("agy 1.2.11 is installed but not signed in")
            && out.detail.contains("`agy login`")
    );

    let no_answer = assess(true, Some("1.2.11"), None);
    assert_eq!(
        no_answer.state,
        State::SignedOut,
        "a status check that did not answer is not a sign-in"
    );

    let ok = assess(true, Some("agy 1.2.11 (abc1234)\n"), Some(true));
    assert_eq!(ok.state, State::SignedIn);
    assert!(ok.usable());
    assert_eq!(ok.detail, "agy 1.2.11 is signed in.");
}

#[test]
fn the_way_s_state_is_google_s_and_never_an_error() {
    let s = provider_state(&assess(true, Some("1.2.11"), Some(true)));
    assert!(s.is_consistent());
    assert_eq!(
        (s.provider.as_str(), s.way.as_str(), s.status),
        ("google", WAY, ProviderStatus::Connected)
    );
    let s = provider_state(&assess(false, None, None));
    assert!(s.is_consistent() && s.status == ProviderStatus::SignedOut);
    assert!(s.detail.unwrap().contains(INSTALL_COMMAND));
    let (entry, way) = catalogue().way(WAY).expect("the way is in the catalogue");
    assert_eq!(entry.id, PROVIDER);
    assert_eq!(way.engine.as_deref(), Some(PROVIDER_ID));
    assert_eq!(
        way.signin.as_ref().map(|s| s.flow.as_str()),
        Some("cli_drive")
    );
    assert_eq!(offered(), !cfg!(windows));
}

#[cfg(unix)]
fn program(dir: &Path, name: &str, body: &str) -> std::path::PathBuf {
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(dir).unwrap();
    let p = dir.join(name);
    std::fs::write(&p, body).unwrap();
    std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
    p
}

#[cfg(unix)]
#[test]
fn finds_agy_on_path_then_where_google_s_installer_puts_it() {
    let tmp = tempfile::tempdir().unwrap();
    let on_path = program(&tmp.path().join("bin"), "agy", "#!/bin/sh\n");
    let home = tmp.path().join("home");
    let local = program(&home.join(".local/bin"), "agy", "#!/bin/sh\n");
    let path = format!("relative/bin:{}", tmp.path().join("bin").display());
    assert_eq!(
        resolve(&env(&[("PATH", &path), ("HOME", home.to_str().unwrap())])),
        Some(on_path)
    );
    assert_eq!(
        resolve(&env(&[
            ("PATH", "/nowhere"),
            ("HOME", home.to_str().unwrap())
        ])),
        Some(local)
    );
    assert_eq!(
        resolve(&env(&[("PATH", "/nowhere"), ("HOME", "home")])),
        None,
        "a relative HOME gives none"
    );
    assert_eq!(resolve(&env(&[])), None);
}

#[test]
fn the_look_and_the_launcher_pass_the_same_variables_and_no_key() {
    let got = child_env_from(
        [
            ("PATH", "/usr/bin"),
            ("HOME", "/home/a"),
            ("LC_ALL", "C.UTF-8"),
            ("XDG_RUNTIME_DIR", "/run/user/1000"),
            ("DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus"),
            ("GOOGLE_API_KEY", "k"),
            ("GEMINI_API_KEY", "k"),
            ("HERMES_HOME", "/h"),
            (COMMAND_VAR, "/x"),
        ]
        .map(|(k, v)| (k.to_owned(), v.to_owned())),
    );
    let mut names: Vec<&str> = got.keys().map(String::as_str).collect();
    names.sort_unstable();
    assert_eq!(
        names,
        [
            "DBUS_SESSION_BUS_ADDRESS",
            "HOME",
            "LC_ALL",
            "PATH",
            "XDG_RUNTIME_DIR"
        ]
    );
    let script = launcher_script();
    assert!(
        !script.contains("@NAMES@") && !script.contains("@PREFIXES@"),
        "every placeholder is filled"
    );
    for want in ["PATH | HOME", "DBUS_SESSION_BUS_ADDRESS", "XDG_* | LC_*"] {
        assert!(script.contains(want), "{want}");
    }
    assert!(!script.contains("HERMES_*") && !script.contains("UV_*"));
}

#[test]
fn every_engine_gets_the_launcher_and_boopis_s_settings() {
    let home = Path::new("/data/engine");
    let vars = engine_vars(home);
    assert_eq!(
        vars[0],
        (
            COMMAND_VAR.to_owned(),
            "/data/engine/boopis/bin/agy-launch".to_owned()
        )
    );
    let rest: Vec<(&str, &str)> = vars[1..]
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    assert_eq!(
        rest,
        [
            ("ANTIGRAVITY_AGY_PREWARM", "1"),
            ("ANTIGRAVITY_AGY_PREWARM_TTL", "60"),
            ("ANTIGRAVITY_AGY_CLEANUP", "off")
        ]
    );
}

#[cfg(unix)]
#[test]
fn places_the_launcher_once_and_replaces_an_edited_one() {
    use std::os::unix::fs::PermissionsExt;
    let tmp = tempfile::tempdir().unwrap();
    assert!(place_launcher(tmp.path()).unwrap());
    let at = launcher_path(tmp.path());
    assert_eq!(
        std::fs::metadata(&at).unwrap().permissions().mode() & 0o777,
        0o755
    );
    assert!(
        !place_launcher(tmp.path()).unwrap(),
        "the same text is left alone"
    );
    std::fs::write(&at, "#!/bin/sh\nexec agy \"$@\"\n").unwrap();
    assert!(place_launcher(tmp.path()).unwrap(), "an edit is replaced");
    assert_eq!(std::fs::read_to_string(&at).unwrap(), launcher_script());
}

/// Every variable a saved key can travel in: each key way's own variables and the reference the host binds it to, the host's
/// channel tokens, and what else names a credential or the engine.
fn secret_names() -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for (_, w) in catalogue().ways() {
        if let Some(k) = &w.key {
            names.extend(k.vars.iter().cloned());
        }
        if let Some(r) = w.secret_ref().and_then(|r| SecretRef::parse(&r).ok()) {
            names.push(r.env_name());
        }
    }
    names.extend(
        [
            crate::secrets::channel::TOKEN_ENV,
            "BOOPIS_HOST_OPS_TOKEN",
            "HERMES_HOME",
            COMMAND_VAR,
            "GOOGLE_APPLICATION_CREDENTIALS",
            "AGY_ADC_AUTH",
            "GITHUB_TOKEN",
            "AWS_SECRET_ACCESS_KEY",
        ]
        .map(str::to_owned),
    );
    names.sort();
    names.dedup();
    names
}

#[cfg(unix)]
struct Ran {
    code: Option<i32>,
    out: String,
    err: String,
}

#[cfg(unix)]
fn run_launcher(launcher: &Path, vars: &[(String, String)], args: &[&str]) -> Ran {
    let out = std::process::Command::new(launcher)
        .args(args)
        .env_clear()
        .envs(vars.iter().map(|(k, v)| (k, v)))
        .output()
        .unwrap();
    Ran {
        code: out.status.code(),
        out: String::from_utf8_lossy(&out.stdout).into_owned(),
        err: String::from_utf8_lossy(&out.stderr).into_owned(),
    }
}

/// The stand-in: it prints each variable it got as `ENV <name>`, its value, then each argument in brackets, and exits 3.
#[cfg(unix)]
const STAND_IN: &str = "#!/bin/sh\nfor k in $(awk 'BEGIN { for (k in ENVIRON) print k }'); do echo \"ENV $k\"; done\n/usr/bin/env\nfor a in \"$@\"; do echo \"[$a]\"; done\nexit 3\n";

#[cfg(unix)]
#[test]
fn the_launcher_runs_agy_with_no_saved_key_and_the_arguments_untouched() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().join("home");
    std::fs::create_dir_all(&home).unwrap();
    assert!(place_launcher(&home).unwrap());
    let bin = tmp.path().join("bin");
    program(&bin, "agy", STAND_IN);
    let mut vars: Vec<(String, String)> = vec![
        ("PATH".into(), format!("{}:/usr/bin:/bin", bin.display())),
        ("HOME".into(), home.display().to_string()),
        ("LANG".into(), "C.UTF-8".into()),
        ("LC_ALL".into(), "C.UTF-8".into()),
        ("XDG_RUNTIME_DIR".into(), "/run/user/1000".into()),
        (
            "DBUS_SESSION_BUS_ADDRESS".into(),
            "unix:path=/run/user/1000/bus".into(),
        ),
        ("HTTPS_PROXY".into(), "http://proxy.local:3128".into()),
    ];
    let secrets = secret_names();
    assert!(
        secrets.iter().any(|n| n == "GOOGLE_API_KEY")
            && secrets.iter().any(|n| n.starts_with("BOOPIS_PROVIDER_"))
    );
    vars.extend(secrets.iter().map(|n| (n.clone(), format!("leaked-{n}"))));
    let args = [
        "--input-format",
        "stream-json",
        "--model",
        "gemini-4-neon-high",
        "two words",
        "A=B",
        "-p=/quota",
        "",
    ];
    let ran = run_launcher(&super::launcher_path(&home), &vars, &args);
    assert_eq!(
        ran.code,
        Some(3),
        "agy's own exit code comes back: {}",
        ran.err
    );
    assert!(
        !ran.out.contains("leaked-"),
        "a saved key reached agy:\n{}",
        ran.out
    );
    for n in &secrets {
        assert!(
            !ran.out.lines().any(|l| l == format!("ENV {n}")),
            "{n} reached agy"
        );
    }
    for n in [
        "PATH",
        "HOME",
        "LANG",
        "LC_ALL",
        "XDG_RUNTIME_DIR",
        "DBUS_SESSION_BUS_ADDRESS",
        "HTTPS_PROXY",
    ] {
        assert!(
            ran.out.lines().any(|l| l == format!("ENV {n}")),
            "{n} did not reach agy:\n{}",
            ran.out
        );
    }
    // what the shell itself adds is all that is not on the list; gawk lists AWKPATH and AWKLIBPATH in ENVIRON though they
    // are not in the environment, and the stand-in reads its names through awk
    for l in ran.out.lines().filter_map(|l| l.strip_prefix("ENV ")) {
        assert!(
            crate::hermes::cli::passes_isolated(l)
                || matches!(
                    l,
                    "PWD" | "SHLVL" | "_" | "OLDPWD" | "AWKPATH" | "AWKLIBPATH"
                ),
            "{l} reached agy"
        );
    }
    let got: Vec<&str> = ran.out.lines().filter(|l| l.starts_with('[')).collect();
    let want: Vec<String> = args.iter().map(|a| format!("[{a}]")).collect();
    assert_eq!(got, want);
}

#[cfg(unix)]
#[test]
fn the_launcher_finds_agy_where_google_s_installer_puts_it_and_stops_when_there_is_none() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().join("home");
    std::fs::create_dir_all(&home).unwrap();
    place_launcher(&home).unwrap();
    let launcher = launcher_path(&home);
    let base = |path: &str| -> Vec<(String, String)> {
        vec![
            ("PATH".into(), path.to_owned()),
            ("HOME".into(), home.display().to_string()),
            ("GOOGLE_API_KEY".into(), "leaked-key".into()),
        ]
    };
    let none = run_launcher(&launcher, &base("/usr/bin:/bin"), &["--version"]);
    assert_eq!(none.code, Some(127));
    assert!(
        none.err
            .contains("boopis found no agy program on this computer"),
        "{}",
        none.err
    );
    assert!(none.out.is_empty());
    // the plugin reads a run's last words to tell a sign-in problem; this one must not read as one
    let lower = none.err.to_lowercase();
    for word in [
        "not logged",
        "not signed",
        "sign in",
        "log in",
        "login",
        "unauthenticated",
        "authentication",
        "quota",
    ] {
        assert!(!lower.contains(word), "{word}");
    }
    program(&home.join(".local/bin"), "agy", STAND_IN);
    let found = run_launcher(&launcher, &base("/usr/bin:/bin"), &["--version"]);
    assert_eq!(found.code, Some(3), "{}", found.err);
    assert!(found.out.contains("[--version]") && !found.out.contains("leaked-"));
}

/// The real program's shapes (15 December 2026): `agy --version` prints a bare `1.5.31`; `agy login --status` prints the
/// account's address and exits 0 when signed in. Here the address is a made-up one.
#[cfg(unix)]
const REAL_SHAPES: &str = "#!/bin/sh\ncase \"$1\" in\n  --version) echo 1.5.31 ;;\n  login) echo 'Signed in as someone@account.example (Google OAuth).'; echo 'someone@account.example' >&2; exit \"${AGY_STATUS:-0}\" ;;\n  *) exit 2 ;;\nesac\n";

#[cfg(unix)]
#[tokio::test(flavor = "current_thread")]
async fn the_sign_in_line_and_its_address_reach_nothing_the_ui_reads() {
    // no log is captured here: a test that installs a subscriber changes which events other tests' subscribers see; the look
    // logs only a program's path and arguments, and only when it did not answer (`claude::run`)
    let tmp = tempfile::tempdir().unwrap();
    let bin = tmp.path().join("bin");
    program(&bin, "agy", REAL_SHAPES);
    let path = bin.display().to_string();
    let home = tmp.path().display().to_string();
    for (status, want) in [("0", State::SignedIn), ("1", State::SignedOut)] {
        let look = SystemAgy::with_env(env(&[
            ("PATH", &path),
            ("HOME", &home),
            ("AGY_STATUS", status),
        ]));
        let probe = look.probe().await;
        assert_eq!(probe.state, want, "only the exit code decides");
        assert_eq!(
            probe.version.as_deref(),
            Some("1.5.31"),
            "a bare version is read"
        );
        let state = provider_state(&probe);
        let shown = format!(
            "{}{}{probe:?}{state:?}",
            serde_json::to_string(&state).unwrap(),
            serde_json::to_string(&probe).unwrap(),
        );
        for leak in ["account.example", "Signed in as", "Google OAuth"] {
            assert!(!shown.contains(leak), "{leak} reached the state: {shown}");
        }
    }
}

#[test]
fn reads_the_owner_s_agy_models_and_skips_what_is_not_a_model_line() {
    let ids = parse_models(OWNER_S_MODELS);
    assert_eq!(ids.len(), 20);
    assert_eq!(
        (ids[0].as_str(), ids[19].as_str()),
        ("gemini-4-neon-high", "claude-sonnet-5-5-high")
    );
    let noisy = format!(
        "Fetching available models...\n\nID  NAME\n{OWNER_S_MODELS}lonely-id\nNot An Id  x\n"
    );
    assert_eq!(
        parse_models(&noisy),
        ids,
        "a header, a notice or an id with no name is skipped"
    );
    assert_eq!(
        parse_models("gemini-4-neon-high\tGemini 4 Neon (High)\n"),
        ["gemini-4-neon-high"],
        "a tab works too"
    );
    // the frontier list knows these ids by family, whatever their effort; the orchestrators carry no version and are not frontier
    let f = |id: &str| crate::frontier::family_of(PROVIDER_ID, id);
    assert_eq!(
        f("gemini-4-hydrogen-medium").as_deref(),
        Some("gemini-hydrogen")
    );
    assert_eq!(f("gemini-4-neon-xhigh").as_deref(), Some("gemini-neon"));
    assert!(crate::frontier::is_heavy(
        PROVIDER_ID,
        "gemini-4-carbon-medium"
    ));
    for id in [
        "gemini-pro-orchestrator-neon",
        "gemini-pro-orchestrator",
        "gemini-pro-orchestrator-argon",
    ] {
        assert!(!crate::frontier::is_frontier(PROVIDER_ID, id), "{id}");
    }
    assert!(
        crate::frontier::is_frontier(PROVIDER_ID, "claude-opus-5-5-high"),
        "frontier by name, kept off the ladder by setup"
    );
}
