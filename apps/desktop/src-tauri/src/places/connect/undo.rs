//! Taking boopis's changes off a server when it is removed: its key from the authorized keys, the approvals wait put back, and
//! the plugin of an engine that was there before boopis. A server that does not answer is removed all the same, and says so.

use std::path::Path;

use super::{Places, SHORT, Server, known_hosts, scripts};
use crate::places::{Key, ssh};

/// What putting the approvals wait back runs as the engine's user: the value kept, or the engine's own default (300 s).
fn restore(held: Option<&str>) -> String {
    let value = held.map_or_else(|| "300".to_owned(), |v| v.trim_matches('"').to_owned());
    let value: String = value.chars().filter(char::is_ascii_digit).collect();
    let value = if value.is_empty() {
        "300".to_owned()
    } else {
        value
    };
    format!(
        "{} \"$H\" plugins disable boopis >/dev/null 2>&1; rm -rf \"$HOME/.hermes/plugins/boopis\" \"$HOME/.hermes/plugins/boopis.old\"; \"$H\" config set approvals.timeout {value} >/dev/null 2>&1; exit 0",
        crate::places::tunnel::HERMES
    )
}

impl Places {
    /// Undo what boopis did on `server`. `true` when the server answered (nothing was left undone that could be done there),
    /// `false` when it could not be reached. A server boopis only joined keeps its engine, its bots and its other users.
    pub(in crate::places) async fn undo_server(&self, root: &Path, server: &Server) -> bool {
        let Some(up) = &server.set_up else {
            return true;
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
            steps.push((server.user.clone(), restore(up.held_before.as_deref())));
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
}
