//! Adding a server over SSH, and the first steps of a bare one (stories 6a, 6b, 6f): the key the server shows, and the key
//! boopis makes before the person has named the server.

use std::path::Path;

use serde_json::{Value, json};

use super::{HostKey, Key, MAX_SERVERS, NewServer, Places, Record, SECRET_SERVICE, Server};
use super::{
    check_new, id_for, keys_dir, parse_scan, preferred, private_dir, refused, split_address, ssh,
};
use crate::error::{Error, Result};

/// The file the unattached key lives in, beside the keys of servers.
const PENDING: &str = "pending";

pub(super) fn gone(why: &str) -> Error {
    Error::Bots("hx.places.unreachable", why.to_owned())
}

#[allow(clippy::missing_errors_doc)] // `hx.invalid_params`, `hx.places.unreachable`, `hx.places.refused`
impl Places {
    /// Add a server: its host keys read, a key made when none is named, trusted only with the key the person confirmed.
    pub async fn add_server(&self, root: &Path, new: &NewServer) -> Result<Value> {
        check_new(new)?;
        let host = new.host.trim().to_owned();
        let port = new.port.unwrap_or(22);
        let scan = self.ssh.scan(&host, port).await;
        let seen = parse_scan(&scan.map_err(|_| gone("The server did not answer."))?);
        if seen.is_empty() {
            return Err(gone("The server sent no key."));
        }
        // the person confirmed one key (story 6b): the server must still show it, and it is trusted from here
        let confirmed = new.fingerprint.as_deref().map(str::trim);
        let shown = preferred(&seen).and_then(HostKey::fingerprint);
        if confirmed.is_some_and(|fp| shown.as_deref() != Some(fp)) {
            return Err(refused(ssh::CHANGED));
        }
        let record = Record::load(root);
        if record.servers.len() >= MAX_SERVERS {
            return Err(refused("That is as many servers as boopis keeps."));
        }
        let id = id_for(&new.name, &record.servers);
        let key = match &new.key_path {
            Some(p) => Key::File {
                path: p.trim().to_owned(),
            },
            None if new.pending_key => self.adopt_key(root, &id).await?,
            None => self.make_key(root, &id).await?,
        };
        // only the key the person saw is trusted, not every key the scan returned
        let (trusted, seen) = if let Some(fp) = confirmed {
            let only = |k: &HostKey| k.fingerprint().as_deref() == Some(fp);
            (
                seen.iter().filter(|k| only(k)).cloned().collect(),
                Vec::new(),
            )
        } else {
            (Vec::new(), seen)
        };
        let folder = new
            .folder
            .as_deref()
            .map_or_else(|| "~".to_owned(), |f| f.trim().to_owned());
        let server = Server {
            id: id.clone(),
            name: new.name.trim().to_owned(),
            host,
            port,
            user: new.user.trim().to_owned(),
            key,
            folder,
            trusted,
            seen,
            tested: None,
            set_up: None,
            paired: None,
        };
        let state = server.state();
        Record::update(root, |r| {
            r.servers.push(server);
            Ok(())
        })?;
        self.tell(&id, state);
        Self::view_of(root, &id)
    }

    async fn make_key(&self, root: &Path, id: &str) -> Result<Key> {
        let dir = keys_dir(root);
        private_dir(&dir)?;
        let path = dir.join(id);
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("pub"));
        let public = self.ssh.keygen(&path, "boopis").await;
        let public = public.map_err(|_| refused("boopis could not make a key."))?;
        let private = std::fs::read_to_string(&path).map_err(|e| Error::Io(e.to_string()))?;
        let _ = std::fs::remove_file(path.with_extension("pub"));
        if let Err(e) = self.keep_private(id, private).await {
            let _ = std::fs::remove_file(&path);
            return Err(e);
        }
        Ok(Key::Made {
            path: path.to_string_lossy().into_owned(),
            public: public.trim().to_owned(),
        })
    }

    async fn keep_private(&self, id: &str, private: String) -> Result<()> {
        let (store, account) = (self.secrets.clone(), id.to_owned());
        tokio::task::spawn_blocking(move || store.set(SECRET_SERVICE, &account, &private))
            .await
            .map_err(|e| crate::error::joined(&e))?
    }

    /// The host key the server at `address` (`host` or `host:port`) shows: `{host, port, fingerprint}`. Nothing is kept.
    pub async fn probe_hostkey(&self, address: &str) -> Result<Value> {
        let (host, port) = split_address(address)?;
        let port = port.unwrap_or(22);
        let scan = self.ssh.scan(&host, port).await;
        let keys = parse_scan(&scan.map_err(|_| gone("The server did not answer."))?);
        let fingerprint = preferred(&keys).and_then(HostKey::fingerprint);
        let fingerprint = fingerprint.ok_or_else(|| gone("The server did not answer."))?;
        Ok(json!({"host": host, "port": port, "fingerprint": fingerprint}))
    }

    /// Make the key the form shows before there is a server for it: `{public}`. Asked again, it makes another.
    pub async fn new_key(&self, root: &Path) -> Result<Value> {
        let dir = keys_dir(root);
        private_dir(&dir)?;
        self.drop_new_key(root);
        let public = self.ssh.keygen(&dir.join(PENDING), "boopis").await;
        let public = public.map_err(|_| refused("boopis could not make a key."))?;
        Ok(json!({"public": public.trim()}))
    }

    /// Let go of a key made and never used.
    pub fn drop_new_key(&self, root: &Path) {
        let path = keys_dir(root).join(PENDING);
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("pub"));
    }

    /// The key `new_key` made becomes the server `id`'s: its file under the id, its private half in the secret store.
    pub(super) async fn adopt_key(&self, root: &Path, id: &str) -> Result<Key> {
        let from = keys_dir(root).join(PENDING);
        let read =
            |p: &Path| std::fs::read_to_string(p).map_err(|_| refused("Make the key first."));
        let (private, public) = (read(&from)?, read(&from.with_extension("pub"))?);
        let to = keys_dir(root).join(id);
        boopis_hostops::write_private(&to, private.as_bytes()).map_err(|r| Error::Io(r.message))?;
        if let Err(e) = self.keep_private(id, private).await {
            let _ = std::fs::remove_file(&to);
            return Err(e);
        }
        self.drop_new_key(root);
        Ok(Key::Made {
            path: to.to_string_lossy().into_owned(),
            public: public.trim().to_owned(),
        })
    }
}
