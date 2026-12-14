//! The leases a take over holds, kept in a file while they last, so one an earlier run left is found and given back.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

/// The record: bot to the viewer id of its lease. Every read and write holds the one lock, so two take overs cannot lose
/// each other's entry, and a file that cannot be read is kept aside, never written over.
#[derive(Default)]
pub(super) struct Marks {
    file: Mutex<Option<PathBuf>>,
}

impl Marks {
    pub(super) fn set(&self, file: PathBuf) {
        *self.file.lock().unwrap_or_else(PoisonError::into_inner) = Some(file);
    }

    /// Every lease the file still names. A file that is not an object is moved aside (`.unreadable`) and counts as empty;
    /// an entry that is not a text is dropped, the others stay.
    fn read(file: &std::path::Path) -> HashMap<String, String> {
        let Ok(text) = std::fs::read_to_string(file) else {
            return HashMap::new();
        };
        if let Ok(serde_json::Value::Object(all)) = serde_json::from_str::<serde_json::Value>(&text)
        {
            return all
                .into_iter()
                .filter_map(|(k, v)| v.as_str().map(|v| (k, v.to_owned())))
                .collect();
        }
        tracing::warn!("the screen's lease record cannot be read; it is kept aside");
        let _ = std::fs::rename(file, file.with_extension("unreadable"));
        HashMap::new()
    }

    pub(super) fn all(&self) -> HashMap<String, String> {
        let guard = self.file.lock().unwrap_or_else(PoisonError::into_inner);
        guard.as_deref().map(Self::read).unwrap_or_default()
    }

    /// Record the lease of `bot` (`Some`), or that it is given back (`None`).
    pub(super) fn put(&self, bot: &str, viewer: Option<&str>) {
        let guard = self.file.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(file) = guard.as_deref() else { return };
        let mut all = Self::read(file);
        match viewer {
            Some(v) => all.insert(bot.to_owned(), v.to_owned()),
            None => all.remove(bot),
        };
        let Ok(text) = serde_json::to_vec(&all) else {
            return;
        };
        if let Err(e) = boopis_hostops::write_private(file, &text) {
            tracing::warn!(error = %e.message, "the screen's lease record was not written");
        }
    }
}
