//! App-wide state: one gateway proxy per profile (created on first use), and which proxy each UI connection belongs to.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use crate::config::Limits;
use crate::endpoint::EndpointConfig;
use crate::error::{Error, Result};
use crate::gateway::{ConnectionId, Declare, Hub, LinkStatus};
use crate::hermes::Supervisor;

/// Called for every change of a profile's link status.
pub type StatusEmitter = Arc<dyn Fn(&str, &LinkStatus) + Send + Sync>;

/// A server that runs the engine: its endpoint, when the key names one.
pub type EngineOf = Arc<dyn Fn(&str) -> Option<Arc<dyn crate::endpoint::Endpoint>> + Send + Sync>;

/// Called once for each proxy when it is created, with the proxy and the question "does this profile use the free tier?".
pub type HubObserver = Arc<dyn Fn(&Arc<Hub>, Declare) + Send + Sync>;

/// Called once for each proxy when it is created, with the profile's key and the proxy: the local API listens to every
/// link from here (`ADR-0045`).
pub type HubCreated = Arc<dyn Fn(&str, &Arc<Hub>) + Send + Sync>;

/// The proxies and the connection index.
pub struct Hubs {
    observer: Option<HubObserver>,
    gate: Option<crate::endpoint::Gate>,
    created: Option<HubCreated>,
    engines: Option<EngineOf>,
    supervisor: Arc<Supervisor>,
    limits: Limits,
    emitter: StatusEmitter,
    by_profile: Mutex<HashMap<String, Arc<Hub>>>,
    index: Mutex<HashMap<ConnectionId, String>>,
    next: AtomicU32,
}

impl Hubs {
    /// An empty set over `supervisor`.
    #[must_use]
    pub fn new(supervisor: Arc<Supervisor>, limits: Limits, emitter: StatusEmitter) -> Self {
        Self {
            observer: None,
            gate: None,
            created: None,
            engines: None,
            supervisor,
            limits,
            emitter,
            by_profile: Mutex::new(HashMap::new()),
            index: Mutex::new(HashMap::new()),
            next: AtomicU32::new(1),
        }
    }

    /// Tell `observer` about every proxy created from now on.
    #[must_use]
    pub fn with_observer(mut self, observer: HubObserver) -> Self {
        self.observer = Some(observer);
        self
    }

    /// Make every proxy's link wait at `gate` before it dials (the host closes it while it replaces the gateway's code).
    #[must_use]
    pub fn with_gate(mut self, gate: crate::endpoint::Gate) -> Self {
        self.gate = Some(gate);
        self
    }

    /// Tell `created` about every proxy made from now on, with its profile's key.
    #[must_use]
    pub fn with_created(mut self, created: HubCreated) -> Self {
        self.created = Some(created);
        self
    }

    /// Resolve the key of a server that runs the engine to its endpoint, so its bots attach to that gateway.
    #[must_use]
    pub fn with_engines(mut self, engines: EngineOf) -> Self {
        self.engines = Some(engines);
        self
    }

    /// The proxy for a profile (`None` is the active one), created on first use.
    ///
    /// # Errors
    /// `InvalidInput` for a bad profile name.
    pub fn hub_for(&self, profile: Option<&str>) -> Result<(String, Arc<Hub>)> {
        let key = profile
            .filter(|p| !p.is_empty() && *p != "default")
            .unwrap_or("default")
            .to_owned();
        let mut hubs = self
            .by_profile
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some(h) = hubs.get(&key) {
            return Ok((key, h.clone()));
        }
        // a bot of a server you rent is `server-<slug>/<profile>`: its own hub and socket, which names that profile in each request
        let server = key.split_once('/').map_or(key.as_str(), |(s, _)| s);
        let remote = self.engines.as_ref().and_then(|of| of(server));
        let local_name = !key.contains('/')
            && self
                .supervisor
                .environment()
                .profile_home(Some(&key))
                .is_ok_and(|h| h.exists());
        if remote.is_none() && (key.contains('/') || (key.starts_with("server-") && !local_name)) {
            return Err(Error::InvalidInput(format!("there is no server {server}")));
        }
        let (endpoint, declare) = if let Some(endpoint) = remote {
            // a server's engine: no free-tier declaration, which is this computer's own
            (endpoint, Arc::new(|| false) as Declare)
        } else {
            {
                let endpoint = EndpointConfig::Local {
                    profile: (key != "default").then(|| key.clone()),
                }
                .build(&self.supervisor, &self.limits)?;
                // The free tier works only for a client Hermes counts as its Desktop (a declaration on this link), so the link
                // makes it when, and only when, the user chose the free tier: asked again on every dial.
                let home = self
                    .supervisor
                    .environment()
                    .profile_home((key != "default").then_some(key.as_str()))?;
                (
                    endpoint,
                    Arc::new(move || crate::setup::state::free_tier_chosen(&home)) as Declare,
                )
            }
        };
        let endpoint: Arc<dyn crate::endpoint::Endpoint> = match &self.gate {
            Some(gate) => Arc::new(crate::endpoint::Gated::new(endpoint, gate.clone())),
            None => endpoint,
        };
        let hub = Arc::new(Hub::with_declaration(
            endpoint,
            self.limits.clone(),
            declare.clone(),
        ));
        if let Some(observe) = &self.observer {
            observe(&hub, declare);
        }
        if let Some(created) = &self.created {
            created(&key, &hub);
        }
        let (emit, name, mut rx) = (self.emitter.clone(), key.clone(), hub.watch());
        tokio::spawn(async move {
            loop {
                let status = rx.borrow_and_update().clone();
                emit(&name, &status);
                if rx.changed().await.is_err() {
                    return;
                }
            }
        });
        hubs.insert(key.clone(), hub.clone());
        Ok((key, hub))
    }

    /// A fresh connection id.
    #[must_use]
    pub fn next_id(&self) -> ConnectionId {
        self.next.fetch_add(1, Ordering::Relaxed)
    }

    /// Remember which profile a connection belongs to.
    pub fn register(&self, id: ConnectionId, profile_key: String) {
        self.index
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(id, profile_key);
    }

    /// Let go of the hubs of the server `id` and of each of its bots: their connections close, and the next one dials afresh
    /// (a server removed, added again, or given a new key).
    pub fn evict_server(&self, id: &str) {
        let prefix = format!("{id}/");
        let gone: Vec<Arc<Hub>> = {
            let mut hubs = self
                .by_profile
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            let keys: Vec<String> = hubs
                .keys()
                .filter(|k| *k == id || k.starts_with(&prefix))
                .cloned()
                .collect();
            keys.iter().filter_map(|k| hubs.remove(k)).collect()
        };
        for hub in gone {
            hub.shutdown();
        }
    }

    /// Send a frame on a connection; one opened for a server's bot (`server-<slug>/<profile>`) names that profile in each request.
    pub async fn send(&self, id: ConnectionId, mut frame: serde_json::Value) -> Result<()> {
        let hub = self.route(id)?;
        let key = self
            .index
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&id)
            .cloned();
        let bot = key
            .as_ref()
            .and_then(|k| k.split_once('/'))
            .map(|(_, b)| b.to_owned());
        if bot.is_some() && frame.is_array() {
            // a batch could name another profile in each of its requests
            return Err(Error::InvalidFrame(
                "a server's bot sends one request at a time".into(),
            ));
        }
        crate::gateway::frame::name_profile(&mut frame, bot.as_ref());
        hub.send(id, frame).await
    }

    /// Forget a connection and return its proxy.
    pub fn forget(&self, id: ConnectionId) -> Option<Arc<Hub>> {
        let key = self
            .index
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(&id)?;
        self.by_profile
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&key)
            .cloned()
    }

    /// The proxy a connection belongs to.
    ///
    /// # Errors
    /// `UnknownConnection`.
    pub fn route(&self, id: ConnectionId) -> Result<Arc<Hub>> {
        let key = self
            .index
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&id)
            .cloned()
            .ok_or(Error::UnknownConnection(id))?;
        self.by_profile
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&key)
            .cloned()
            .ok_or(Error::UnknownConnection(id))
    }

    /// Close every UI connection: the main window's page is loading again (a reload, or the watchdog's recovery), so
    /// the connections the old page opened have no reader any more. Their queues would otherwise fill to the hard cap
    /// before they were dropped. The links to the gateway stay up.
    pub fn close_all_connections(&self) -> usize {
        let ids: Vec<ConnectionId> = self
            .index
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .keys()
            .copied()
            .collect();
        for id in &ids {
            if let Some(hub) = self.forget(*id) {
                hub.close(*id);
            }
        }
        ids.len()
    }

    /// The deepest any UI connection's queue went, across every proxy.
    #[must_use]
    pub fn outbox_peak(&self) -> u32 {
        self.by_profile
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .values()
            .map(|h| {
                h.metrics()
                    .outbox_peak
                    .load(std::sync::atomic::Ordering::Relaxed)
            })
            .max()
            .unwrap_or(0)
    }

    /// Stop every proxy (app exit).
    pub fn shutdown(&self) {
        for h in self
            .by_profile
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .values()
        {
            h.shutdown();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hermes::Environment;

    struct Nowhere;
    #[async_trait::async_trait]
    impl crate::endpoint::Endpoint for Nowhere {
        fn kind(&self) -> crate::endpoint::EndpointKind {
            crate::endpoint::EndpointKind::Remote
        }
        async fn connect(&self) -> Result<crate::gateway::link::GatewayConn> {
            Err(Error::Unavailable("test".into()))
        }
    }

    fn hubs() -> Hubs {
        let env = Environment {
            hermes_home: Some("/nonexistent".into()),
            ..Environment::default()
        };
        Hubs::new(
            Arc::new(Supervisor::new(env, Limits::default())),
            Limits::default(),
            Arc::new(|_, _| {}),
        )
    }

    #[tokio::test]
    async fn one_proxy_per_profile_and_connection_ids_are_unique() {
        let h = hubs();
        let (k1, a) = h.hub_for(None).unwrap();
        let (k2, b) = h.hub_for(Some("default")).unwrap();
        assert_eq!((k1.as_str(), k2.as_str()), ("default", "default"));
        assert!(Arc::ptr_eq(&a, &b));
        let (_, c) = h.hub_for(Some("nina")).unwrap();
        assert!(!Arc::ptr_eq(&a, &c));
        assert!(h.hub_for(Some("../x")).is_err());
        let (i1, i2) = (h.next_id(), h.next_id());
        assert_ne!(i1, i2);
        h.register(i1, "default".into());
        assert!(Arc::ptr_eq(&h.route(i1).unwrap(), &a));
        assert_eq!(
            h.route(i2).err().unwrap().code(),
            "hx.host.unknown_connection"
        );
        assert!(h.forget(i1).is_some());
        assert!(h.route(i1).is_err());
    }

    #[tokio::test]
    async fn a_server_key_gets_the_servers_endpoint_not_a_local_profile() {
        let asked = Arc::new(Mutex::new(Vec::new()));
        let seen = asked.clone();
        let h = hubs().with_engines(Arc::new(move |id| {
            seen.lock().unwrap().push(id.to_owned());
            (id == "server-build-box")
                .then(|| Arc::new(Nowhere) as Arc<dyn crate::endpoint::Endpoint>)
        }));
        let (key, _) = h.hub_for(Some("server-build-box")).unwrap();
        assert_eq!(key, "server-build-box");
        h.hub_for(Some("nina")).unwrap();
        assert_eq!(*asked.lock().unwrap(), ["server-build-box", "nina"]);
    }

    #[tokio::test]
    async fn each_bot_of_a_server_has_its_own_hub_and_none_is_made_without_a_server() {
        let h = hubs().with_engines(Arc::new(|id| {
            (id == "server-build-box")
                .then(|| Arc::new(Nowhere) as Arc<dyn crate::endpoint::Endpoint>)
        }));
        let (k1, a) = h.hub_for(Some("server-build-box/iris")).unwrap();
        let (_, b) = h.hub_for(Some("server-build-box/moss")).unwrap();
        let (_, whole) = h.hub_for(Some("server-build-box")).unwrap();
        assert_eq!(k1, "server-build-box/iris");
        assert!(!Arc::ptr_eq(&a, &b) && !Arc::ptr_eq(&a, &whole));
        // the same bot gets the same hub again
        assert!(Arc::ptr_eq(
            &a,
            &h.hub_for(Some("server-build-box/iris")).unwrap().1
        ));
        // a server that is not kept never gets a local hub, with or without a bot
        assert!(h.hub_for(Some("server-gone")).is_err());
        assert!(h.hub_for(Some("server-gone/iris")).is_err());
    }

    #[tokio::test]
    async fn a_server_let_go_loses_its_hubs_and_the_next_one_is_new() {
        let h = hubs().with_engines(Arc::new(|id| {
            (id == "server-build-box")
                .then(|| Arc::new(Nowhere) as Arc<dyn crate::endpoint::Endpoint>)
        }));
        let (_, a) = h.hub_for(Some("server-build-box/iris")).unwrap();
        let (_, whole) = h.hub_for(Some("server-build-box")).unwrap();
        let (_, other) = h
            .hub_for(Some("server-build-box-2"))
            .unwrap_or_else(|_| h.hub_for(None).unwrap());
        h.evict_server("server-build-box");
        assert!(!Arc::ptr_eq(
            &a,
            &h.hub_for(Some("server-build-box/iris")).unwrap().1
        ));
        assert!(!Arc::ptr_eq(
            &whole,
            &h.hub_for(Some("server-build-box")).unwrap().1
        ));
        // a server whose name only starts like it is left alone
        assert!(Arc::ptr_eq(
            &other,
            &h.hub_for(Some("server-build-box-2"))
                .unwrap_or_else(|_| h.hub_for(None).unwrap())
                .1
        ));
    }

    #[tokio::test]
    async fn a_server_bot_sends_one_request_at_a_time() {
        let h = hubs().with_engines(Arc::new(|id| {
            (id == "server-build-box")
                .then(|| Arc::new(Nowhere) as Arc<dyn crate::endpoint::Endpoint>)
        }));
        let (key, _) = h.hub_for(Some("server-build-box/iris")).unwrap();
        let id = h.next_id();
        h.register(id, key);
        let batch = serde_json::json!([{"jsonrpc": "2.0", "id": 1, "method": "a", "params": {"profile": "moss"}}]);
        assert!(matches!(
            h.send(id, batch).await,
            Err(Error::InvalidFrame(_))
        ));
    }
}
