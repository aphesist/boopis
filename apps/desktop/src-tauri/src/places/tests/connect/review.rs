//! The review of the one flow (15 December 2026): the login's key let go, a failed join taken off, an unfinished server, two
//! installs on one engine.

use super::*;

/// The calls run as `user`, by their last word but one (`user@host`).
fn as_user(calls: &[(Vec<String>, Vec<u8>)], user: &str) -> Vec<String> {
    calls
        .iter()
        .filter(|(a, _)| a.len() >= 2 && a[a.len() - 2].starts_with(&format!("{user}@")))
        .map(|(a, _)| a.last().unwrap().clone())
        .collect()
}

#[tokio::test]
async fn the_administrator_s_login_keeps_no_key_of_boopis_after_the_setup_or_the_join() {
    // boopis's own engine, set up through root: once the service user gets in, root's authorized_keys lets boopis's key go
    let r = rig("none", true);
    let v = r
        .places
        .connect_server(&r.root, "box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    done(&r, &id).await;
    let s = Record::load(&r.root).servers[0].clone();
    assert_eq!(s.user, "boopis");
    assert_eq!(
        s.set_up.as_ref().unwrap().login_user,
        None,
        "nothing is left to undo through root"
    );
    let root_ran = as_user(&r.script.calls(), "root");
    assert!(
        root_ran.last().is_some_and(|c| c.contains("grep -vxF")),
        "root's key is revoked last: {root_ran:?}"
    );
    // removing it later does not try root, which boopis can no longer reach
    let n = r.script.calls().len();
    assert!(r.places.forget(&r.root, &id).await.unwrap(), "it answered");
    assert!(as_user(&r.script.calls()[n..], "root").is_empty());
    // a joined engine under kai, logged in as ana: ana keeps no key of boopis's either
    let r = rig("engine kai", true);
    let pass = Some(Password::take(SECRET.to_owned()).unwrap());
    let v = r
        .places
        .connect_server(&r.root, "ana@box", pass, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    done(&r, v["id"].as_str().unwrap()).await;
    let ana = as_user(&r.script.calls(), "ana");
    assert!(
        ana.last().is_some_and(|c| c.contains("grep -vxF")),
        "{ana:?}"
    );
    // the engine's own user logged in: its key is the one boopis uses, and stays
    let r = rig("engine kai", true);
    let v = r
        .places
        .connect_server(&r.root, "kai@box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    done(&r, v["id"].as_str().unwrap()).await;
    assert!(
        !as_user(&r.script.calls(), "kai")
            .iter()
            .any(|c| c.contains("grep -vxF")),
        "the engine's user keeps boopis's key"
    );
}

#[tokio::test]
async fn a_join_whose_approvals_check_fails_is_taken_off_and_the_server_is_not_a_place() {
    let r = rig("engine kai", true);
    *r.script.mode.lock().unwrap() = "\"off\"".to_owned();
    let pass = Some(Password::take(SECRET.to_owned()).unwrap());
    let v = r
        .places
        .connect_server(&r.root, "ana@box", pass, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    done(&r, &id).await;
    assert_eq!(r.places.setup_progress(&id)["state"], "failed");
    let s = Record::load(&r.root).servers[0].clone();
    assert!(s.set_up.is_none(), "not recorded as set up");
    assert!(s.unfinished);
    // what the join put on the person's engine came off, and the key it authorized for kai
    let kai = as_user(&r.script.calls(), "kai");
    let put = kai
        .iter()
        .position(|c| c.contains("plugins enable boopis"))
        .unwrap();
    let after = kai[put..].join("\n");
    assert!(after.contains("plugins disable boopis"), "{after}");
    assert!(after.contains("grep -vxF"), "{after}");
    assert!(!after.contains(".boopis-joins\\\";"), "no mark was left");
    // not offered anywhere, and listed so it can be removed
    let list = r.places.list(&r.root).await;
    let row = list.iter().find(|p| p["id"] == id.as_str()).unwrap();
    assert_eq!(row["state"], "unfinished");
    assert!(!crate::places::view::usable("unfinished"));
    assert!(!crate::places::view::offerable(row));
    assert_eq!(
        r.places.ready_for(&r.root, &id).await.unwrap_err().code(),
        "hx.places.refused"
    );
    // a set-up server's events say it failed, never ok
    assert!(
        !r.events
            .lock()
            .unwrap()
            .iter()
            .any(|e| e == &format!("{id} ok"))
    );
}

#[tokio::test]
async fn a_server_whose_first_login_stopped_is_listed_unfinished_and_removing_it_takes_the_key_off()
{
    let r = rig("none", true);
    *r.script.refuse.lock().unwrap() = Some("Permission denied (publickey).".to_owned());
    let v = r
        .places
        .connect_server(&r.root, "box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    assert_eq!(v["step"], "password");
    let id = v["id"].as_str().unwrap().to_owned();
    let list = r.places.list(&r.root).await;
    let row = list.iter().find(|p| p["id"] == id.as_str()).unwrap();
    assert_eq!(row["state"], "unfinished");
    assert_eq!(row["unfinished"], true);
    assert!(r.places.ready_for(&r.root, &id).await.is_err());
    // the first login may have put boopis's key there: removing it takes it off, as root
    *r.ssh.login.lock().unwrap() = Ok(());
    let n = r.script.calls().len();
    assert!(r.places.forget(&r.root, &id).await.unwrap());
    let root_ran = as_user(&r.script.calls()[n..], "root");
    assert!(
        root_ran.iter().any(|c| c.contains("grep -vxF")),
        "{root_ran:?}"
    );
    assert!(Record::load(&r.root).servers.is_empty());
}

#[cfg(unix)]
#[test]
fn leaving_an_engine_another_install_joined_keeps_its_plugin_and_the_last_puts_the_engine_s_wait_back()
 {
    use crate::places::connect::undo::{join_tag, mark_join, restore};
    let d = tempfile::tempdir().unwrap();
    let home = d.path();
    let bin = home.join(".local/bin");
    std::fs::create_dir_all(&bin).unwrap();
    let log = home.join("hermes.log");
    std::fs::write(
        bin.join("hermes"),
        format!("#!/bin/sh\necho \"$*\" >> '{}'\n", log.display()),
    )
    .unwrap();
    let mut perm = std::fs::metadata(bin.join("hermes")).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut perm, 0o755);
    std::fs::set_permissions(bin.join("hermes"), perm).unwrap();
    let plugin = home.join(".hermes/plugins/boopis");
    std::fs::create_dir_all(&plugin).unwrap();
    let sh = |script: &str| {
        let out = std::process::Command::new("sh")
            .arg("-c")
            .arg(script)
            .env("HOME", home)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    let (a, b) = (
        join_tag("ssh-ed25519 AAAA one"),
        join_tag("ssh-ed25519 AAAA two"),
    );
    assert_ne!(a, b);
    assert!(a.len() == 16 && a.chars().all(|c| c.is_ascii_hexdigit()));
    // the first install keeps the engine's own wait (450); the second read boopis's hold and keeps nothing over it
    sh(&mark_join(Some("450"), &a));
    sh(&mark_join(Some("31536000"), &b));
    sh(&restore(Some("450"), &a));
    assert!(plugin.is_dir(), "the other install's plugin stays");
    assert!(
        !std::fs::read_to_string(&log)
            .unwrap_or_default()
            .contains("disable")
    );
    sh(&restore(Some("31536000"), &b));
    assert!(!plugin.exists(), "the last to leave takes it off");
    let said = std::fs::read_to_string(&log).unwrap();
    assert!(said.contains("plugins disable boopis"), "{said}");
    assert!(said.contains("config set approvals.timeout 450"), "{said}");
    assert!(!home.join(".hermes/plugins/.boopis-joins").exists());
    // an engine joined before marks existed: the one install there takes it off as before
    std::fs::create_dir_all(&plugin).unwrap();
    sh(&restore(None, &a));
    assert!(!plugin.exists());
    assert!(
        std::fs::read_to_string(&log)
            .unwrap()
            .contains("approvals.timeout 300")
    );
}

#[tokio::test]
async fn a_key_that_could_not_be_taken_off_the_login_is_kept_in_the_record_to_try_again() {
    let r = rig("none", true);
    *r.script.stuck.lock().unwrap() = true;
    let v = r
        .places
        .connect_server(&r.root, "box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    done(&r, v["id"].as_str().unwrap()).await;
    let s = Record::load(&r.root).servers[0].clone();
    assert_eq!(s.set_up.unwrap().login_user.as_deref(), Some("root"));
}

#[cfg(unix)]
#[test]
fn taking_a_key_out_never_empties_the_file_and_a_failure_says_so() {
    use crate::places::connect::scripts::revoke;
    const KEY: &str = "ssh-ed25519 AAAAboopis boopis";
    const PERSON: &str = "ssh-ed25519 AAAAperson person@laptop";
    let run = |broken: Option<&str>| {
        let home = tempfile::tempdir().unwrap();
        let ssh = home.path().join(".ssh");
        std::fs::create_dir_all(&ssh).unwrap();
        let file = ssh.join("authorized_keys");
        std::fs::write(&file, format!("{PERSON}\n{KEY}\n")).unwrap();
        let mut perm = std::fs::metadata(&file).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut perm, 0o640);
        std::fs::set_permissions(&file, perm).unwrap();
        let bin = home.path().join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        if let Some(tool) = broken {
            // the tool fails as on a full disk
            let fake = bin.join(tool);
            std::fs::write(&fake, "#!/bin/sh\nexit 2\n").unwrap();
            let mut p = std::fs::metadata(&fake).unwrap().permissions();
            std::os::unix::fs::PermissionsExt::set_mode(&mut p, 0o755);
            std::fs::set_permissions(&fake, p).unwrap();
        }
        let path = format!(
            "{}:{}",
            bin.display(),
            std::env::var("PATH").unwrap_or_default()
        );
        let out = std::process::Command::new("sh")
            .arg("-c")
            .arg(revoke(KEY))
            .env("HOME", home.path())
            .env("PATH", path)
            .output()
            .unwrap();
        let after = std::fs::read_to_string(&file).unwrap();
        let mode = std::os::unix::fs::PermissionsExt::mode(
            &std::fs::metadata(&file).unwrap().permissions(),
        ) & 0o777;
        let left = std::fs::read_dir(&ssh).unwrap().count();
        (out.status.code(), after, mode, left)
    };
    assert_eq!(run(None), (Some(0), format!("{PERSON}\n"), 0o640, 1));
    for tool in ["mktemp", "grep", "mv"] {
        let (code, after, _, left) = run(Some(tool));
        assert_eq!(code, Some(1), "{tool} failing is a failure");
        assert_eq!(
            after,
            format!("{PERSON}\n{KEY}\n"),
            "{tool}: the file is whole"
        );
        assert_eq!(left, 1, "{tool}: no temporary file is left");
    }
}

#[tokio::test]
async fn a_copy_left_on_the_server_says_whether_it_was_taken_away_and_a_set_up_server_is_never_a_shell_place()
 {
    let r = rig("engine kai", true);
    let v = r
        .places
        .connect_server(&r.root, "kai@box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    done(&r, &id).await;
    assert!(r.places.drop_sent(&r.root, &id, "iris", true).await);
    let said = r.script.calls().last().unwrap().0.last().unwrap().clone();
    assert!(said.contains("profiles/iris"), "{said}");
    *r.script.down.lock().unwrap() = true;
    assert!(
        !r.places.drop_sent(&r.root, &id, "iris", true).await,
        "not taken away"
    );
    assert!(
        !r.places
            .drop_sent(&r.root, "server-none", "iris", true)
            .await
    );
    // a new bot never gets a shell as the engine's user on a server whose engine runs bots
    let mut s = Record::load(&r.root).servers[0].clone();
    s.tested = Some(Tested {
        ok: true,
        reason: None,
        at: "2026-12-15T00:00:00Z".into(),
    });
    assert_eq!(s.state(), "ok");
    assert!(!s.takes_bots(), "set up");
    s.set_up = None;
    assert!(s.takes_bots(), "a tools-only server");
    s.unfinished = true;
    assert!(!s.takes_bots(), "unfinished");
}
