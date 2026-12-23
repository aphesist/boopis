use std::path::PathBuf;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use async_trait::async_trait;
use serde_json::Value;

use super::early::READ_WHEN_USED;
use super::ops::{HermesOps, PluginEntry, Stop};
use super::providers::{
    CHATGPT_PROVIDER, CHATGPT_SUBSCRIPTION, OPENAI_API_PROVIDER, OPENAI_KEY, OPENROUTER_FREE,
};
use super::xai_ways::{SIGNIN_PROVIDER, XAI_SUBSCRIPTION};
use super::{Run, Setup, State};
use crate::error::Result;
use crate::free_tier::FreeTier;
use crate::hermes::GatewayOwner;
use crate::secrets::SecretStore;
use crate::secrets::refs::SecretRef;

#[derive(Clone, Copy)]
pub(crate) struct Taken {
    print: u64,
    at: Instant,
}

pub(crate) fn taken_at_start(ops: &dyn HermesOps, secrets: &dyn SecretStore) -> Option<Taken> {
    use std::hash::{Hash, Hasher};
    let at = Instant::now();
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    (ops.start_print()?, secrets.changes()?).hash(&mut hash);
    let print = hash.finish();
    Some(Taken { print, at })
}

pub(crate) async fn runs_on_what_is_there(ops: &dyn HermesOps, secrets: &dyn SecretStore) -> bool {
    let Some(now) = taken_at_start(ops, secrets) else {
        return false;
    };
    ops.gateway_owner().await == GatewayOwner::ThisRun && ops.vouches().await == Some(now.print)
}

pub(crate) async fn vouch(ops: &dyn HermesOps, taken: Option<Taken>) {
    if let Some(taken) = taken {
        ops.vouch(taken.print, taken.at).await;
    }
}

fn service_of(provider: &str) -> String {
    let scope = match provider {
        CHATGPT_PROVIDER => crate::chatgpt::SCOPE.to_owned(),
        SIGNIN_PROVIDER => crate::xai::SCOPE.to_owned(),
        _ => return SecretRef::provider_key(provider).service(),
    };
    let name = String::new();
    SecretRef { scope, name }.service()
}

fn provider_of(choice: &str) -> &str {
    match choice {
        CHATGPT_SUBSCRIPTION => CHATGPT_PROVIDER,
        XAI_SUBSCRIPTION => SIGNIN_PROVIDER,
        OPENAI_KEY => OPENAI_API_PROVIDER,
        OPENROUTER_FREE => "openrouter",
        pick => pick.split_once('/').map_or(pick, |(provider, _)| provider),
    }
}

async fn lacks_the_key_of(
    provider: &str,
    ops: &dyn HermesOps,
    secrets: &dyn SecretStore,
    renewed: Option<Instant>,
) -> bool {
    let Some(changed) = secrets.changed_at(&service_of(provider)) else {
        return false;
    };
    let launched = ops.launched().await.or(renewed);
    launched.is_none_or(|launched| changed >= launched)
}

#[derive(Default)]
pub(super) struct OnTheEngine {
    pub(super) touched: bool,
    pub(super) settled: bool,
    renewed: Option<Instant>,
}

impl OnTheEngine {
    pub(super) async fn lacks_the_key_of_the_choice(
        &self,
        choice: Option<&str>,
        ops: &dyn HermesOps,
        secrets: &dyn SecretStore,
    ) -> bool {
        let Some(choice) = choice else {
            return false;
        };
        taken_at_start(ops, secrets).is_some()
            && lacks_the_key_of(provider_of(choice), ops, secrets, self.renewed).await
    }
}

pub(super) struct Watched<'a> {
    setup: &'a Setup,
    read_when_used: AtomicBool,
    taken_at_start: AtomicBool,
    renewed: OnceLock<Instant>,
}

impl<'a> Watched<'a> {
    pub(super) fn new(setup: &'a Setup) -> Self {
        Self {
            setup,
            read_when_used: AtomicBool::new(false),
            taken_at_start: AtomicBool::new(false),
            renewed: OnceLock::new(),
        }
    }

    pub(super) fn tell(&self, run: &mut Run, state: &mut State, wrote: bool) {
        let (live, start) = (
            self.read_when_used.load(Ordering::SeqCst),
            self.taken_at_start.load(Ordering::SeqCst),
        );
        let renewed = self.renewed.get().copied();
        if renewed.is_some() {
            state.restart_pending = false;
        }
        state.restart_pending |= start || (wrote && !live && renewed.is_none());
        run.engine.touched |= live;
        run.engine.renewed = renewed;
    }

    fn ops(&self) -> &dyn HermesOps {
        self.setup.ops.as_ref()
    }

    fn wrote(&self, key: &str) {
        if READ_WHEN_USED.contains(&key) {
            self.read_when_used.store(true, Ordering::SeqCst);
        } else {
            self.taken_at_start.store(true, Ordering::SeqCst);
        }
    }

    async fn engine_that_has_the_key_of(&self, provider: &str) -> Result<()> {
        let secrets = self.setup.secrets.as_ref();
        let taken = taken_at_start(self.ops(), secrets);
        let Some(Taken { at, .. }) = taken else {
            return Ok(());
        };
        let renewed = self.renewed.get().copied();
        let lacks = self.taken_at_start.load(Ordering::SeqCst)
            || lacks_the_key_of(provider, self.ops(), secrets, renewed).await;
        if self.ops().gateway_owner().await == GatewayOwner::Nobody {
            self.ops().start_gateway().await?;
        } else if lacks {
            self.setup.stage("restart");
            self.ops().restart_gateway().await?;
            self.setup.stage("models");
        } else {
            return Ok(());
        }
        vouch(self.ops(), taken).await;
        self.taken_at_start.store(false, Ordering::SeqCst);
        self.renewed.get_or_init(|| at);
        Ok(())
    }
}

#[async_trait]
impl HermesOps for Watched<'_> {
    async fn version(&self) -> Result<Option<String>> {
        self.ops().version().await
    }
    fn home(&self) -> PathBuf {
        self.ops().home()
    }
    async fn config_get(&self, key: &str) -> Result<Option<Value>> {
        self.ops().config_get(key).await
    }
    async fn config_set(&self, key: &str, value: &str) -> Result<()> {
        self.wrote(key);
        self.ops().config_set(key, value).await
    }
    async fn config_set_all(&self, writes: &[(String, Value)]) -> Result<()> {
        for (key, _) in writes {
            self.wrote(key);
        }
        self.ops().config_set_all(writes).await
    }
    async fn config_unset(&self, key: &str) -> Result<()> {
        self.wrote(key);
        self.ops().config_unset(key).await
    }
    async fn plugins(&self) -> Result<Vec<PluginEntry>> {
        self.ops().plugins().await
    }
    async fn enable_plugin(&self, name: &str) -> Result<()> {
        self.taken_at_start.store(true, Ordering::SeqCst);
        self.ops().enable_plugin(name).await
    }
    async fn restart_gateway(&self) -> Result<()> {
        self.ops().restart_gateway().await
    }
    async fn stop_gateway(&self) -> Result<bool> {
        self.ops().stop_gateway().await
    }
    async fn start_gateway(&self) -> Result<()> {
        self.ops().start_gateway().await
    }
    async fn working(&self) -> Result<u32> {
        self.ops().working().await
    }
    async fn stop_gateway_when_idle(&self) -> Result<Stop> {
        self.ops().stop_gateway_when_idle().await
    }
    async fn gateway_owner(&self) -> GatewayOwner {
        self.ops().gateway_owner().await
    }
    async fn free_tier_status(&self) -> Result<FreeTier> {
        self.ops().free_tier_status().await
    }
    async fn free_tier_provision(&self) -> Result<FreeTier> {
        self.ops().free_tier_provision().await
    }
    async fn free_models(&self, provider: &str) -> Result<Vec<String>> {
        self.engine_that_has_the_key_of(provider).await?;
        self.ops().free_models(provider).await
    }
    async fn provider_models(&self, provider: &str) -> Result<Vec<String>> {
        self.engine_that_has_the_key_of(provider).await?;
        self.ops().provider_models(provider).await
    }
}
