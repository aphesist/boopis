//! An engine that already runs on the server: boopis joins it under its user. Its key is authorized for that user, the plugin
//! is put there, approvals are held (the value it had is kept), and the engine's own approval setting is checked (H7).

use std::path::Path;

use super::{Places, Record, SHORT, Server, known_hosts, scripts};
use crate::places::setup::run::Exit;
use crate::places::setup::{Password, args};
use crate::places::tunnel::config_args;
use crate::places::{SetUp, now, ssh};

type End = std::result::Result<(), String>;

/// The value of `approvals.timeout` between two marks, as JSON text (a number or a string), when the engine has one.
fn timeout_of(lines: &[String], mark: &str) -> Option<String> {
    let from = lines.iter().position(|l| l == mark)?;
    let to = from + 1 + lines[from + 1..].iter().position(|l| l == mark)?;
    match &lines[from + 1..to] {
        [one] => {
            let v: serde_json::Value = serde_json::from_str(one).ok()?;
            (v.is_number() || v.is_string()).then(|| v.to_string())
        }
        _ => None,
    }
}

/// What a join that stopped says: the person cancelled it (the run is idle again, not failed).
pub const CANCELLED: &str = "cancelled";

/// How far a join came, so a failure or a Cancel takes off what it put on the person's engine.
#[derive(Default)]
struct Joined {
    /// boopis's key was authorized for the engine's user by the administrator.
    authorized: bool,
    /// The engine's own approvals wait, read before anything changed it (none when it had none).
    held_before: Option<String>,
    /// The plugin was (or may have been) put there and approvals held.
    put: bool,
}

impl Places {
    /// The engine under `user` takes boopis in (`server` as it is, logged in as the first user): a place only once the plugin is
    /// there and H7 passed; a failure or a Cancel (`token`) takes off what the join put there and leaves it unfinished.
    #[allow(clippy::too_many_arguments)] // one join, with what the setup's run has
    pub(in crate::places) async fn run_adopt(
        &self,
        root: &Path,
        server: &Server,
        user: &str,
        password: Option<&Password>,
        plugin_tar: &[u8],
        version: Option<String>,
        token: &tokio_util::sync::CancellationToken,
    ) -> End {
        let mut joined = Joined::default();
        let end = self
            .join(
                root,
                server,
                user,
                password,
                plugin_tar,
                version,
                token,
                &mut joined,
            )
            .await;
        if end.is_err() {
            self.unjoin(root, server, user, &joined).await;
        }
        end
    }

    #[allow(clippy::too_many_arguments)] // as `run_adopt`
    async fn join(
        &self,
        root: &Path,
        server: &Server,
        user: &str,
        password: Option<&Password>,
        plugin_tar: &[u8],
        version: Option<String>,
        token: &tokio_util::sync::CancellationToken,
        joined: &mut Joined,
    ) -> End {
        let stop = || {
            if token.is_cancelled() {
                Err(CANCELLED.to_owned())
            } else {
                Ok(())
            }
        };
        let kh = known_hosts(root);
        let public = super::super::setup::session::public_key(server).await?;
        if user != server.user {
            // as an administrator, once: the key goes where the engine's user can be logged in
            let admin = server.user != "root";
            let input = password.filter(|_| admin).map(Password::line);
            let script = scripts::authorize_for(user, &public);
            let args = scripts::run_args(server, &kh, &script, admin);
            let input: &[u8] = input.as_deref().map_or(&[], |v| v.as_slice());
            joined.authorized = true;
            let done = self.remote.run(&args, input, SHORT, &|_| {}).await;
            match done {
                Ok(x) if x.code == Some(0) => {}
                Ok(x) => return Err(sudo_word(&x, password)),
                Err(e) => return Err(password.map_or(e.clone(), |p| p.scrub(&e))),
            }
        }
        stop()?;
        let mut as_user = server.clone();
        user.clone_into(&mut as_user.user);
        // the engine's own setting is read before boopis holds approvals, to put it back on removal
        let mark = format!("boopis-{}", hex::encode(rand8()?));
        let lines = std::sync::Mutex::new(Vec::<String>::new());
        let on_line = |t: &str| {
            if let Ok(mut l) = lines.lock() {
                l.push(t.trim().to_owned());
            }
        };
        let read = config_args(&as_user, &kh, "approvals.timeout", &mark);
        let got = self.remote.run(&read, &[], SHORT, &on_line).await;
        let held_before = match got {
            Ok(x) if x.code == Some(0) => {
                timeout_of(&lines.into_inner().unwrap_or_default(), &mark)
            }
            // a key that cannot be logged in with, or an engine that cannot be asked: nothing is changed
            Ok(x) => return Err(ssh::reason(&x.stderr, x.code).to_owned()),
            Err(e) => return Err(e),
        };
        joined.held_before.clone_from(&held_before);
        stop()?;
        let tar = plugin_tar.to_vec();
        let put = args::put_args(&as_user, &kh, &args::sha256(&tar));
        joined.put = true;
        let done = self.remote.run(&put, &tar, SHORT, &|_| {}).await;
        match done {
            Ok(x) if x.code == Some(0) => {}
            Ok(x) => return Err(ssh::reason(&x.stderr, x.code).to_owned()),
            Err(e) => return Err(e),
        }
        stop()?;
        // H7: an engine whose approvals are off cannot take bots
        self.approvals_ask(root, &as_user)
            .await
            .map_err(|_| "approvals".to_owned())?;
        stop()?;
        let tag = super::undo::join_tag(&public);
        let marked = scripts::run_args(
            &as_user,
            &kh,
            &super::undo::mark_join(held_before.as_deref(), &tag),
            false,
        );
        match self.remote.run(&marked, &[], SHORT, &|_| {}).await {
            Ok(x) if x.code == Some(0) => {}
            Ok(x) => return Err(ssh::reason(&x.stderr, x.code).to_owned()),
            Err(e) => return Err(e),
        }
        stop()?;
        let (id, engine) = (server.id.clone(), "existing".to_owned());
        let login = server.user.clone();
        let recorded = Record::update(root, |r| {
            let found = r.servers.iter_mut().find(|s| s.id == id);
            Ok(found.map(|s| {
                user.clone_into(&mut s.user);
                s.unfinished = false;
                s.set_up = Some(SetUp {
                    engine,
                    plugin: version,
                    at: now(),
                    own: false,
                    login_user: Some(login),
                    held_before,
                });
            }))
        })
        .map_err(|_| "record".to_owned())?;
        recorded.ok_or_else(|| "record".to_owned())
    }

    /// Take off what a join that did not finish put on the engine: the plugin and the wait (only when no other install's mark
    /// is there), and boopis's key from the engine's user when the join authorized it. Best effort: the server stays unfinished.
    async fn unjoin(&self, root: &Path, server: &Server, user: &str, joined: &Joined) {
        let kh = known_hosts(root);
        let Ok(public) = super::super::setup::session::public_key(server).await else {
            return;
        };
        let mut as_user = server.clone();
        user.clone_into(&mut as_user.user);
        let mut steps = Vec::new();
        if joined.put {
            let held = joined.held_before.clone();
            let tag = super::undo::join_tag(&public);
            steps.push(super::undo::restore(held.as_deref(), &tag));
        }
        if joined.authorized && matches!(server.key, crate::places::Key::Made { .. }) {
            steps.push(scripts::revoke(&public));
        }
        for script in steps {
            let args = scripts::run_args(&as_user, &kh, &script, false);
            if !self
                .remote
                .run(&args, &[], SHORT, &|_| {})
                .await
                .is_ok_and(|x| x.code == Some(0))
            {
                tracing::warn!(server = %server.id, "a join that did not finish could not be taken off the engine");
            }
        }
    }
}

fn rand8() -> std::result::Result<[u8; 8], String> {
    let mut r = [0_u8; 8];
    getrandom::fill(&mut r).map_err(|e| e.to_string())?;
    Ok(r)
}

/// What an administrator's command that ended badly stands for; the password is taken out of anything kept.
fn sudo_word(x: &Exit, password: Option<&Password>) -> String {
    let text = password.map_or_else(|| x.stderr.clone(), |p| p.scrub(&x.stderr));
    if text.contains("incorrect password") || text.contains("Sorry, try again") {
        "wrong_password".to_owned()
    } else if text.contains("not in the sudoers") || text.contains("may not run sudo") {
        "not_admin".to_owned()
    } else {
        format!(
            "ssh ended with {:?}: {}",
            x.code,
            ssh::reason(&text, x.code)
        )
    }
}
