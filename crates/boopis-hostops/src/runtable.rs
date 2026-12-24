use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::{Map, Value, json};

use crate::{Refusal, rfc3339, write_private};

pub const KEEP_MS: u64 = 7 * 24 * 3600 * 1000;
pub const MAX_KEYS: usize = 10_000;
pub const MAX_DAMAGED: usize = 5;
const EIO: i32 = 5;
const DAMAGED: &str = ".damaged-";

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

fn entries(bytes: &[u8]) -> Option<Map<String, Value>> {
    let doc: Value = serde_json::from_slice(bytes).ok()?;
    let entries = doc.get("entries")?.as_object()?;
    entries
        .values()
        .all(|e| e.get("at").is_some_and(Value::is_u64))
        .then(|| entries.clone())
}

fn damaged_order(table: &str, name: &str) -> Option<(String, u32)> {
    let rest = name.strip_prefix(table)?.strip_prefix(DAMAGED)?;
    let (stamp, n) = match rest.split_once('-') {
        Some((stamp, n)) => (
            stamp,
            n.parse()
                .ok()
                .filter(|v: &u32| *v > 0 && v.to_string() == n)?,
        ),
        None => (rest, 0),
    };
    let shape: String = stamp
        .chars()
        .map(|c| if c.is_ascii_digit() { '0' } else { c })
        .collect();
    (shape == "00000000T000000.000Z").then(|| (stamp.to_owned(), n))
}

impl RunTable {
    #[must_use]
    pub fn at(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
            lock: Mutex::new(()),
        }
    }

    fn read(&self, now: u64) -> Result<Map<String, Value>, Refusal> {
        match std::fs::read(&self.path) {
            Ok(bytes) => entries(&bytes).map_or_else(|| self.start_again(now), Ok),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Map::new()),
            Err(e)
                if matches!(
                    e.kind(),
                    ErrorKind::PermissionDenied | ErrorKind::IsADirectory
                ) || e.raw_os_error() == Some(EIO) =>
            {
                self.start_again(now)
            }
            Err(e) => {
                tracing::warn!(path = %self.path.display(), error = %e, "the host-ops run table could not be read");
                Err(Refusal::new(
                    "hx.host.store_failed",
                    "boopis could not read its record of earlier calls. Try again; nothing was done.",
                ))
            }
        }
    }

    fn start_again(&self, now: u64) -> Result<Map<String, Value>, Refusal> {
        let stamp = rfc3339(now).replace(['-', ':'], "");
        let name = |n: u32| {
            let mut name = self.path.as_os_str().to_owned();
            name.push(format!("{DAMAGED}{stamp}"));
            if n > 0 {
                name.push(format!("-{n}"));
            }
            PathBuf::from(name)
        };
        let older = self.damaged();
        let next = older
            .iter()
            .filter(|((at, _), _)| *at == stamp)
            .map(|((_, n), _)| n.saturating_add(1))
            .max()
            .unwrap_or(0);
        let kept = (next..u32::MAX)
            .map(name)
            .find(|p| std::fs::symlink_metadata(p).is_err())
            .unwrap_or_else(|| name(next));
        if let Err(e) = std::fs::rename(&self.path, &kept) {
            tracing::warn!(path = %self.path.display(), error = %e, "the host-ops run table is damaged and could not be set aside");
            return Err(Refusal::new(
                "hx.host.store_failed",
                "boopis could not set aside its damaged record of earlier calls. Nothing was done.",
            ));
        }
        let too_many = (older.len() + 1).saturating_sub(MAX_DAMAGED);
        let removed: Vec<String> = older
            .into_iter()
            .take(too_many)
            .filter(|(_, p)| std::fs::remove_file(p).is_ok())
            .map(|(_, p)| p.display().to_string())
            .collect();
        tracing::warn!(
            path = %self.path.display(),
            kept = %kept.display(),
            removed_older = (!removed.is_empty()).then(|| removed.join(", ")),
            "the host-ops run table was damaged; it was set aside and a new one started, so an earlier call that is repeated can act again"
        );
        Ok(Map::new())
    }

    fn damaged(&self) -> Vec<((String, u32), PathBuf)> {
        let (Some(dir), Some(table)) = (
            self.path.parent(),
            self.path.file_name().and_then(|n| n.to_str()),
        ) else {
            return Vec::new();
        };
        let mut found: Vec<_> = std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| !t.is_dir()))
            .filter_map(|e| Some((damaged_order(table, e.file_name().to_str()?)?, e.path())))
            .collect();
        found.sort();
        found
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
        let Some(e) = self.read(now)?.get(key).cloned() else {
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
        let mut entries = self.read(now)?;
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
        let mut entries = self.read(now)?;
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
        let released = self.read(now).and_then(|mut entries| {
            if entries.remove(key).is_some() {
                self.write(entries, now)?;
            }
            Ok(())
        });
        if released.is_err() {
            tracing::warn!("the host-ops run table could not take back a failed call's key");
        }
    }
}
