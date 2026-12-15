//! What a set-up server's gateway tells: its bots (`profiles.list` and the plugin's own records), and `approvals.mode` for the
//! H7 check, which is read over SSH because the gateway has no read of settings.

use std::sync::Arc;
use std::time::Instant;

use serde_json::Value;

use super::args::config_args;
use super::{ROSTER_FRESH, Tunneled, gone};
use crate::error::Result;
use crate::gateway::oneshot::Link;
use crate::places::engine::read_roster;
use crate::places::{Places, known_hosts};

impl Places {
    /// The bots of the set-up server `id`, `{profiles, bots}`, reused for a short while.
    pub async fn tunnel_roster(
        self: &Arc<Self>,
        root: &std::path::Path,
        id: &str,
    ) -> Result<Value> {
        Self::tunnel_server(root, id)?;
        let fresh = self.tunnels.rosters.lock().ok().and_then(|m| {
            m.get(id)
                .filter(|(t, _)| t.elapsed() < ROSTER_FRESH)
                .map(|(_, v)| v.clone())
        });
        if let Some(v) = fresh {
            return Ok(v);
        }
        let limits = &self.tunnels.limits;
        let endpoint = Tunneled::new(Arc::clone(self), root, id);
        let mut link = Link::open(
            &endpoint,
            false,
            limits.max_inbound_frame,
            limits.cli_timeout,
        )
        .await?;
        let got = read_roster(&mut link).await?;
        if let Ok(mut m) = self.tunnels.rosters.lock() {
            m.insert(id.to_owned(), (Instant::now(), got.clone()));
        }
        Ok(got)
    }

    /// H7 for a set-up server: its `approvals.mode` is read over SSH, and only `manual` and `smart` (the engine's two modes that
    /// ask [V `_VALID_MODES`]) pass, as the exact JSON strings. Anything else, or a value that cannot be read, refuses.
    pub async fn tunnel_guard(&self, root: &std::path::Path, id: &str) -> Result<()> {
        let server = Self::tunnel_server(root, id)?;
        self.approvals_ask(root, &server).await
    }

    /// The H7 check of [`Places::tunnel_guard`] for `server` as it is given (a join checks it before it is recorded).
    pub(in crate::places) async fn approvals_ask(
        &self,
        root: &std::path::Path,
        server: &crate::places::Server,
    ) -> Result<()> {
        let mut random = [0_u8; 8];
        getrandom::fill(&mut random).map_err(|e| gone(&e.to_string()))?;
        let mark = format!("boopis-{}", hex::encode(random));
        let args = config_args(server, &known_hosts(root), "approvals.mode", &mark);
        let lines = std::sync::Mutex::new(Vec::<String>::new());
        let on_line = |t: &str| {
            if let Ok(mut l) = lines.lock() {
                l.push(t.trim().to_owned());
            }
        };
        let exit = self
            .remote
            .run(&args, &[], std::time::Duration::from_secs(30), &on_line)
            .await
            .map_err(|e| gone(e.as_str()))?;
        let lines = lines.into_inner().unwrap_or_default();
        if exit.code != Some(0) {
            return Err(gone("approvals.mode could not be read"));
        }
        match marked(&lines, &mark).as_deref() {
            Some("manual" | "smart") => Ok(()),
            _ => Err(gone(
                "approvals.mode is off or not one the app knows on that server",
            )),
        }
    }
}

/// The one string value between the two marks, when the output has exactly that and nothing else between them.
pub(super) fn marked(lines: &[String], mark: &str) -> Option<String> {
    let from = lines.iter().position(|l| l == mark)?;
    let to = from + 1 + lines[from + 1..].iter().position(|l| l == mark)?;
    match &lines[from + 1..to] {
        [one] => match serde_json::from_str::<Value>(one).ok()? {
            Value::String(s) => Some(s),
            _ => None,
        },
        _ => None,
    }
}
