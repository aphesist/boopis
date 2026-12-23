use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::{
    Config, Entry, Error, KeyCheck, ProviderState, Providers, Result, SecretRef, Target, Way,
    WayKind, catalogue, clean_key, key_in_place, key_state, now_ms, resolve, unsupported, wire,
};
use crate::commands::{AppState, providers_engine};
use crate::error::HostError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Said {
    Accepted,
    Refused,
    Nothing,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
struct Checked {
    said: Said,
    at: u64,
}

type Record = BTreeMap<String, Checked>;

fn file(home: &Path) -> PathBuf {
    home.join("boopis").join("key-checks.json")
}

fn read(home: &Path) -> Record {
    std::fs::read(file(home))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write(home: &Path, record: &Record) {
    let path = file(home);
    let tmp = path.with_extension("json.tmp");
    let kept = serde_json::to_vec_pretty(record)
        .map_err(std::io::Error::other)
        .and_then(|text| {
            std::fs::create_dir_all(home.join("boopis"))?;
            std::fs::write(&tmp, text)?;
            std::fs::rename(&tmp, &path)
        });
    if let Err(e) = kept {
        tracing::warn!(error = %e, "what the check of a key found was not kept");
    }
}

pub(super) fn forget(home: &Path, way: &str) {
    let mut record = read(home);
    if record.remove(way).is_some() {
        write(home, &record);
    }
}

fn keep(home: &Path, way: &str, found: &std::result::Result<KeyCheck, Error>) {
    let said = match found {
        Ok(KeyCheck::Accepted(_)) => Said::Accepted,
        Ok(KeyCheck::Rejected) => Said::Refused,
        _ => Said::Nothing,
    };
    let mut record = read(home);
    record.insert(way.to_owned(), Checked { said, at: now_ms() });
    write(home, &record);
}

fn standing(entry: &Entry, way: &Way, checked: Option<&Checked>) -> ProviderState {
    let mut state = match checked.map(|c| c.said) {
        Some(Said::Accepted) => ProviderState::connected(&entry.id, &way.id, WayKind::Key),
        Some(Said::Refused) => refused(entry, way),
        Some(Said::Nothing) | None => ProviderState::saved(&entry.id, &way.id, None),
    };
    state.checked_at = checked.map(|c| c.at);
    state
}

pub(super) fn refused(entry: &Entry, way: &Way) -> ProviderState {
    ProviderState::error(
        &entry.id,
        &way.id,
        WayKind::Key,
        "hx.provider.key_rejected",
        "The provider did not accept that key.",
    )
}

impl Providers {
    pub(super) async fn key_states(
        &self,
        env: Vec<String>,
    ) -> Result<BTreeMap<String, ProviderState>> {
        let (store, home) = (self.secrets.clone(), self.ops.home());
        tokio::task::spawn_blocking(move || {
            let record = read(&home);
            catalogue()
                .ways()
                .filter(|(_, w)| !w.hidden && w.kind == WayKind::Key)
                .map(|(e, w)| {
                    let state = if key_in_place(store.as_ref(), &env, &w.id) {
                        standing(e, w, record.get(&w.id))
                    } else {
                        ProviderState::needs_key(&e.id, &w.id)
                    };
                    (w.id.clone(), state)
                })
                .collect()
        })
        .await
        .map_err(|e| crate::error::joined(&e))
    }

    pub(crate) async fn set_key(&self, way_id: &str, raw: &str) -> Result<ProviderState> {
        let Target::Way(entry, way) = resolve(way_id)? else {
            return Err(unsupported("an endpoint's key is set when it is saved"));
        };
        let rule = way
            .key
            .as_ref()
            .filter(|_| way.kind != WayKind::Signin && way.config == Config::Builtin && !way.hidden)
            .ok_or_else(|| unsupported("this way takes no key here"))?;
        let engine = way
            .engine
            .as_deref()
            .ok_or_else(|| unsupported("this way has no provider"))?;
        let key = clean_key(raw, &rule.refuse_prefixes)?;
        let r = SecretRef::parse(&way.secret_ref().ok_or_else(|| unsupported("no key"))?)?;
        let previous = self.secrets.get(&r.service(), &r.name)?;
        let found = self.verify(way, &key).await;
        if matches!(found, Ok(KeyCheck::Rejected)) {
            return Ok(key_state(entry, way, &found, None));
        }
        self.secrets.set(&r.service(), &r.name, &key)?;
        if let Err(e) = wire(self.ops.as_ref(), engine, false).await {
            self.restore(&r, previous.as_deref());
            return Err(Error::Setup("hx.setup.config_failed", e.to_string()));
        }
        keep(&self.ops.home(), &way.id, &found);
        let note = self.reload().await;
        Ok(key_state(entry, way, &found, note))
    }

    pub(crate) async fn check_saved_key(&self, way_id: &str) -> Result<ProviderState> {
        let Target::Way(entry, way) = resolve(way_id)? else {
            return Err(unsupported("an endpoint is tested when it is saved"));
        };
        let r = SecretRef::parse(&way.secret_ref().ok_or_else(|| unsupported("no key"))?)?;
        let key = self.secrets.get(&r.service(), &r.name)?.ok_or_else(|| {
            Error::Provider(
                "hx.provider.not_found",
                "boopis did not save that key, so it cannot check it".into(),
            )
        })?;
        let found = self.verify(way, &key).await;
        keep(&self.ops.home(), &way.id, &found);
        Ok(key_state(entry, way, &found, None))
    }
}

/// Check a saved key again. Errors: `hx.provider.unknown`, `hx.provider.unsupported`, `hx.provider.not_found` (no key of boopis's
/// own), `hx.secrets.*`.
#[tauri::command]
#[specta::specta]
pub async fn provider_check_key(
    app: AppHandle,
    state: State<'_, AppState>,
    way: String,
    profile: Option<String>,
) -> std::result::Result<ProviderState, HostError> {
    Ok(providers_engine(&app, &state, profile)?
        .check_saved_key(&way)
        .await?)
}
