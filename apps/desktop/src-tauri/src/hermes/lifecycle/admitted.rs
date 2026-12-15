//! Whether the channels serve the gateway the host is attached to (ADR-0061, addendum of 15 December 2026).

use std::path::Path;

use super::Supervisor;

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
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::super::tests::{Started, fake_hermes, serve_identify};
    use crate::config::Limits;
    use crate::hermes::Supervisor;
    use crate::secrets::PeerPolicy;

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
