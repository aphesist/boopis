//! What a set-up server's gateway tells: its bots (`profiles.list` and the plugin's own records), and `approvals.mode` for the
//! H7 check, which is read over SSH because the gateway has no read of settings.

use std::sync::Arc;
use std::time::Instant;

use serde_json::Value;

use super::args::config_args;
use super::{ROSTER_FRESH, Tunneled, gone};
use crate::error::Result;
use crate::gateway::oneshot::Link;
use crate::gateway::remote::approvals::Saved;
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

    /// H7 for a set-up server: its `approvals.mode`, which fails closed (a mode that is off, or one that cannot be read).
    pub async fn tunnel_guard(&self, root: &std::path::Path, id: &str) -> Result<()> {
        let server = Self::tunnel_server(root, id)?;
        let args = config_args(&server, &known_hosts(root), "approvals.mode");
        let said = std::sync::Mutex::new(None::<Value>);
        let on_line = |t: &str| {
            if let Ok(v) = serde_json::from_str::<Value>(t)
                && let Ok(mut s) = said.lock()
            {
                s.get_or_insert(v);
            }
        };
        let exit = self
            .remote
            .run(&args, &[], std::time::Duration::from_secs(30), &on_line)
            .await
            .map_err(|e| gone(e.as_str()))?;
        let mode = said.into_inner().ok().flatten();
        if exit.code != Some(0) || mode.is_none() {
            return Err(gone("approvals.mode could not be read"));
        }
        let saved = Saved {
            timeout: None,
            mode,
        };
        if saved.mode_is_off() {
            return Err(gone("approvals.mode is off on that server"));
        }
        Ok(())
    }
}
