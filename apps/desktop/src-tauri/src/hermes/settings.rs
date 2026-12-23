use std::path::Path;
use std::time::Instant;

use serde_json::{Map, Value, json};

use super::{Supervisor, attach, config_file, control};
use crate::error::{Error, Result};

const WRITTEN_TOGETHER: &[&str] = &[
    "approvals",
    "delegation",
    "hosted_rooms",
    "model",
    "plugins.entries",
    "providers",
    "secrets",
    "security",
    "skills",
    "tools",
    "updates",
];

const MACHINE_POLICY: &str = "/etc/hermes";

const MAX_ANSWER: u64 = 4 * 1024 * 1024;

fn lives_in_env_file(key: &str) -> bool {
    !key.contains(|c: char| c.is_ascii_lowercase())
}

pub(crate) fn typed(text: &str) -> Option<Value> {
    match text {
        "true" => return Some(Value::Bool(true)),
        "false" => return Some(Value::Bool(false)),
        _ => {}
    }
    if text.starts_with(['{', '[']) {
        return serde_json::from_str(text).ok();
    }
    let word = text.to_ascii_lowercase();
    let scalar = ["true", "false", "yes", "no", "on", "off", "null", "none"];
    (text.trim() == text
        && text.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/')
        && !scalar.contains(&word.as_str()))
    .then(|| Value::String(text.to_owned()))
}

const CREDENTIALS: &[&str] = &[
    "access_token",
    "api_key",
    "apikey",
    "authorization",
    "bearer",
    "client_secret",
    "id_token",
    "jwt",
    "key",
    "passwd",
    "password",
    "private_key",
    "refresh_token",
    "secret",
    "token",
];

const CREDENTIAL_ENDS: &[&str] = &["_key", "_password", "_secret", "_token"];

const NO_CREDENTIAL_ENDS: &[&str] = &["_domain", "_host", "_id", "_scheme", "_url", "_user"];

fn names_a_credential(name: &str) -> bool {
    let name = name.to_ascii_lowercase().replace('-', "_");
    (CREDENTIALS.contains(&name.as_str()) || CREDENTIAL_ENDS.iter().any(|e| name.ends_with(e)))
        && !NO_CREDENTIAL_ENDS.iter().any(|e| name.ends_with(e))
}

fn shown_as_it_is(text: &str) -> bool {
    text.is_empty()
        || (text.starts_with("${") && text.ends_with('}'))
        || crate::secrets::refs::SecretRef::parse(text).is_ok()
}

fn masked(name: &str, value: Value) -> Value {
    match value {
        Value::Object(m) => m
            .into_iter()
            .map(|(k, v)| {
                let v = masked(&k, v);
                (k, v)
            })
            .collect(),
        Value::Array(a) => a.into_iter().map(|v| masked("", v)).collect(),
        Value::String(text) if names_a_credential(name) && !shown_as_it_is(&text) => {
            Value::String("***".to_owned())
        }
        Value::Number(_) if names_a_credential(name) => Value::String("***".to_owned()),
        other => other,
    }
}

fn holds_one_inside(value: &Value) -> bool {
    match value {
        Value::Object(m) => m
            .iter()
            .any(|(k, v)| names_a_credential(k) || holds_one_inside(v)),
        Value::Array(a) => a.iter().any(holds_one_inside),
        _ => false,
    }
}

fn holds_a_credential(key: &str, value: &Value) -> bool {
    if key.starts_with("secrets.") {
        return !(value.is_boolean()
            || value
                .as_str()
                .is_some_and(|v| crate::secrets::refs::SecretRef::parse(v).is_ok()));
    }
    key.rsplit('.').next().is_some_and(names_a_credential) || holds_one_inside(value)
}

fn can_go_together(before: &Value, key: &str, value: &Value) -> bool {
    let section = WRITTEN_TOGETHER
        .iter()
        .any(|s| key.strip_prefix(s).is_some_and(|r| r.starts_with('.')));
    let plain = key.split('.').all(|part| {
        !part.is_empty()
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    });
    let mut at = Some(before);
    let mut above_are_mappings = true;
    for part in key.split('.') {
        match at {
            Some(Value::Object(m)) => at = m.get(part),
            Some(Value::Null) | None => at = None,
            Some(_) => above_are_mappings = false,
        }
    }
    section && plain && above_are_mappings && !value.is_null() && !holds_a_credential(key, value)
}

fn nest(doc: &mut Map<String, Value>, key: &str, value: Value) {
    match key.split_once('.') {
        None => {
            doc.insert(key.to_owned(), value);
        }
        Some((head, rest)) => {
            let inner = doc.entry(head).or_insert_with(|| json!({}));
            if let Value::Object(m) = inner {
                nest(m, rest, value);
            }
        }
    }
}

pub(crate) enum Setting {
    Is(Option<Value>),
    TheEngineKnows,
}

impl Supervisor {
    pub(super) fn profile_on(
        identity: &control::Identify,
        home: &Path,
        socket: &Path,
    ) -> Result<String> {
        if socket == home {
            identity.profile_id_for(home)
        } else {
            identity.served_id(home)
        }
        .map(str::to_owned)
        .ok_or_else(|| Error::Unavailable("the gateway does not serve this home".into()))
    }

    fn vouched_for(&self, pid: Option<u32>) -> bool {
        let Some(pid) = pid else {
            return false;
        };
        match &self.channel {
            Some(peers) => peers.admit(Some(pid)).is_ok(),
            None => self.started_by_this_install(pid),
        }
    }

    fn settings_are_in_the_file(&self) -> bool {
        self.environment().bundled.is_some() && !Path::new(MACHINE_POLICY).is_dir()
    }

    pub(crate) fn settings_file(&self, home: &Path) -> Result<Option<Value>> {
        if self.settings_are_in_the_file() {
            config_file::tree(home)
        } else {
            Ok(None)
        }
    }

    pub(crate) fn setting(&self, home: &Path, key: &str) -> Result<Setting> {
        if lives_in_env_file(key) {
            return Ok(Setting::TheEngineKnows);
        }
        let last = key.rsplit('.').next().unwrap_or(key);
        Ok(match self.settings_file(home)? {
            Some(tree) => Setting::Is(config_file::at(&tree, key).map(|v| masked(last, v.clone()))),
            None => Setting::TheEngineKnows,
        })
    }

    pub(crate) async fn write_settings(
        &self,
        home: &Path,
        writes: &[(String, Value)],
    ) -> Vec<bool> {
        let mut held = vec![false; writes.len()];
        let Ok(Some(before)) = self.settings_file(home) else {
            return held;
        };
        let mut doc = Map::new();
        let mut sent = Vec::new();
        for (i, (key, value)) in writes.iter().enumerate() {
            if can_go_together(&before, key, value) {
                nest(&mut doc, key, value.clone());
                sent.push(i);
            }
        }
        if sent.is_empty() {
            return held;
        }
        let asked = self
            .rest(home, "/api/config", Some(json!({"config": doc})))
            .await;
        if let Err(e) = asked {
            tracing::debug!(error = %e, settings = sent.len(), "the running engine did not take the settings together; its command line writes them");
            return held;
        }
        if let Ok(Some(after)) = self.settings_file(home) {
            for i in sent {
                held[i] = config_file::at(&after, &writes[i].0) == Some(&writes[i].1);
            }
        }
        held
    }

    pub(super) async fn note_launch(&self, home: &Path, before: Option<String>, at: Instant) {
        let now = self.instance(home).await;
        if now == before {
            return;
        }
        if let (Some(now), Ok(mut all)) = (now, self.launched.lock()) {
            match all.get_mut(home) {
                Some((known, since)) if *known == now => *since = at.min(*since),
                _ => {
                    all.insert(home.to_path_buf(), (now, at));
                }
            }
        }
    }

    pub(crate) async fn launched(&self, home: &Path) -> Option<Instant> {
        let now = self.instance(home).await?;
        let (instance, at) = self.launched.lock().ok()?.get(home).cloned()?;
        (instance == now).then_some(at)
    }

    pub(crate) async fn vouch(&self, home: &Path, taken: u64, at: Instant) {
        if self.launched(home).await.is_none_or(|launch| launch < at) {
            return;
        }
        let instance = self.instance(home).await;
        if let (Some(instance), Ok(mut all)) = (instance, self.vouched.lock()) {
            all.insert(home.to_path_buf(), (instance, taken));
        }
    }

    pub(crate) async fn vouches(&self, home: &Path) -> Option<u64> {
        let now = self.instance(home).await?;
        let (instance, taken) = self.vouched.lock().ok()?.get(home).cloned()?;
        (instance == now).then_some(taken)
    }

    pub(super) async fn instance(&self, home: &Path) -> Option<String> {
        let identity = control::identify(home).await.ok()?;
        identity.endpoint.instance_id
    }

    pub(crate) async fn rest(&self, home: &Path, path: &str, put: Option<Value>) -> Result<Value> {
        let (identity, socket) = self.identify_for(home).await?;
        self.note_gateway(&identity);
        let ours = if self.environment().bundled.is_some() {
            self.vouched_for(identity.pid)
        } else {
            put.is_none() && !self.refused(&identity)
        };
        if identity.state != "ready" || !ours {
            return Err(Error::Unavailable("no engine of this run is ready".into()));
        }
        let profile = Self::profile_on(&identity, home, &socket)?;
        let url = attach::http_url(identity.endpoint.api_origin.as_deref(), path)?;
        let ticket = control::ticket(&socket, &identity, &profile, "native-http").await?;
        let wait = self.limits().cli_timeout;
        tokio::task::spawn_blocking(move || ask(&url, &ticket, put, wait))
            .await
            .map_err(|e| Error::Io(e.to_string()))?
    }
}

fn ask(url: &str, ticket: &str, put: Option<Value>, wait: std::time::Duration) -> Result<Value> {
    let agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .proxy(None)
        .timeout_global(Some(wait))
        .build()
        .new_agent();
    let sent = match put {
        Some(body) => agent
            .put(url)
            .header("Content-Type", "application/json")
            .header("x-hermes-gateway-ticket", ticket)
            .send(&body.to_string()),
        None => agent
            .get(url)
            .header("x-hermes-gateway-ticket", ticket)
            .call(),
    };
    let mut answer =
        sent.map_err(|e| Error::Unavailable(format!("the engine's HTTP side: {e}")))?;
    let status = answer.status().as_u16();
    if status != 200 {
        return Err(Error::Unavailable(format!(
            "the engine's HTTP side answered {status}"
        )));
    }
    let text = answer
        .body_mut()
        .with_config()
        .limit(MAX_ANSWER)
        .read_to_string()
        .map_err(|e| Error::Unavailable(format!("the engine's HTTP side: {e}")))?;
    serde_json::from_str(&text)
        .map_err(|_| Error::Unavailable("the engine's HTTP side answered no JSON".into()))
}

#[cfg(test)]
mod tests;
