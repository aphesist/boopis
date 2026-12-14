//! The key files boopis made for servers, written again from the secret store when they went missing.

use std::path::Path;

use super::{Key, Places, Record, SECRET_SERVICE};

impl Places {
    /// Write again, from the secret store, every key file boopis made that is not there (deleted, or a new computer).
    pub async fn restore_keys(&self, root: &Path) {
        for s in Record::load(root).servers {
            let Key::Made { path, .. } = &s.key else {
                continue;
            };
            if Path::new(path).is_file() {
                continue;
            }
            let (store, id) = (self.secrets.clone(), s.id.clone());
            let got = tokio::task::spawn_blocking(move || store.get(SECRET_SERVICE, &id)).await;
            if let Ok(Ok(Some(private))) = got {
                if let Err(e) = boopis_hostops::write_private(Path::new(path), private.as_bytes()) {
                    tracing::warn!(server = %s.id, error = %e.message, "a server's key file could not be written");
                }
            } else {
                tracing::warn!(server = %s.id, "a server's key is not in the secret store");
            }
        }
    }
}
