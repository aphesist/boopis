use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;

use boopis_host::error::Result;
use boopis_host::secrets::SecretStore;

#[derive(Default)]
pub(super) struct Map(
    Mutex<HashMap<(String, String), String>>,
    Mutex<Vec<(String, Instant)>>,
);

impl Map {
    fn count(&self, service: &str) {
        let mut seen = self.1.lock().unwrap();
        seen.push((service.to_owned(), Instant::now()));
    }
}

impl SecretStore for Map {
    fn set(&self, service: &str, account: &str, value: &str) -> Result<()> {
        self.0
            .lock()
            .unwrap()
            .insert((service.into(), account.into()), value.into());
        self.count(service);
        Ok(())
    }
    fn get(&self, service: &str, account: &str) -> Result<Option<String>> {
        Ok(self
            .0
            .lock()
            .unwrap()
            .get(&(service.to_owned(), account.to_owned()))
            .cloned())
    }
    fn delete(&self, service: &str, account: &str) -> Result<()> {
        self.0
            .lock()
            .unwrap()
            .remove(&(service.to_owned(), account.to_owned()));
        self.count(service);
        Ok(())
    }
    fn changes(&self) -> Option<u64> {
        u64::try_from(self.1.lock().unwrap().len()).ok()
    }
    fn changed_at(&self, service: &str) -> Option<Instant> {
        let seen = self.1.lock().unwrap();
        seen.iter().rfind(|(s, _)| s == service).map(|(_, at)| *at)
    }
}
