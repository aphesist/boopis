use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::{append_private, key_digest, rfc3339};

pub const ROTATE_AT: u64 = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Ok,
    Refused,
    Failed,
}

impl Outcome {
    fn word(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Refused => "refused",
            Self::Failed => "failed",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Entry<'a> {
    pub op: &'a str,
    pub target: String,
    pub job_id: Option<&'a str>,
    pub key: Option<&'a str>,
    pub dry_run: bool,
    pub outcome: Outcome,
    pub code: Option<&'a str>,
}

#[must_use]
pub fn line(entry: &Entry<'_>, now: u64) -> Value {
    let mut v = json!({
        "at": rfc3339(now),
        "op": entry.op,
        "target": entry.target,
        "dry_run": entry.dry_run,
        "outcome": entry.outcome.word(),
    });
    if let Some(j) = entry.job_id {
        v["job_id"] = j.into();
    }
    if let Some(k) = entry.key {
        v["key_digest"] = key_digest(k).into();
    }
    if let Some(c) = entry.code {
        v["code"] = c.into();
    }
    v
}

#[derive(Debug, Clone)]
pub struct Audit {
    path: Option<PathBuf>,
}

impl Audit {
    #[must_use]
    pub fn at(path: &Path) -> Self {
        Self {
            path: Some(path.to_path_buf()),
        }
    }

    #[must_use]
    pub fn none() -> Self {
        Self { path: None }
    }

    pub fn write(&self, entry: &Entry<'_>, now: u64) {
        let Some(p) = &self.path else { return };
        if append_private(p, &line(entry, now).to_string(), ROTATE_AT).is_err() {
            tracing::warn!(
                op = entry.op,
                "the host-ops audit trail could not be written"
            );
        }
    }
}
