//! The one flow for every server: the address, the key pinned on first use, the login with the person's own keys first, the
//! password only after a refusal and nowhere but the input, a joined engine or a set-up one, and the undo on removal.

use std::sync::Mutex;
use std::time::Duration;

use super::*;
use crate::places::connect::login::{PasswordLogin, Refusal};
use crate::places::connect::{Address, Plan, parse_address};
use crate::places::setup::run::{Exit, OnLine};
use crate::places::setup::{Password, Remote};

const SECRET: &str = "s3cret-horse-battery";

/// `ssh` scripted by what the command says, every call kept.
struct Script {
    calls: Mutex<Vec<(Vec<String>, Vec<u8>)>>,
    /// what the first login answers: `None` is a success, `Some` the stderr of a refusal
    refuse: Mutex<Option<String>>,
    /// what the detection prints
    detect: Mutex<String>,
    /// `approvals.timeout` as the engine says it
    timeout: &'static str,
    /// the engine's user cannot be logged in with boopis's key
    down: Mutex<bool>,
    ssh: Arc<FakeSsh>,
}

impl Script {
    fn new(ssh: Arc<FakeSsh>, detect: &str) -> Arc<Self> {
        Arc::new(Self {
            calls: Mutex::default(),
            refuse: Mutex::default(),
            detect: Mutex::new(detect.to_owned()),
            timeout: "300",
            down: Mutex::default(),
            ssh,
        })
    }
    fn calls(&self) -> Vec<(Vec<String>, Vec<u8>)> {
        self.calls.lock().unwrap().clone()
    }
}

#[async_trait]
impl Remote for Script {
    async fn run(
        &self,
        args: &[String],
        input: &[u8],
        _: Duration,
        on_line: OnLine<'_>,
    ) -> std::result::Result<Exit, String> {
        self.calls
            .lock()
            .unwrap()
            .push((args.to_vec(), input.to_vec()));
        let last = args.last().cloned().unwrap_or_default();
        let ok = Exit {
            code: Some(0),
            stderr: String::new(),
        };
        if *self.down.lock().unwrap() {
            return Err("The server did not answer.".to_owned());
        }
        if args.iter().any(|a| a == "PasswordAuthentication=no") {
            return Ok(match self.refuse.lock().unwrap().clone() {
                Some(stderr) => Exit {
                    code: Some(255),
                    stderr,
                },
                None => {
                    *self.ssh.login.lock().unwrap() = Ok(());
                    ok
                }
            });
        }
        if last.contains("ps -eo") {
            on_line(&self.detect.lock().unwrap());
        } else if last.contains("config get approvals") {
            let mark = last
                .split("echo ")
                .nth(1)
                .unwrap()
                .split(';')
                .next()
                .unwrap();
            on_line(mark);
            on_line(self.timeout);
            on_line(mark);
        } else if last.contains("mktemp -d") {
            on_line("/home/root/.boopis-setup.AbC123");
        } else if last.contains("setup.sh") && last.contains("--user") {
            for l in [
                r#"{"stage":"engine","done":0,"total":3}"#,
                r#"{"stage":"boopis","done":1,"total":3}"#,
                r#"{"stage":"docker","done":2,"total":3}"#,
                r#"{"stage":"done","done":3,"total":3}"#,
            ] {
                on_line(l);
            }
        }
        Ok(ok)
    }
}

/// The password login scripted: right or wrong, and what it was asked to run.
struct Typed {
    right: bool,
    ran: Mutex<Vec<String>>,
    ssh: Arc<FakeSsh>,
}

#[async_trait]
impl PasswordLogin for Typed {
    async fn run(
        &self,
        _: &Server,
        password: &Password,
        command: &str,
        _: &[u8],
    ) -> std::result::Result<Exit, Refusal> {
        assert!(!password.is_in(command), "the password is in the command");
        self.ran.lock().unwrap().push(command.to_owned());
        if !self.right {
            return Err(Refusal::Password);
        }
        *self.ssh.login.lock().unwrap() = Ok(());
        Ok(Exit {
            code: Some(0),
            stderr: String::new(),
        })
    }
}

struct Rig {
    ssh: Arc<FakeSsh>,
    _dir: tempfile::TempDir,
    root: PathBuf,
    plugin: PathBuf,
    script: Arc<Script>,
    typed: Arc<Typed>,
    places: Arc<Places>,
    events: Arc<Mutex<Vec<String>>>,
}

fn rig(detect: &str, right: bool) -> Rig {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("engine");
    std::fs::create_dir_all(&root).unwrap();
    let plugin = dir.path().join("plugin");
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(plugin.join("plugin.yaml"), "name: boopis\nversion: 0.9.0\n").unwrap();
    let ssh = Arc::new(FakeSsh::new());
    // boopis's key does not get in until the first login has put it there
    *ssh.login.lock().unwrap() = Err("The server refused the key.".to_owned());
    let ssh2 = ssh.clone();
    let script = Script::new(ssh.clone(), detect);
    let typed = Arc::new(Typed {
        right,
        ran: Mutex::default(),
        ssh: ssh.clone(),
    });
    let events: Arc<Mutex<Vec<String>>> = Arc::default();
    let seen = events.clone();
    let places = Arc::new(
        Places::new(
            Arc::new(MemoryStore::default()),
            ssh,
            FakeContainers::new(Detected::None),
        )
        .with_remote(script.clone())
        .with_login(typed.clone())
        .with_sink(Arc::new(move |e| {
            seen.lock().unwrap().push(format!("{} {}", e.id, e.state));
        })),
    );
    Rig {
        ssh: ssh2,
        _dir: dir,
        root,
        plugin,
        script,
        typed,
        places,
        events,
    }
}

impl Rig {
    fn ssh_blob(&self) -> std::sync::MutexGuard<'_, String> {
        self.ssh.blob.lock().unwrap()
    }
}

async fn done(r: &Rig, id: &str) {
    for _ in 0..200 {
        let s = r.places.setup_progress(id)["state"].clone();
        if s == "done" || s == "failed" {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("the run did not end");
}

#[test]
fn an_address_is_a_host_a_user_and_a_port_and_the_user_is_root_by_default() {
    let a = |u: &str, h: &str, p| Address {
        user: u.into(),
        host: h.into(),
        port: p,
    };
    assert_eq!(
        parse_address("vps.example.org").unwrap(),
        a("root", "vps.example.org", None)
    );
    assert_eq!(
        parse_address(" ana@10.0.0.7 ").unwrap(),
        a("ana", "10.0.0.7", None)
    );
    assert_eq!(
        parse_address("ana@box:2200").unwrap(),
        a("ana", "box", Some(2200))
    );
    assert_eq!(
        parse_address("box:2200").unwrap(),
        a("root", "box", Some(2200))
    );
    for bad in ["", "ana@", "-x@box", "a b@box", "box:0", "ana@@box", "bo x"] {
        assert!(parse_address(bad).is_err(), "{bad:?}");
    }
}

#[tokio::test]
async fn the_key_is_pinned_at_the_first_connection_with_nothing_asked_and_a_changed_one_is_refused()
{
    let r = rig("none", true);
    let v = r
        .places
        .connect_server(
            &r.root,
            "vps.example.org:2222",
            None,
            None,
            Some(r.plugin.clone()),
        )
        .await
        .unwrap();
    assert_eq!(v["step"], "working");
    done(&r, v["id"].as_str().unwrap()).await;
    let pinned = std::fs::read_to_string(known_hosts(&r.root)).unwrap();
    assert!(
        pinned.starts_with("[vps.example.org]:2222 ssh-ed25519 "),
        "{pinned}"
    );
    // the same server again, showing another key: refused, nothing more is run
    let calls = r.script.calls().len();
    *r.ssh_blob() = OTHER.to_owned();
    let again = r
        .places
        .connect_server(&r.root, "vps.example.org:2222", None, None, None)
        .await
        .unwrap();
    assert_eq!(
        again["step"], "ready",
        "a set-up server is not set up twice"
    );
    assert_eq!(r.script.calls().len(), calls);
    let other = rig("none", true);
    other
        .places
        .add_server(&other.root, &form("x"))
        .await
        .unwrap();
    *other.ssh_blob() = OTHER.to_owned();
    let id = Record::load(&other.root).servers[0].id.clone();
    let v = other.places.test(&other.root, &id).await.unwrap();
    assert_eq!(v["reason"], crate::places::ssh::CHANGED);
}

#[tokio::test]
async fn the_person_s_own_keys_go_first_and_a_password_is_asked_only_when_they_are_refused() {
    let r = rig("none", true);
    *r.script.refuse.lock().unwrap() = Some("root@box: Permission denied (publickey).".to_owned());
    let v = r
        .places
        .connect_server(&r.root, "box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    assert_eq!(v["step"], "password");
    assert!(r.typed.ran.lock().unwrap().is_empty());
    // the first attempt kept the person's keys and agent out of nothing but forwarding and config
    let first = &r.script.calls()[0].0;
    for need in ["-a", "-x", "BatchMode=yes", "StrictHostKeyChecking=yes"] {
        assert!(first.iter().any(|w| w == need), "{need}");
    }
    assert!(first.windows(2).any(|w| w == ["-F", "/dev/null"]));
    assert!(
        !first.iter().any(|w| w.contains("IdentitiesOnly")),
        "the person's agent is used"
    );
    // with the password, the in-process login puts the key there
    let v = r
        .places
        .connect_server(
            &r.root,
            "box",
            Some(Password::take(SECRET.to_owned()).unwrap()),
            None,
            Some(r.plugin.clone()),
        )
        .await
        .unwrap();
    assert_eq!(v["step"], "working");
    assert_eq!(r.typed.ran.lock().unwrap().len(), 1);
    done(&r, v["id"].as_str().unwrap()).await;
    // root needs no sudo, so the password was used for the login alone and is in no call at all
    let all = format!("{:?}", r.script.calls());
    assert!(!all.contains(SECRET));
    assert!(
        r.script
            .calls()
            .iter()
            .all(|(_, input)| !input.windows(SECRET.len()).any(|w| w == SECRET.as_bytes()))
    );
    assert_eq!(
        Record::load(&r.root).servers.len(),
        1,
        "the second call is the same server"
    );
}

#[tokio::test]
async fn a_wrong_password_is_said_plainly_and_nothing_is_set_up() {
    let r = rig("none", false);
    *r.script.refuse.lock().unwrap() = Some("Permission denied (publickey).".to_owned());
    let e = r
        .places
        .connect_server(
            &r.root,
            "box",
            Some(Password::take("nope".to_owned()).unwrap()),
            None,
            Some(r.plugin.clone()),
        )
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.places.wrong_password");
    assert!(e.to_string().contains("That password didn't work."), "{e}");
    assert!(Record::load(&r.root).servers[0].set_up.is_none());
}

#[tokio::test]
async fn an_engine_that_runs_there_is_joined_under_its_user_and_a_missing_one_gets_boopis_s_own() {
    // an engine under `kai`, the login is `ana`: the administrator's password is needed, once, for sudo only
    let r = rig("engine kai", true);
    *r.script.refuse.lock().unwrap() = Some("Permission denied (publickey).".to_owned());
    let pass = || Some(Password::take(SECRET.to_owned()).unwrap());
    let v = r
        .places
        .connect_server(&r.root, "ana@box", pass(), None, Some(r.plugin.clone()))
        .await
        .unwrap();
    assert_eq!(v["step"], "working");
    let id = v["id"].as_str().unwrap().to_owned();
    done(&r, &id).await;
    let s = Record::load(&r.root).servers[0].clone();
    let up = s.set_up.unwrap();
    assert_eq!(
        (
            s.user.as_str(),
            up.own,
            up.login_user.as_deref(),
            up.held_before.as_deref()
        ),
        ("kai", false, Some("ana"), Some("300"))
    );
    let calls = r.script.calls();
    let sudo = calls
        .iter()
        .find(|(a, _)| {
            a.last()
                .is_some_and(|l| l.contains("sudo -S") && l.contains("authorized_keys"))
        })
        .unwrap();
    assert!(
        sudo.1.starts_with(SECRET.as_bytes()),
        "the password is the sudo's input"
    );
    assert!(
        calls
            .iter()
            .all(|(a, _)| !format!("{a:?}").contains(SECRET)),
        "and in no argument"
    );
    assert!(
        calls
            .iter()
            .all(|(a, _)| !a.last().unwrap().contains("setup.sh")),
        "boopis's own engine is not set up beside one that serves it"
    );
    assert!(
        calls
            .iter()
            .any(|(a, _)| a.last().unwrap().contains("plugins enable boopis"))
    );
    // a server with no engine: boopis's own, under the `boopis` user, by the script
    let r = rig("none", true);
    let v = r
        .places
        .connect_server(&r.root, "box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    done(&r, v["id"].as_str().unwrap()).await;
    let s = Record::load(&r.root).servers[0].clone();
    assert_eq!((s.user.as_str(), s.set_up.unwrap().own), ("boopis", true));
    assert!(
        r.script
            .calls()
            .iter()
            .any(|(a, _)| a.last().unwrap().contains("setup.sh"))
    );
    // root's own run has no sudo word
    assert!(
        r.script
            .calls()
            .iter()
            .filter(|(a, _)| a.last().unwrap().contains("setup.sh"))
            .all(|(a, _)| !a.last().unwrap().contains("sudo"))
    );
}

#[tokio::test]
async fn removing_a_server_takes_boopis_s_changes_off_and_says_when_it_could_not() {
    let r = rig("engine kai", true);
    let v = r
        .places
        .connect_server(&r.root, "kai@box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    done(&r, &id).await;
    assert!(
        r.events
            .lock()
            .unwrap()
            .iter()
            .any(|e| e == &format!("{id} ok"))
    );
    let n = r.script.calls().len();
    assert!(r.places.forget(&r.root, &id).await.unwrap(), "it answered");
    let undo = r.script.calls().split_off(n);
    let said: String = undo
        .iter()
        .map(|(a, _)| a.last().unwrap().clone())
        .collect();
    assert!(
        said.contains("plugins disable boopis") && said.contains("approvals.timeout 300"),
        "{said}"
    );
    assert!(said.contains("grep -vxF"), "its key comes off");
    assert!(Record::load(&r.root).servers.is_empty());
    // not answering: removed all the same, and it says so
    let r = rig("engine kai", true);
    let v = r
        .places
        .connect_server(&r.root, "kai@box", None, None, Some(r.plugin.clone()))
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    done(&r, &id).await;
    *r.script.down.lock().unwrap() = true;
    assert!(!r.places.forget(&r.root, &id).await.unwrap());
    assert!(Record::load(&r.root).servers.is_empty());
    let _ = Plan::Own;
}

mod carry {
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
}
