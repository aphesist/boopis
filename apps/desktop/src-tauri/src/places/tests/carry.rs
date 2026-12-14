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
