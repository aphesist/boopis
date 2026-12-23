//! Whether the channels serve the gateway the host is attached to (ADR-0061, addendum of 15 December 2026).

use std::path::Path;

use super::{Supervisor, control};
use crate::error::{Error, Result};

impl Supervisor {
    /// Whether the channels serve the gateway answering for `home` (the peer policy's own `admit`): not one an earlier run
    /// left up. `true` when there is nothing a restart could change: no channel, no gateway ready, no pid.
    pub async fn gateway_admitted(&self, home: &Path) -> bool {
        let Some(peers) = &self.channel else {
            return true;
        };
        let Ok((identity, _)) = self.identify_for(home).await else {
            return true;
        };
        let Some(pid) = identity.pid.filter(|_| identity.state == "ready") else {
            return true;
        };
        self.note_gateway(&identity);
        peers.admit(Some(pid)).is_ok()
    }

    /// The ready gateway on `home`'s socket, noted. One an earlier run left up is restarted under this run first; when that
    /// fails it reads as stopped, so the page offers the stopped engine's Try again, which restarts it again.
    pub(super) async fn ready_identity(&self, home: &Path) -> Option<control::Identify> {
        let identity = control::identify(home)
            .await
            .ok()
            .filter(|i| i.state == "ready")?;
        self.note_gateway(&identity);
        if !self.refused(&identity) {
            return Some(identity);
        }
        let _turn = self.turn.lock().await;
        let identity = control::identify(home).await.ok()?;
        if self.refused(&identity)
            && let Err(e) = self.readmit_held(home).await
        {
            tracing::warn!(error = %e, "the gateway an earlier run left up did not restart under this run");
        }
        control::identify(home)
            .await
            .ok()
            .filter(|i| i.state == "ready" && !self.refused(i))
    }

    /// Whether `identity` is a ready gateway the channels refuse (noted already): one an earlier run left up, with that
    /// run's token. Such a gateway is of no use to this run: it can get no secret and cannot reach the host.
    pub(in crate::hermes) fn refused(&self, identity: &control::Identify) -> bool {
        let (Some(peers), Some(pid)) = (&self.channel, identity.pid) else {
            return false;
        };
        identity.state == "ready" && peers.admit(Some(pid)).is_err()
    }

    /// Restart the gateway on `socket` under this run's token ([`Supervisor::restart`] with `--yes`, its bounded wait) and
    /// check the channels serve the new one; `Unavailable` when not. Work on the refused gateway is interrupted.
    pub(super) async fn readmit_held(&self, socket: &Path) -> Result<()> {
        let working = control::active_work(socket)
            .await
            .ok()
            .flatten()
            .unwrap_or(0);
        if working > 0 {
            tracing::info!(
                working,
                "the gateway was started by an earlier run, so the channels refuse it; restarting it under this run, \
                 which interrupts its running work (unadmitted, it could not serve that work's secrets or approvals)"
            );
        } else {
            tracing::info!(
                "the gateway was started by an earlier run, so the channels refuse it; restarting it under this run"
            );
        }
        // the launch page says what it waits for: the engine starting again, as on a first launch
        crate::hermes::progress::stage("restart");
        self.restart_held(socket, true).await?;
        if self.gateway_admitted(socket).await {
            Ok(())
        } else {
            // not settled: the next attach (the page's Try again) restarts it again instead of attaching to it
            if let Ok(mut done) = self.ensured.lock() {
                done.remove(socket);
            }
            Err(Error::Unavailable(
                "the engine was restarted and is still not one this run started".into(),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::super::tests::{Started, fake_hermes, serve_identify};
    use crate::config::Limits;
    use crate::hermes::{GatewayState, Supervisor};
    use crate::secrets::PeerPolicy;

    const TOKEN: &str = "BOOPIS_HOST_SECRETS_TOKEN";

    /// A supervisor holding this run's token `now`, over a gateway (this test's pid) started with `token`, whose `gateway
    /// stop` is short: the fake gateway keeps answering, so the bounded wait runs out.
    #[cfg(unix)]
    fn over(dir: &std::path::Path, token: &str) -> (Supervisor, Arc<Started>) {
        let env = fake_hermes(dir, "Hermes Agent v0.23.2 (x)", r#"{"state":"ready"}"#);
        let table = Arc::new(Started::default());
        table
            .0
            .lock()
            .unwrap()
            .insert(std::process::id(), vec![format!("{TOKEN}={token}")]);
        let peers = Arc::new(PeerPolicy::with_procs(table.clone()).holding(format!("{TOKEN}=now")));
        let limits = Limits {
            gateway_stop_wait: std::time::Duration::from_millis(100),
            ..Limits::default()
        };
        let sup = Supervisor::new(env, limits)
            .with_procs(table.clone())
            .with_secret_channel(Vec::new(), peers);
        (sup, table)
    }

    fn stops(home: &std::path::Path) -> usize {
        std::fs::read_to_string(home.join("stops")).map_or(0, |s| s.lines().count())
    }

    /// The restart comes up under this run's token: the table says so once `gateway stop` has run.
    #[cfg(unix)]
    fn restarted_under_this_run(home: &std::path::Path, table: &Arc<Started>) {
        let (home, table) = (home.to_path_buf(), table.clone());
        tokio::spawn(async move {
            while stops(&home) == 0 {
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
            }
            table
                .0
                .lock()
                .unwrap()
                .insert(std::process::id(), vec![format!("{TOKEN}=now")]);
        });
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_attach_to_an_earlier_runs_gateway_restarts_it_and_then_admits_it() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let (sup, table) = over(dir.path(), "old");
        let _gateway = serve_identify(&home);
        restarted_under_this_run(&home, &table);
        sup.ensure_if_needed(&home).await.unwrap();
        assert_eq!(stops(&home), 1, "restarted once, with --yes");
        assert!(sup.gateway_admitted(&home).await);
        assert!(sup.is_ensured(&home));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_restart_that_does_not_admit_the_gateway_ends_plainly_and_try_again_restarts_again() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let (sup, _table) = over(dir.path(), "old");
        let _gateway = serve_identify(&home);
        let e = sup.ensure_if_needed(&home).await.unwrap_err();
        assert_eq!(
            e.code(),
            "hx.engine.unavailable",
            "the stopped engine's words"
        );
        assert_eq!(stops(&home), 1, "one bounded try, no endless wait");
        sup.ensure_if_needed(&home).await.unwrap_err();
        assert_eq!(stops(&home), 2, "Try again restarts, it does not re-attach");
        let st = sup.status(None).await;
        assert_eq!(
            st.gateway,
            GatewayState::Stopped,
            "refused reads as stopped"
        );
        assert_eq!(stops(&home), 3);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_status_of_an_earlier_runs_gateway_restarts_it_and_reads_running() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let (sup, table) = over(dir.path(), "old");
        let _gateway = serve_identify(&home);
        restarted_under_this_run(&home, &table);
        assert_eq!(sup.status(None).await.gateway, GatewayState::Running);
        assert_eq!(stops(&home), 1);
        assert!(sup.gateway_admitted(&home).await);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_admitted_gateway_is_never_restarted() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        let (sup, _table) = over(dir.path(), "now");
        let _gateway = serve_identify(&home);
        sup.ensure_if_needed(&home).await.unwrap();
        assert_eq!(sup.status(None).await.gateway, GatewayState::Running);
        assert_eq!(stops(&home), 0);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn only_a_gateway_started_with_this_runs_token_is_admitted_to_the_channels() {
        let dir = tempfile::tempdir().unwrap();
        let env = fake_hermes(dir.path(), "Hermes Agent v0.23.2 (x)", "{}");
        let home = dir.path().join("home");
        let me = std::process::id();
        let table = Arc::new(Started::default());
        let sup = || {
            let peers = Arc::new(
                PeerPolicy::with_procs(table.clone())
                    .holding("BOOPIS_HOST_SECRETS_TOKEN=now".into()),
            );
            Supervisor::new(env.clone(), Limits::default())
                .with_procs(table.clone())
                .with_secret_channel(Vec::new(), peers)
        };
        assert!(
            sup().gateway_admitted(&home).await,
            "nothing answers: nothing to restart"
        );
        let _gateway = serve_identify(&home);
        // the app was quit and opened again: the gateway holds the earlier run's token
        table
            .0
            .lock()
            .unwrap()
            .insert(me, vec!["BOOPIS_HOST_SECRETS_TOKEN=old".to_owned()]);
        assert!(!sup().gateway_admitted(&home).await);
        table
            .0
            .lock()
            .unwrap()
            .insert(me, vec!["BOOPIS_HOST_SECRETS_TOKEN=now".to_owned()]);
        assert!(sup().gateway_admitted(&home).await, "this run's own");
        // no channel: nothing this run could refuse
        assert!(
            Supervisor::new(env.clone(), Limits::default())
                .gateway_admitted(&home)
                .await
        );
    }
}
