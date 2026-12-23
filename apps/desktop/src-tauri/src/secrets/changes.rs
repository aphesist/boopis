use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use super::store::SecretStore;
use crate::error::Result;

#[derive(Debug, Default)]
pub(crate) struct Changes(Mutex<(u64, HashMap<String, Instant>)>);

impl Changes {
    pub(crate) fn around(
        &self,
        store: &dyn SecretStore,
        (service, account): (&str, &str),
        value: Option<&str>,
        write: impl FnOnce() -> Result<()>,
    ) -> Result<()> {
        let same = store
            .get(service, account)
            .is_ok_and(|had| had.as_deref() == value);
        if same {
            return write();
        }
        self.count(service);
        let written = write();
        self.count(service);
        written
    }

    fn count(&self, service: &str) {
        let mut seen = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        seen.0 += 1;
        seen.1.insert(service.to_owned(), Instant::now());
    }

    pub(crate) fn so_far(&self) -> u64 {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).0
    }

    pub(crate) fn last(&self, service: &str) -> Option<Instant> {
        let seen = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        seen.1.get(service).copied()
    }
}
