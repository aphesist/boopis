//! One run of the setup: upload, run under `sudo -S`, read the stages, record the outcome.

use std::path::Path;
use std::sync::Arc;

use super::{ENGINE_TAG, LONG, Line, Password, Places, Progress, Record, SHORT};
use super::{args, known_hosts, now, parse};
use crate::places::Key;
use crate::places::ssh::reason;
use crate::places::{IMAGE, Server, SetUp, Tested};

/// `Err` is one short line for Diagnostics; the window is told by the state, never by this.
type End = std::result::Result<(), String>;

/// How long a cancelled run is waited for: 45 asks, 2 s apart.
const STOP_TRIES: u32 = 45;
const STOP_EVERY: std::time::Duration = std::time::Duration::from_secs(2);

/// Which word a `sudo` or `ssh` that ended badly stands for (the server's own text is not kept).
fn sudo_reason(stderr: &str, code: Option<i32>) -> String {
    let has = |w: &str| stderr.contains(w);
    if has("incorrect password") || has("Sorry, try again") || has("Authentication failure") {
        "wrong_password".to_owned()
    } else if has("not in the sudoers") || has("may not run sudo") {
        "not_admin".to_owned()
    } else {
        format!("ssh ended with {code:?}: {}", reason(stderr, code))
    }
}

/// The app's public key as text: the made key's, or the `.pub` file beside a key file (or the key's own, asked of `ssh-keygen`).
pub(in crate::places) async fn public_key(server: &Server) -> Result<String, String> {
    let line = match &server.key {
        Key::Made { public, .. } => public.clone(),
        Key::File { path } => {
            if let Ok(text) = std::fs::read_to_string(format!("{path}.pub")) {
                text
            } else {
                let out = crate::hermes::children::person_async(&mut tokio::process::Command::new(
                    "ssh-keygen",
                ))
                .args(["-y", "-f", path])
                .stdin(std::process::Stdio::null())
                .output()
                .await;
                match out {
                    Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).into_owned(),
                    _ => return Err("The key file has no public half.".to_owned()),
                }
            }
        }
    };
    let line = line.lines().next().unwrap_or_default().trim().to_owned();
    if line.is_empty() {
        return Err("The key file has no public half.".to_owned());
    }
    Ok(line)
}

impl Places {
    /// A new folder for this run's files on the server: the path it prints, which must be one `mktemp` made for it.
    async fn make_dir(&self, server: &Server, kh: &Path) -> std::result::Result<String, String> {
        let path = std::sync::Mutex::new(Vec::<String>::new());
        let on_line = |t: &str| {
            if let Ok(mut p) = path.lock() {
                p.push(t.trim().to_owned());
            }
        };
        let a = args::make_dir_args(server, kh);
        match self.remote.run(&a, &[], SHORT, &on_line).await {
            Ok(x) if x.code == Some(0) => {}
            Ok(x) => return Err(reason(&x.stderr, x.code).to_owned()),
            Err(e) => return Err(e),
        }
        match path.into_inner().unwrap_or_default().as_slice() {
            [one] if args::dir_ok(one) => Ok(one.clone()),
            _ => Err("The server did not answer.".to_owned()),
        }
    }

    async fn push(&self, server: &Server, kh: &Path, dir: &str, name: &str, bytes: &[u8]) -> End {
        let sha = args::sha256(bytes);
        let a = args::upload_args(server, kh, dir, name, &sha);
        match self.remote.run(&a, bytes, SHORT, &|_| {}).await {
            Ok(x) if x.code == Some(0) => Ok(()),
            Ok(x) => Err(reason(&x.stderr, x.code).to_owned()),
            Err(e) => Err(e),
        }
    }

    pub(in crate::places) async fn run_setup(
        self: &Arc<Self>,
        root: &Path,
        server: &Server,
        password: Option<&Password>,
        plugin_tar: &[u8],
        version: Option<String>,
    ) -> End {
        let kh = known_hosts(root);
        // the key the person trusted, again, before anything goes up: a changed one is refused
        let now_keys = self
            .ssh
            .scan(&server.host, server.port)
            .await
            .map_err(|_| "The server did not answer.".to_owned())?;
        let same = still_shown(&server.trusted, &now_keys);
        if !same {
            return Err(crate::places::ssh::CHANGED.to_owned());
        }
        let dir = self.make_dir(server, &kh).await?;
        let (script, tar) = (args::SCRIPT.as_bytes(), plugin_tar);
        self.push(server, &kh, &dir, args::SCRIPT_NAME, script)
            .await?;
        self.push(server, &kh, &dir, args::PLUGIN_NAME, tar).await?;
        let public = public_key(server).await?;
        let key = public.as_bytes();
        self.push(server, &kh, &dir, args::KEY_NAME, key).await?;
        let sudo = args::sudo_args(
            server,
            &kh,
            &dir,
            IMAGE,
            ENGINE_TAG,
            &args::sha256(plugin_tar),
            &args::sha256(public.as_bytes()),
            server.user != "root",
        );
        let (runs, id, me) = (&self.runs, server.id.clone(), Arc::clone(self));
        let on_line = move |text: &str| {
            if let Some(line) = parse(text) {
                let next = runs
                    .lock()
                    .get(&id)
                    .map_or(Progress::IDLE, |e| e.0)
                    .after(&line);
                runs.set(&id, next);
                if matches!(line, Line::Stage { .. }) {
                    me.tell(&id, "setting_up");
                }
            }
        };
        // only a login that is not root has a `sudo` to read it
        let input = password
            .filter(|_| server.user != "root")
            .map(Password::line);
        let exit = self
            .remote
            .run(
                &sudo,
                input.as_deref().map_or(&[], |v| v.as_slice()),
                LONG,
                &on_line,
            )
            .await;
        drop(input);
        let exit = exit.map_err(|e| password.map_or(e.clone(), |p| p.scrub(&e)))?;
        let progress = self
            .runs
            .lock()
            .get(&server.id)
            .map_or(Progress::IDLE, |e| e.0);
        match (exit.code, progress.state) {
            (Some(0), "done") => self.service_user_takes_over(root, server, version).await,
            (Some(args::MISMATCH), _) => Err("checksum".to_owned()),
            (_, "failed") => Err(progress.reason.unwrap_or("usage").to_owned()),
            // what the server said is never kept: only what it means
            (code, _) => Err(sudo_reason(&exit.stderr, code)),
        }
    }

    /// The server is set up: from now on boopis logs in as the service user with its own key, and the test is run as that user.
    async fn service_user_takes_over(
        &self,
        root: &Path,
        server: &Server,
        plugin: Option<String>,
    ) -> End {
        let (id, engine) = (server.id.clone(), ENGINE_TAG.to_owned());
        let login = server.user.clone();
        let record = Record::update(root, |r| {
            let found = r.servers.iter_mut().find(|s| s.id == id);
            Ok(found.map(|s| {
                args::SERVICE_USER.clone_into(&mut s.user);
                s.unfinished = false;
                s.set_up = Some(SetUp {
                    engine,
                    plugin,
                    at: now(),
                    own: true,
                    login_user: Some(login),
                    held_before: None,
                });
                s.clone()
            }))
        })
        .map_err(|_| "record".to_owned())?;
        let Some(server) = record else {
            return Err("record".to_owned());
        };
        let tested = self.ssh.check(&server, &known_hosts(root)).await;
        let ok = tested.is_ok();
        let why = tested.err();
        Record::update(root, |r| {
            if let Some(s) = r.servers.iter_mut().find(|s| s.id == server.id) {
                s.tested = Some(Tested {
                    ok,
                    reason: why,
                    at: now(),
                });
            }
            Ok(())
        })
        .map_err(|_| "record".to_owned())?;
        if ok {
            Ok(())
        } else {
            Err("service_user".to_owned())
        }
    }

    /// Take the three files away again: best effort, and nothing says so.
    pub(super) async fn cleanup(&self, root: &Path, server: &Server) {
        let a = args::cleanup_args(server, &known_hosts(root));
        let _ = self.remote.run(&a, &[], SHORT, &|_| {}).await;
    }

    /// After a Cancel: wait until the script on the server has really ended (it ends itself once its connection is gone).
    /// `true` when it has.
    pub(super) async fn wait_stopped(&self, root: &Path, server: &Server) -> bool {
        let a = args::stopped_args(server, &known_hosts(root));
        for _ in 0..STOP_TRIES {
            let ended = self.remote.run(&a, &[], SHORT, &|_| {}).await;
            if ended.is_ok_and(|x| x.code == Some(0)) {
                return true;
            }
            tokio::time::sleep(STOP_EVERY).await;
        }
        false
    }
}

/// Whether the server still shows the key that was trusted: one of the trusted type must be shown, and every key of that
/// type must be the trusted one. A scan with no key of the type is a refusal, not a pass.
pub(in crate::places) fn still_shown(trusted: &[crate::places::HostKey], scan: &str) -> bool {
    crate::places::preferred(trusted).is_some_and(|t| {
        let shown = crate::places::parse_scan(scan);
        let same_kind: Vec<_> = shown.iter().filter(|k| k.kind == t.kind).collect();
        !same_kind.is_empty() && same_kind.iter().all(|k| *k == t)
    })
}
