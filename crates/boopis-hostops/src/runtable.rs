use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{Map, Value, json};

use crate::{Refusal, write_private};

pub const KEEP_MS: u64 = 7 * 24 * 3600 * 1000;
pub const MAX_KEYS: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seen {
    New,
    Pending,
    Done(Value),
}

#[derive(Debug)]
pub struct RunTable {
    path: PathBuf,
    lock: Mutex<()>,
}

impl RunTable {
    #[must_use]
    pub fn at(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
            lock: Mutex::new(()),
        }
    }

    fn read(&self) -> Map<String, Value> {
        std::fs::read(&self.path)
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            .and_then(|v| v.get("entries").and_then(Value::as_object).cloned())
            .unwrap_or_default()
    }

    fn write(&self, mut entries: Map<String, Value>, now: u64) -> Result<(), Refusal> {
        let at = |v: &Value| v.get("at").and_then(Value::as_u64).unwrap_or(0);
        entries.retain(|_, v| now.saturating_sub(at(v)) < KEEP_MS);
        if entries.len() > MAX_KEYS {
            let mut ages: Vec<(u64, String)> =
                entries.iter().map(|(k, v)| (at(v), k.clone())).collect();
            ages.sort();
            for (_, k) in ages.into_iter().take(entries.len() - MAX_KEYS) {
                entries.remove(&k);
            }
        }
        let doc = json!({"schema_version": 1, "entries": entries});
        write_private(&self.path, doc.to_string().as_bytes())
    }

    pub fn seen(&self, key: &str, op: &str, now: u64) -> Result<Seen, Refusal> {
        let _g = self
            .lock
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let Some(e) = self.read().get(key).cloned() else {
            return Ok(Seen::New);
        };
        if now.saturating_sub(e.get("at").and_then(Value::as_u64).unwrap_or(0)) >= KEEP_MS {
            return Ok(Seen::New);
        }
        if e.get("op").and_then(Value::as_str) != Some(op) {
            return Err(Refusal::new(
                "hx.invalid_params",
                "That key was used for another operation. Use a new key.",
            ));
        }
        Ok(match e.get("result") {
            Some(r) if e.get("state").and_then(Value::as_str) == Some("done") => {
                Seen::Done(r.clone())
            }
            _ => Seen::Pending,
        })
    }

    pub fn reserve(&self, key: &str, op: &str, now: u64) -> Result<bool, Refusal> {
        let _g = self
            .lock
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut entries = self.read();
        if let Some(e) = entries.get(key)
            && now.saturating_sub(e.get("at").and_then(Value::as_u64).unwrap_or(0)) < KEEP_MS
        {
            return Ok(false);
        }
        entries.insert(
            key.to_owned(),
            json!({"op": op, "at": now, "state": "pending"}),
        );
        self.write(entries, now).map(|()| true)
    }

    pub fn finish(&self, key: &str, op: &str, result: &Value, now: u64) -> Result<(), Refusal> {
        let _g = self
            .lock
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut entries = self.read();
        entries.insert(
            key.to_owned(),
            json!({"op": op, "at": now, "state": "done", "result": result}),
        );
        self.write(entries, now)
    }

    pub fn release(&self, key: &str, now: u64) {
        let _g = self
            .lock
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut entries = self.read();
        if entries.remove(key).is_some() && self.write(entries, now).is_err() {
            tracing::warn!("the host-ops run table could not take back a failed call's key");
        }
    }
}
