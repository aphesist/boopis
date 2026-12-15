//! Taking boopis's changes off a server when it is removed: its key from the authorized keys, the approvals wait put back, and
//! the plugin of an engine that was there before boopis. A server that does not answer is removed all the same, and says so.

use std::path::Path;

use super::{Places, SHORT, Server, known_hosts, scripts};
use crate::places::{Key, ssh};

/// The folder on the engine's side where each boopis install that joined it leaves its mark, and the wait the engine had first.
const JOINS: &str = "J=\"$HOME/.hermes/plugins/.boopis-joins\";";

/// This install's mark on an engine it joined: the first 16 hex digits of the SHA-256 of its public key (not a secret).
#[must_use]
pub fn join_tag(public: &str) -> String {
    use sha2::Digest as _;
    hex::encode(sha2::Sha256::digest(public.trim().as_bytes()))[..16].to_owned()
}

/// Digits only: the approvals wait as a shell word (the engine's default, 300 s, when there is none).
fn digits(held: Option<&str>) -> String {
    let value: String = held
        .unwrap_or_default()
        .chars()
        .filter(char::is_ascii_digit)
        .collect();
    if value.is_empty() {
        "300".to_owned()
    } else {
        value
    }
}

/// What a join leaves on the engine's side, as its user: this install's mark, and (the first install only) the engine's own wait.
#[must_use]
pub fn mark_join(held: Option<&str>, tag: &str) -> String {
    format!(
        "set -e; umask 077; {JOINS} mkdir -p \"$J\"; [ -e \"$J/.held\" ] || printf '%s\\n' {} > \"$J/.held\"; : > \"$J/{tag}\"",
        digits(held)
    )
}

/// Leaving an engine, as its user: this install's mark goes; the plugin and the approvals wait (the first install's, else `held`,
/// else the default) go back only when no other install's mark is left.
#[must_use]
pub fn restore(held: Option<&str>, tag: &str) -> String {
    format!(
        "{} {JOINS} rm -f \"$J/{tag}\"; if [ -d \"$J\" ] && [ -n \"$(ls -A \"$J\" | grep -v '^\\.held$')\" ]; then exit 0; fi; v=$(tr -cd 0-9 2>/dev/null < \"$J/.held\"); [ -n \"$v\" ] || v={}; rm -rf \"$J\"; \"$H\" plugins disable boopis >/dev/null 2>&1; rm -rf \"$HOME/.hermes/plugins/boopis\" \"$HOME/.hermes/plugins/boopis.old\"; \"$H\" config set approvals.timeout \"$v\" >/dev/null 2>&1; exit 0",
        crate::places::tunnel::HERMES,
        digits(held)
    )
}

impl Places {
    /// The administrator's login was for the setup only: boopis's own key (never a key file) leaves the login user and the record
    /// forgets that login. `false` when it could not be taken off (removing the server tries again).
    pub(in crate::places) async fn let_go_of_login(&self, root: &Path, server: &Server) -> bool {
        let Some(login) = server
            .set_up
            .as_ref()
            .and_then(|u| u.login_user.clone())
            .filter(|l| *l != server.user)
        else {
            return true;
        };
        if !matches!(server.key, Key::Made { .. }) {
            return true;
        }
        let Ok(public) = super::super::setup::session::public_key(server).await else {
            return false;
        };
        let mut as_login = server.clone();
        as_login.user = login;
        let args = scripts::run_args(
            &as_login,
            &known_hosts(root),
            &scripts::revoke(&public),
            false,
        );
        let done = self.remote.run(&args, &[], SHORT, &|_| {}).await;
        if !done.is_ok_and(|x| x.code == Some(0)) {
            tracing::warn!(server = %server.id, "boopis's key could not be taken off the login user; removing the server tries again");
            return false;
        }
        let id = server.id.clone();
        let forgot = crate::places::Record::update(root, |r| {
            if let Some(u) = r
                .servers
                .iter_mut()
                .find(|s| s.id == id)
                .and_then(|s| s.set_up.as_mut())
            {
                u.login_user = None;
            }
            Ok(())
        });
        forgot.is_ok()
    }

    /// Undo what boopis did on `server`. `true` when the server answered (nothing was left undone that could be done there),
    /// `false` when it could not be reached. A server boopis only joined keeps its engine, its bots and its other users.
    pub(in crate::places) async fn undo_server(&self, root: &Path, server: &Server) -> bool {
        let Some(up) = &server.set_up else {
            return self.undo_first_login(root, server).await;
        };
        self.restore_keys(root).await;
        let kh = known_hosts(root);
        let Ok(public) = super::super::setup::session::public_key(server).await else {
            return true;
        };
        let mut reached = true;
        let run = |who: &str, script: String| {
            let mut as_who = server.clone();
            who.clone_into(&mut as_who.user);
            let mut args = ssh::base_args(&as_who, &kh);
            args.push(format!("sh -c '{}'", script.replace('\'', "'\\''")));
            args
        };
        // the engine's own user first: its settings, then the plugin, and its copy of the key last
        let mut steps: Vec<(String, String)> = Vec::new();
        if !up.own {
            let tag = join_tag(&public);
            steps.push((
                server.user.clone(),
                restore(up.held_before.as_deref(), &tag),
            ));
        }
        // only a key boopis made was put there by boopis; a key file of the person's was theirs already
        if matches!(server.key, Key::Made { .. }) {
            if let Some(login) = up.login_user.as_deref().filter(|l| *l != server.user) {
                steps.push((login.to_owned(), scripts::revoke(&public)));
            }
            steps.push((server.user.clone(), scripts::revoke(&public)));
        }
        for (who, script) in steps {
            let args = run(&who, script);
            let done = self.remote.run(&args, &[], SHORT, &|_| {}).await;
            if !done.is_ok_and(|x| x.code == Some(0)) {
                reached = false;
            }
        }
        reached
    }

    /// A server the one flow left unfinished: the first login may have put boopis's key on the login user, so it comes off.
    /// `true` when it is not there (taken off, or boopis's key does not get in at all); `false` when the server did not answer.
    async fn undo_first_login(&self, root: &Path, server: &Server) -> bool {
        if !server.unfinished || !matches!(server.key, Key::Made { .. }) {
            return true;
        }
        self.restore_keys(root).await;
        let Ok(public) = super::super::setup::session::public_key(server).await else {
            return true;
        };
        let args = scripts::run_args(server, &known_hosts(root), &scripts::revoke(&public), false);
        match self.remote.run(&args, &[], SHORT, &|_| {}).await {
            Ok(x) if x.code == Some(0) => true,
            // boopis's key does not get in: it is not there
            Ok(x) => x.stderr.contains("Permission denied"),
            Err(_) => false,
        }
    }
}
