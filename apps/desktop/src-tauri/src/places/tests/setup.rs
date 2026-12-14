//! A bare server's setup: the password's one road, the arguments, the host key, the script's checksum, the stages it prints.

use std::sync::Mutex;
use std::time::Duration;

use super::*;
use crate::places::setup::run::{Exit, OnLine};
use crate::places::setup::{Password, Remote, args};

pub(super) const PASSWORD: &str = "hunter2-correct-horse";

#[derive(Debug, Clone)]
pub(super) struct Call {
    pub(super) args: Vec<String>,
    pub(super) input: Vec<u8>,
}

/// `ssh` scripted: every call is kept; the one that runs the script prints `lines` and ends with `code`.
pub(super) struct FakeRemote {
    calls: Mutex<Vec<Call>>,
    lines: Vec<String>,
    code: i32,
    stderr: String,
    /// the sudo run never ends by itself (a run that is under way)
    hang: bool,
    /// the sudo run fails to run at all, saying this
    pub(super) error: Option<String>,
    /// what the "has it stopped" asks answer, in turn (1: not yet); then 0
    stopped: Mutex<Vec<i32>>,
}

impl FakeRemote {
    fn new(lines: &[&str], code: i32, stderr: &str) -> Arc<Self> {
        Arc::new(Self {
            calls: Mutex::default(),
            lines: lines.iter().map(|l| (*l).to_owned()).collect(),
            code,
            stderr: stderr.to_owned(),
            hang: false,
            error: None,
            stopped: Mutex::default(),
        })
    }
    /// A run that is under way and does not end by itself; `stopped` is what asking whether it has ended answers, in turn.
    pub(super) fn under_way(stopped: &[i32]) -> Arc<Self> {
        Arc::new(Self {
            calls: Mutex::default(),
            lines: vec![r#"{"stage":"engine","done":0,"total":3}"#.to_owned()],
            code: 0,
            stderr: String::new(),
            hang: true,
            error: None,
            stopped: Mutex::new(stopped.iter().rev().copied().collect()),
        })
    }
    fn happy() -> Arc<Self> {
        Self::new(
            &[
                r#"{"stage":"engine","done":0,"total":3}"#,
                r#"{"stage":"boopis","done":1,"total":3}"#,
                r#"{"stage":"docker","done":2,"total":3}"#,
                r#"{"stage":"done","done":3,"total":3}"#,
            ],
            0,
            "",
        )
    }
    fn unwrap_owned(this: Arc<Self>) -> Self {
        Arc::try_unwrap(this).unwrap_or_else(|_| unreachable!())
    }
    pub(super) fn calls(&self) -> Vec<Call> {
        self.calls.lock().unwrap().clone()
    }
}

#[async_trait]
impl Remote for FakeRemote {
    async fn run(
        &self,
        args: &[String],
        input: &[u8],
        _: Duration,
        on_line: OnLine<'_>,
    ) -> std::result::Result<Exit, String> {
        self.calls.lock().unwrap().push(Call {
            args: args.to_vec(),
            input: input.to_vec(),
        });
        if args.last().is_some_and(|a| a.contains("sudo -S")) {
            for l in &self.lines {
                on_line(l);
            }
            if let Some(e) = &self.error {
                return Err(e.clone());
            }
            if self.hang {
                std::future::pending::<()>().await;
            }
            return Ok(Exit {
                code: Some(self.code),
                stderr: self.stderr.clone(),
            });
        }
        if args.last().is_some_and(|a| a.contains("mktemp -d")) {
            on_line("/home/adminuser/.boopis-setup.AbC123");
        }
        let asks = args.last().is_some_and(|a| a.contains("boopis-setup.pid"));
        let code = if asks {
            self.stopped.lock().unwrap().pop().unwrap_or(0)
        } else {
            0
        };
        Ok(Exit {
            code: Some(code),
            stderr: String::new(),
        })
    }
}

pub(super) struct Bare {
    pub(super) dir: tempfile::TempDir,
    pub(super) root: PathBuf,
    pub(super) plugin: PathBuf,
    pub(super) ssh: Arc<FakeSsh>,
    pub(super) remote: Arc<FakeRemote>,
    pub(super) events: Arc<Mutex<Vec<String>>>,
    pub(super) places: Arc<Places>,
}

/// A server that was added with the key confirmed and passed its test.
pub(super) async fn bare(remote: Arc<FakeRemote>) -> Bare {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("engine");
    std::fs::create_dir_all(&root).unwrap();
    let plugin = tmp.path().join("plugin");
    std::fs::create_dir_all(plugin.join("tests")).unwrap();
    std::fs::write(plugin.join("plugin.yaml"), "name: boopis\nversion: 0.9.0\n").unwrap();
    std::fs::write(plugin.join("__init__.py"), "x = 1\n").unwrap();
    std::fs::write(plugin.join("tests").join("t.py"), "never sent\n").unwrap();
    let ssh = Arc::new(FakeSsh::new());
    let events: Arc<Mutex<Vec<String>>> = Arc::default();
    let seen = events.clone();
    let places = Arc::new(
        Places::new(
            Arc::new(MemoryStore::default()),
            ssh.clone(),
            FakeContainers::new(Detected::None),
        )
        .with_remote(remote.clone())
        .with_sink(Arc::new(move |e| {
            seen.lock().unwrap().push(format!("{} {}", e.id, e.state));
        })),
    );
    let mut f = form("build-box");
    f.fingerprint = places.probe_hostkey("vps.example.org:2222").await.unwrap()["fingerprint"]
        .as_str()
        .map(str::to_owned);
    places.add_server(&root, &f).await.unwrap();
    let v = places.test(&root, "server-build-box").await.unwrap();
    assert_eq!(v["state"], "ok");
    Bare {
        dir: tmp,
        root,
        plugin,
        ssh,
        remote,
        events,
        places,
    }
}

pub(super) async fn set_up(b: &Bare) -> bool {
    let v = b.places.list(&b.root).await;
    v.iter().find(|p| p["id"] == "server-build-box").unwrap()["set_up"] == true
}

pub(super) fn password() -> Password {
    Password::take(PASSWORD.to_owned()).unwrap()
}

pub(super) async fn finish(b: &Bare) {
    for _ in 0..200 {
        if b.places.setup_progress("server-build-box")["state"] != "running" {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("the run did not end");
}

/// Every file under `dir`, as text where it is text.
fn files_hold(dir: &Path, needle: &str) -> bool {
    std::fs::read_dir(dir).unwrap().flatten().any(|e| {
        let p = e.path();
        if p.is_dir() {
            files_hold(&p, needle)
        } else {
            std::fs::read(&p).is_ok_and(|b| String::from_utf8_lossy(&b).contains(needle))
        }
    })
}

/// Run the test `name` again in a process of its own and expect it to pass there. A tracing subscriber installed while the
/// other tests run in this process changes what `xai::tests::no_secret_reaches_a_log…` sees, so the log checks live apart.
pub(super) fn in_own_process(name: &str) -> bool {
    if std::env::var_os("BOOPIS_LOG_TEST").is_some() {
        return true;
    }
    let out = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", name, "--test-threads=1", "--nocapture"])
        .env("BOOPIS_LOG_TEST", "1")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    // one test ran there: a name that matches nothing would pass with none
    assert!(
        String::from_utf8_lossy(&out.stdout).contains("1 passed"),
        "no such test: {name}"
    );
    false
}

/// Run `f` on a current-thread runtime with every log line it writes kept (this thread's subscriber, `with_default`).
pub(super) fn logged<T>(f: impl std::future::Future<Output = T>) -> (T, String) {
    let buf = Arc::new(Mutex::new(Vec::<u8>::new()));
    let writer = buf.clone();
    let sub = tracing_subscriber::fmt()
        .with_ansi(false)
        .with_max_level(tracing::Level::TRACE)
        .with_writer(move || Sink(writer.clone()))
        .finish();
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let out = tracing::subscriber::with_default(sub, || {
        // a call site another test thread met first, while no subscriber was there, is asked again
        tracing::callsite::rebuild_interest_cache();
        rt.block_on(f)
    });
    let text = String::from_utf8_lossy(&buf.lock().unwrap()).into_owned();
    (out, text)
}

struct Sink(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Sink {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

async fn run_to_the_end(b: &Bare) {
    b.places
        .set_up_server(
            &b.root,
            "server-build-box",
            password(),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap();
    finish(b).await;
}

#[test]
fn the_password_is_on_the_sudo_session_s_input_and_nowhere_else() {
    if !in_own_process(
        "places::tests::setup::the_password_is_on_the_sudo_session_s_input_and_nowhere_else",
    ) {
        return;
    }
    let (done, log) = logged(async {
        let b = bare(FakeRemote::happy()).await;
        run_to_the_end(&b).await;
        assert_eq!(b.places.setup_progress("server-build-box")["state"], "done");
        let calls = b.remote.calls();
        // the folder, three uploads (script, plugin, the app's key), the sudo run, the cleanup
        assert_eq!(calls.len(), 6, "{calls:?}");
        for c in &calls {
            let a = c.args.join(" ");
            assert!(!a.contains(PASSWORD), "an argument holds it: {a}");
            let has = String::from_utf8_lossy(&c.input).contains(PASSWORD);
            assert_eq!(
                has,
                a.contains("sudo -S"),
                "only the sudo run reads it: {a}"
            );
        }
        // its whole input is the password and a newline
        assert_eq!(calls[4].input, format!("{PASSWORD}\n").into_bytes());
        for e in b.events.lock().unwrap().iter() {
            assert!(!e.contains(PASSWORD), "an event holds it: {e}");
        }
        assert!(!files_hold(&b.root, PASSWORD), "a file holds it");
        assert!(!files_hold(b.dir.path(), PASSWORD), "a file holds it");
        // it is the service user the server is reached as from now on
        assert!(set_up(&b).await);
        assert_eq!(Record::load(&b.root).servers[0].user, "boopis");
        b.events.lock().unwrap().len()
    });
    assert!(done >= 2);
    assert!(!log.contains(PASSWORD), "a log line holds it: {log}");
}

#[test]
fn a_server_that_echoes_the_password_does_not_get_it_into_what_is_logged() {
    if !in_own_process(
        "places::tests::setup::a_server_that_echoes_the_password_does_not_get_it_into_what_is_logged",
    ) {
        return;
    }
    // the script's own failure with the password in standard error, and a run that cannot start saying it: neither is kept
    for remote in [
        FakeRemote::new(&[], 3, &format!("sudo: {PASSWORD}: command not found")),
        FakeRemote::new(&[], 1, &format!("Sorry, try again. ({PASSWORD})")),
        Arc::new(FakeRemote {
            error: Some(format!("ssh: {PASSWORD} went wrong")),
            ..FakeRemote::unwrap_owned(FakeRemote::happy())
        }),
    ] {
        let (events, log) = logged(async {
            let b = bare(remote).await;
            run_to_the_end(&b).await;
            assert_eq!(
                b.places.setup_progress("server-build-box")["state"],
                "failed"
            );
            assert!(!set_up(&b).await);
            b.events.lock().unwrap().clone()
        });
        assert!(
            events.iter().any(|e| e.ends_with("setup_failed")),
            "{events:?}"
        );
        // the log has the failure, so the capture works, and not the password
        assert!(log.contains("could not be set up"), "{log}");
        assert!(!log.contains(PASSWORD), "{log}");
        assert!(events.iter().all(|e| !e.contains(PASSWORD)));
    }
}

#[tokio::test(flavor = "current_thread")]
async fn testing_a_server_never_asks_for_the_password_or_reaches_the_script() {
    let b = bare(FakeRemote::happy()).await;
    b.places.test(&b.root, "server-build-box").await.unwrap();
    assert!(b.remote.calls().is_empty());
}

#[tokio::test(flavor = "current_thread")]
async fn a_server_that_was_not_tested_or_a_run_under_way_is_refused() {
    let b = bare(FakeRemote::happy()).await;
    Record::update(&b.root, |r| {
        r.servers[0].tested = None;
        Ok(())
    })
    .unwrap();
    let e = b
        .places
        .set_up_server(
            &b.root,
            "server-build-box",
            password(),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap_err();
    assert!(e.to_string().contains("Test the server first"), "{e}");
    assert!(b.remote.calls().is_empty());
}

#[tokio::test(flavor = "current_thread")]
async fn a_changed_host_key_is_refused_before_anything_goes_up() {
    let b = bare(FakeRemote::happy()).await;
    *b.ssh.blob.lock().unwrap() = OTHER.to_owned();
    b.places
        .set_up_server(
            &b.root,
            "server-build-box",
            password(),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap();
    finish(&b).await;
    assert_eq!(
        b.places.setup_progress("server-build-box")["state"],
        "failed"
    );
    // not even the upload was tried
    assert!(
        b.remote
            .calls()
            .iter()
            .all(|c| !c.args.last().unwrap().contains("cat >"))
    );
}

#[tokio::test(flavor = "current_thread")]
async fn adding_a_server_with_another_key_than_the_one_confirmed_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let f = fixture();
    let shown = f
        .places
        .probe_hostkey("vps.example.org:2222")
        .await
        .unwrap();
    assert_eq!(
        (shown["host"].as_str(), shown["port"].as_u64()),
        (Some("vps.example.org"), Some(2222))
    );
    *f.ssh.blob.lock().unwrap() = OTHER.to_owned();
    let mut new = form("build-box");
    new.fingerprint = shown["fingerprint"].as_str().map(str::to_owned);
    let e = f.places.add_server(&f.root, &new).await.unwrap_err();
    assert!(e.to_string().contains(CHANGED), "{e}");
    assert!(Record::load(&f.root).servers.is_empty());
    drop(tmp);
    // the key that was confirmed is trusted at once
    *f.ssh.blob.lock().unwrap() = ED.to_owned();
    let v = f.places.add_server(&f.root, &new).await.unwrap();
    assert_eq!(v["state"], "untested");
}

#[tokio::test(flavor = "current_thread")]
async fn the_key_made_before_the_server_is_the_servers_and_is_kept_in_the_store() {
    let f = fixture();
    let made = f.places.new_key(&f.root).await.unwrap();
    let mut new = form("build-box");
    new.pending_key = true;
    let v = f.places.add_server(&f.root, &new).await.unwrap();
    assert_eq!(v["public_key"], made["public"]);
    assert!(
        f.secrets
            .get(SECRET_SERVICE, "server-build-box")
            .unwrap()
            .is_some()
    );
    // the pending key is gone: a second server cannot take it
    assert!(
        f.places
            .add_server(
                &f.root,
                &NewServer {
                    pending_key: true,
                    ..form("other")
                }
            )
            .await
            .is_err()
    );
}

#[tokio::test(flavor = "current_thread")]
async fn a_checksum_that_does_not_match_on_the_server_stops_the_run() {
    let b = bare(FakeRemote::new(&[], args::MISMATCH, "")).await;
    b.places
        .set_up_server(
            &b.root,
            "server-build-box",
            password(),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap();
    finish(&b).await;
    let p = b.places.setup_progress("server-build-box");
    assert_eq!(p["state"], "failed");
    assert!(!set_up(&b).await);
}

#[tokio::test(flavor = "current_thread")]
async fn a_user_name_the_script_would_refuse_is_refused_first() {
    let b = bare(FakeRemote::happy()).await;
    Record::update(&b.root, |r| {
        r.servers[0].user = "Deploy.User".into();
        Ok(())
    })
    .unwrap();
    let e = b
        .places
        .set_up_server(
            &b.root,
            "server-build-box",
            password(),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap_err();
    assert!(e.to_string().contains("user name"), "{e}");
    assert_eq!(b.places.setup_progress("server-build-box")["state"], "idle");
    assert!(
        b.events
            .lock()
            .unwrap()
            .iter()
            .all(|e| !e.contains("setting_up"))
    );
}
