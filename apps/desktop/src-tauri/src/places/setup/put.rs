//! Putting boopis on a set-up server, or updating it there (stories 6j and 6l): the app's own plugin, as the setup copies it,
//! sent over SSH as the service user and swapped in; nothing runs as an administrator.

use std::path::Path;

use serde_json::Value;

use super::{SHORT, args, plugin};
use crate::error::{Error, Result, kept};
use crate::places::ssh::reason;
use crate::places::{Places, Record, known_hosts, not_found, refused};

impl Places {
    /// Copy `bundle`'s plugin onto the set-up server `id` and enable it; returns the place with its new `needs`.
    pub(in crate::places) async fn put_plugin(
        &self,
        root: &Path,
        id: &str,
        bundle: Option<&Path>,
    ) -> Result<Value> {
        let server = Self::tunnel_server(root, id)?;
        let dir = bundle
            .filter(|b| b.join("plugin.yaml").is_file())
            .ok_or_else(|| refused("boopis has no plugin to put on a server."))?
            .to_owned();
        let version = crate::setup::install::plugin_version(&dir);
        let tar = tokio::task::spawn_blocking(move || plugin::tar_of(&dir))
            .await
            .map_err(|e| crate::error::joined(&e))?
            .map_err(|e| Error::Io(e.to_string()))?;
        self.restore_keys(root).await;
        let kh = known_hosts(root);
        let why = "That place cannot take bots now.";
        self.push(&server, &kh, args::PLUGIN_NAME, &tar)
            .await
            .map_err(|e| kept(refused(why), e))?;
        let put = args::put_args(&server, &kh, &args::sha256(&tar));
        let done = self.remote.run(&put, &[], SHORT, &|_| {}).await;
        match done {
            Ok(x) if x.code == Some(0) => {}
            Ok(x) => return Err(kept(refused(why), reason(&x.stderr, x.code))),
            Err(e) => return Err(kept(refused(why), e)),
        }
        Record::update(root, |r| {
            if let Some(s) = r.servers.iter_mut().find(|s| s.id == id)
                && let Some(u) = s.set_up.as_mut()
            {
                u.plugin.clone_from(&version);
            }
            Ok(())
        })?;
        self.tell(id, "ok");
        self.list(root)
            .await
            .into_iter()
            .find(|p| p["id"] == id)
            .ok_or_else(not_found)
    }
}
