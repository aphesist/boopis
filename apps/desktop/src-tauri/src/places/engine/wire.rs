//! How the host asks a server's engine: the trait the tests answer, the real wire, and the stored endpoint a hub dials.

use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{Value, json};

use super::{
    AccessKey, Endpoint, GatewayConn, Limits, Link, Origin, Remote, SecretStore, UNREACHABLE,
    access_account, kept, refused_set,
};
use super::{Error, Result, SECRET_SERVICE, remote};

/// What the host asks of a server's engine. A trait so the tests answer it; [`Wire`] is the real one.
#[async_trait]
pub trait Servers: Send + Sync + 'static {
    /// Is there an engine at `origin` with its gate on?
    async fn probe(&self, origin: &Origin) -> Result<remote::Status>;
    /// Whether `key` is accepted there, and the version of boopis's plugin on that engine (none when it has none).
    async fn plugin(&self, origin: &Origin, key: &AccessKey) -> Result<Option<String>>;
    /// Its bots as the engine lists them (`profiles.list`) and as the plugin reads them (`plugin.boopis.bots.read`).
    async fn roster(&self, origin: &Origin, key: &AccessKey) -> Result<Value>;
    /// What the server saved of `approvals` itself (`timeout`, `mode`).
    async fn approvals(&self, origin: &Origin, key: &AccessKey)
    -> Result<remote::approvals::Saved>;
    /// Write `approvals.timeout`, and no other key.
    async fn hold(&self, origin: &Origin, key: &AccessKey, value: &Value) -> Result<()>;
}

/// The real thing: HTTPS and the gateway, with the certificate checked.
pub struct Wire {
    limits: Limits,
    /// The last roster of each server, with the key it was read by: the bots are polled, a socket is not opened for each poll.
    rosters: Rosters,
}

/// The rosters read lately, by server address: reused while fresh and read by the same key.
#[derive(Default)]
pub struct Rosters(
    std::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, AccessKey, Value)>>,
);

impl Rosters {
    /// The roster of `at` read by `key` less than [`ROSTER_FRESH`] ago.
    #[must_use]
    pub fn get(&self, at: &str, key: &AccessKey) -> Option<Value> {
        let m = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        m.get(at)
            .filter(|(t, k, _)| t.elapsed() < ROSTER_FRESH && k == key)
            .map(|(_, _, v)| v.clone())
    }

    /// Keep `roster` of `at`, read by `key`, as of now.
    pub fn put(&self, at: String, key: &AccessKey, roster: &Value) {
        let mut m = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        m.insert(at, (std::time::Instant::now(), key.clone(), roster.clone()));
    }
}

/// How long a roster is reused.
const ROSTER_FRESH: std::time::Duration = std::time::Duration::from_secs(30);
/// The most bots a server's roster lists.
const MAX_BOTS: usize = 200;

/// A profile name a server may send: what the engine itself makes (`[a-z0-9_-]`, 1 to 64), so it is safe in a bot's key.
#[must_use]
pub fn profile_name_ok(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
}

/// A server's roster as the app may take it: rows with a safe name, at most [`MAX_BOTS`] of each kind.
#[must_use]
pub fn clean_roster(profiles: &Value, bots: &Value) -> Value {
    let keep = |v: &Value| -> Vec<Value> {
        v.as_array()
            .into_iter()
            .flatten()
            .filter(|r| {
                r.get("name")
                    .and_then(Value::as_str)
                    .is_some_and(profile_name_ok)
            })
            .take(MAX_BOTS)
            .cloned()
            .collect()
    };
    json!({"profiles": keep(profiles), "bots": keep(bots)})
}

/// A server's bots over an open link: `profiles.list`, and the plugin's own records when it has any.
pub async fn read_roster(link: &mut Link) -> Result<Value> {
    let fail = |what: &str, code: i64, message: &str| {
        kept(
            Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
            format!("{what}: {code} {message}"),
        )
    };
    let profiles = link
        .call_rpc("profiles.list", &json!({"include_sessions": true}))
        .await?
        .map_err(|f| fail("profiles.list", f.code, &f.message))?;
    // a server with no boopis on it has no records: its bots are the engine's own, shown as they are
    let bots = link
        .call_rpc("plugin.boopis.bots.read", &json!({}))
        .await?
        .unwrap_or_else(|_| json!({"bots": []}));
    Ok(clean_roster(&profiles["profiles"], &bots["bots"]))
}

impl Wire {
    /// Over these limits (the timeouts and the frame size of every other link).
    #[must_use]
    pub fn new(limits: Limits) -> Self {
        Self {
            limits,
            rosters: Rosters::default(),
        }
    }

    async fn link(&self, origin: &Origin, key: &AccessKey) -> Result<Link> {
        let remote = Remote::new(origin.clone(), key.clone(), self.limits.clone())?;
        Link::open(
            &remote,
            false,
            self.limits.max_inbound_frame,
            self.limits.cli_timeout,
        )
        .await
    }
}

#[async_trait]
impl Servers for Wire {
    async fn probe(&self, origin: &Origin) -> Result<remote::Status> {
        let (origin, timeout) = (origin.clone(), self.limits.cli_timeout);
        tokio::task::spawn_blocking(move || {
            let trust = remote::Trust::platform()?;
            remote::probe(&remote::Tls::new(timeout, trust.http_config()), &origin)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }

    async fn plugin(&self, origin: &Origin, key: &AccessKey) -> Result<Option<String>> {
        let mut link = self.link(origin, key).await?;
        // `hermes serve` has no session authority, so it serves no `plugin.*` call: the version is read from the plugin listing
        match link.call_rpc("plugins.list", &json!({})).await? {
            Ok(v) => Ok(v
                .get("plugins")
                .and_then(Value::as_array)
                .and_then(|rows| {
                    rows.iter()
                        .find(|r| r.get("name").and_then(Value::as_str) == Some("boopis"))
                })
                .and_then(|r| r.get("version").and_then(Value::as_str))
                .map(str::to_owned)),
            Err(f) => Err(kept(
                Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
                format!("plugins.list: {} {}", f.code, f.message),
            )),
        }
    }

    async fn roster(&self, origin: &Origin, key: &AccessKey) -> Result<Value> {
        let at = origin.to_string();
        if let Some(v) = self.rosters.get(&at, key) {
            return Ok(v);
        }
        let mut link = self.link(origin, key).await?;
        let got = read_roster(&mut link).await?;
        self.rosters.put(at, key, &got);
        Ok(got)
    }

    async fn approvals(
        &self,
        origin: &Origin,
        key: &AccessKey,
    ) -> Result<remote::approvals::Saved> {
        let (origin, key, timeout) = (origin.clone(), key.clone(), self.limits.cli_timeout);
        tokio::task::spawn_blocking(move || {
            let tls = remote::Tls::new(timeout, remote::Trust::platform()?.http_config());
            remote::approvals::read(&tls, &origin, &key)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }

    async fn hold(&self, origin: &Origin, key: &AccessKey, value: &Value) -> Result<()> {
        let (origin, key, value, timeout) = (
            origin.clone(),
            key.clone(),
            value.clone(),
            self.limits.cli_timeout,
        );
        tokio::task::spawn_blocking(move || {
            let tls = remote::Tls::new(timeout, remote::Trust::platform()?.http_config());
            remote::approvals::write(&tls, &origin, &key, &value)
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
    }
}

/// The engine of a stored server: the key is read from the secret store when a link dials, not before, and not kept.
pub struct Stored {
    id: String,
    origin: Origin,
    store: Arc<dyn SecretStore>,
    account: String,
    limits: Limits,
}

impl Stored {
    /// The server `id` at `origin`, whose key is in `store`.
    #[must_use]
    pub fn new(origin: Origin, store: Arc<dyn SecretStore>, id: &str, limits: Limits) -> Self {
        Self {
            id: id.to_owned(),
            origin,
            store,
            account: access_account(id),
            limits,
        }
    }
}

#[async_trait]
impl Endpoint for Stored {
    fn kind(&self) -> crate::endpoint::EndpointKind {
        crate::endpoint::EndpointKind::Remote
    }

    async fn connect(&self) -> Result<GatewayConn> {
        let got = self.dial().await;
        match &got {
            Err(Error::Bots("hx.places.refused", _)) => refused_set().insert(self.id.clone()),
            Ok(_) => refused_set().remove(&self.id),
            Err(_) => false,
        };
        got
    }
}

impl Stored {
    async fn dial(&self) -> Result<GatewayConn> {
        let (store, account) = (self.store.clone(), self.account.clone());
        let key = tokio::task::spawn_blocking(move || store.get(SECRET_SERVICE, &account))
            .await
            .map_err(|e| crate::error::joined(&e))??
            .ok_or_else(|| Error::Bots("hx.places.refused", remote::KEY_REFUSED.to_owned()))?;
        Remote::new(
            self.origin.clone(),
            AccessKey::new(&key)?,
            self.limits.clone(),
        )?
        .connect()
        .await
    }
}
