use std::path::Path;
use std::time::Instant;

use super::{EndpointInfo, GatewayOwner, Supervisor, control};
use crate::error::{Error, Result};

impl Supervisor {
    pub(crate) async fn settled_gateway_owner(&self, home: &Path) -> GatewayOwner {
        let _turn = self.turn.lock().await;
        self.gateway_owner(home).await
    }

    pub(super) async fn started_since(&self, home: &Path, asked: Instant) -> bool {
        self.launched(home).await.is_some_and(|at| at >= asked) && self.gateway_admitted(home).await
    }

    pub(super) async fn ensure_held(&self, home: &Path) -> Result<EndpointInfo> {
        let info = self.info().await?;
        let mut verdict = self
            .run_verdict(&info, home, &["gateway", "ensure", "--json"])
            .await?;
        if let Some((client, gateway)) = verdict
            .code_mismatch()
            .map(|(c, g)| (c.to_owned(), g.to_owned()))
        {
            if !self.gateway_owner(home).await.is_boopis() {
                tracing::warn!(
                    client,
                    gateway,
                    "the gateway runs older code than Hermes and boopis did not start it; leaving it running"
                );
                return Err(Error::Incompatible(
                    "the gateway runs older code than the installed engine, and boopis did not start it, so it was left \
                     running; restart it to use the installed code"
                        .into(),
                ));
            }
            tracing::info!(
                client,
                gateway,
                "the gateway runs older code than Hermes; restarting it"
            );
            self.cli
                .run(
                    &info.binary,
                    home,
                    &["gateway", "stop", "--yes"],
                    self.limits.cli_timeout,
                )
                .await?;
            verdict = self
                .run_verdict(&info, home, &["gateway", "ensure", "--json"])
                .await?;
            if verdict.code_mismatch().is_some() {
                return Err(Error::Incompatible(
                    "the Hermes gateway still runs older code after a restart".into(),
                ));
            }
        }
        if verdict.state != "ready" {
            return Err(verdict.refusal());
        }
        self.note_started_gateway(home).await;
        if let Ok(mut done) = self.ensured.lock() {
            done.insert(home.to_path_buf());
        }
        Ok(verdict.endpoint.unwrap_or_default())
    }

    pub(super) async fn restart_held(&self, home: &Path, interrupt: bool) -> Result<EndpointInfo> {
        self.stop_held(home, interrupt).await?;
        self.ensure_held(home).await
    }

    pub(super) async fn stop_held(&self, home: &Path, interrupt: bool) -> Result<bool> {
        if let Ok(mut all) = self.vouched.lock() {
            all.remove(home);
        }
        let info = self.info().await?;
        let args: &[&str] = if interrupt {
            &["gateway", "stop", "--yes"]
        } else {
            &["gateway", "stop"]
        };
        let stopped = self
            .cli
            .run(&info.binary, home, args, self.limits.cli_timeout)
            .await;
        if !interrupt && stopped.is_ok_and(|o| o.code != 0) && control::identify(home).await.is_ok()
        {
            return Err(Error::Connector(
                "hx.connectors.busy",
                "a turn is still running, so boopis did not restart".into(),
            ));
        }
        let deadline = tokio::time::Instant::now() + self.limits.gateway_stop_wait;
        while control::identify(home).await.is_ok() && tokio::time::Instant::now() < deadline {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
        if let Ok(mut done) = self.ensured.lock() {
            done.remove(home);
        }
        Ok(control::identify(home).await.is_err())
    }

    pub(super) async fn ensure_if_needed_held(&self, home: &Path) -> Result<()> {
        if self.is_ensured(home) {
            return Ok(());
        }
        let info = self.info().await?;
        if let Ok((identity, socket)) = self.identify_for(home).await {
            if socket == home
                && let Some(theirs) = identity.stale_home(home)
            {
                tracing::warn!(home = %home.display(), serves = %theirs, "the gateway on this home's socket serves a folder that no longer exists; restarting it");
                return self.restart_held(home, true).await.map(|_| ());
            }
            self.note_gateway(&identity);
            if self.refused(&identity) {
                self.readmit_held(&socket).await?;
                if self.is_ensured(home) {
                    return Ok(());
                }
                return self.ensure_held(home).await.map(|_| ());
            }
            let settled = identity.state == "ready"
                && match (
                    identity.endpoint.code_sha.as_deref(),
                    info.stamp.as_ref().and_then(|s| s.commit.as_deref()),
                ) {
                    (None, _) => true,
                    (Some(g), Some(c)) => g.starts_with(c) || c.starts_with(g),
                    (Some(_), None) => false,
                };
            if settled {
                if let Ok(mut done) = self.ensured.lock() {
                    done.insert(home.to_path_buf());
                }
                return Ok(());
            }
        }
        self.ensure_held(home).await?;
        let Ok((identity, socket)) = self.identify_for(home).await else {
            return Ok(());
        };
        self.note_gateway(&identity);
        if self.refused(&identity) {
            self.readmit_held(&socket).await?;
        }
        Ok(())
    }
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use std::os::unix::fs::PermissionsExt;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU32, Ordering};

    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    use super::super::tests::Started;
    use crate::config::Limits;
    use crate::hermes::{Environment, GatewayOwner, Supervisor};
    use crate::secrets::PeerPolicy;

    const ENGINE: &str = r#"#!/bin/sh
log() { echo "$1" >> "$HERMES_HOME/calls"; }
case "$1 $2" in
  "--version ") echo 'Hermes Agent v0.23.2 (x)';;
  "gateway ensure"|"gateway attach")
    log "start>"; sleep 0.2; date +%s%N > "$HERMES_HOME/instance"; log "<start"
    echo '{"state":"ready","endpoint":{}}';;
  "gateway stop") log "stop>"; sleep 0.1; rm -f "$HERMES_HOME/instance"; log "<stop";;
esac
"#;

    fn environment(dir: &std::path::Path) -> Environment {
        Environment {
            hermes_home: Some(dir.join("home").display().to_string()),
            home_dir: Some(dir.to_path_buf()),
            path: std::env::join_paths([dir.join("bin"), "/usr/bin".into(), "/bin".into()]).ok(),
            ..Environment::default()
        }
    }

    fn engine(dir: &std::path::Path) -> std::io::Result<(Arc<Supervisor>, std::path::PathBuf)> {
        let (bin, home) = (dir.join("bin"), dir.join("home"));
        for d in [&bin, &home] {
            std::fs::create_dir_all(d)?;
        }
        std::fs::write(bin.join("hermes"), ENGINE)?;
        let mode = std::fs::Permissions::from_mode;
        std::fs::set_permissions(bin.join("hermes"), mode(0o755))?;
        std::fs::set_permissions(&home, mode(0o700))?;
        let listener = tokio::net::UnixListener::bind(home.join("gateway.sock"))?;
        let at = home.join("instance");
        tokio::spawn(async move {
            while let Ok((s, _)) = listener.accept().await {
                let Ok(instance) = std::fs::read_to_string(&at) else {
                    continue;
                };
                let (r, mut w) = s.into_split();
                let mut line = String::new();
                let _ = BufReader::new(r).read_line(&mut line).await;
                let answer = serde_json::json!({"ok": true, "protocol": 1, "id": 1,
                    "result": {"state": "ready", "instance_id": instance.trim()}});
                let _ = w.write_all(format!("{answer}\n").as_bytes()).await;
            }
        });
        Ok((
            Arc::new(Supervisor::new(environment(dir), Limits::default())),
            home,
        ))
    }

    fn calls(home: &std::path::Path) -> Vec<String> {
        let text = std::fs::read_to_string(home.join("calls")).unwrap_or_default();
        text.lines().map(str::to_owned).collect()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn starts_and_stops_asked_for_at_once_take_turns_and_one_start_serves_them_all() {
        let dir = tempfile::tempdir().unwrap();
        let (sup, home) = engine(dir.path()).unwrap();
        sup.ensure_if_needed(&home).await.unwrap();
        std::fs::remove_file(home.join("calls")).unwrap();
        let failed = Arc::new(AtomicU32::new(0));
        let mut all = Vec::new();
        for i in 0..6 {
            let (sup, home, failed) = (sup.clone(), home.clone(), failed.clone());
            all.push(tokio::spawn(async move {
                let done = match i % 3 {
                    0 => sup.restart(&home, true).await.map(|_| ()),
                    1 => sup.restart(&home, false).await.map(|_| ()),
                    _ => sup.ensure_if_needed(&home).await,
                };
                if done.is_err() {
                    failed.fetch_add(1, Ordering::SeqCst);
                }
            }));
        }
        for one in all {
            one.await.unwrap();
        }
        let calls = calls(&home);
        for pair in calls.chunks(2) {
            assert_eq!(
                pair[0].trim_end_matches('>'),
                pair[1].trim_start_matches('<'),
                "one at a time: {calls:?}"
            );
        }
        let stops = calls.iter().filter(|c| *c == "stop>").count();
        assert_eq!((stops, failed.load(Ordering::SeqCst)), (1, 0), "{calls:?}");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_engine_the_last_run_was_still_starting_is_started_again_by_this_one() {
        const TOKEN: &str = "BOOPIS_HOST_SECRETS_TOKEN";
        let dir = tempfile::tempdir().unwrap();
        let (_, home) = engine(dir.path()).unwrap();
        let table = Arc::new(Started::default());
        let holds = |table: &Started, token: &str| {
            let mut all = table.0.lock().unwrap();
            all.insert(std::process::id(), vec![format!("{TOKEN}={token}")]);
        };
        holds(&table, "last-run");
        let peers = PeerPolicy::with_procs(table.clone()).holding(format!("{TOKEN}=now"));
        let (stopped, now) = (home.clone(), table.clone());
        tokio::spawn(async move {
            while !calls(&stopped).iter().any(|c| c == "stop>") {
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
            }
            holds(&now, "now");
        });
        let sup = Supervisor::new(environment(dir.path()), Limits::default())
            .with_procs(table)
            .with_secret_channel(Vec::new(), Arc::new(peers));
        assert!(
            super::super::control::identify(&home).await.is_err(),
            "it does not answer yet"
        );
        sup.ensure_if_needed(&home).await.unwrap();
        assert_eq!(
            calls(&home),
            ["start>", "<start", "stop>", "<stop", "start>", "<start"]
        );
        assert!(sup.gateway_admitted(&home).await);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn who_runs_the_engine_is_answered_after_a_start_in_progress() {
        let dir = tempfile::tempdir().unwrap();
        let (sup, home) = engine(dir.path()).unwrap();
        let starting = tokio::spawn({
            let (sup, home) = (sup.clone(), home.clone());
            async move { sup.ensure_if_needed(&home).await }
        });
        while calls(&home).is_empty() {
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
        assert_eq!(sup.gateway_owner(&home).await, GatewayOwner::Nobody);
        assert_ne!(sup.settled_gateway_owner(&home).await, GatewayOwner::Nobody);
        starting.await.unwrap().unwrap();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_restart_asked_for_after_a_start_is_done() {
        let dir = tempfile::tempdir().unwrap();
        let (sup, home) = engine(dir.path()).unwrap();
        sup.restart(&home, true).await.unwrap();
        sup.restart(&home, true).await.unwrap();
        let stops = calls(&home).iter().filter(|c| *c == "stop>").count();
        assert_eq!(stops, 2);
    }
}
