//! One run of the setup: upload, run under `sudo -S`, read the stages, record the outcome.

use std::path::Path;
use std::sync::Arc;

use super::{ENGINE_TAG, LONG, Line, Password, Places, Progress, Record, SHORT};
use super::{args, known_hosts, now, parse};
use crate::places::ssh::reason;
use crate::places::{IMAGE, Server, SetUp, Tested};

/// `Err` is one short line for Diagnostics; the window is told by the state, never by this.
type End = std::result::Result<(), String>;

impl Places {
    async fn push(&self, server: &Server, kh: &Path, name: &str, bytes: &[u8]) -> End {
        let sha = args::sha256(bytes);
        let a = args::upload_args(server, kh, name, &sha);
        match self.remote.run(&a, bytes, SHORT, &|_| {}).await {
            Ok(x) if x.code == Some(0) => Ok(()),
            Ok(x) => Err(reason(&x.stderr, x.code).to_owned()),
            Err(e) => Err(e),
        }
    }

    pub(in crate::places) async fn run_setup(
        self: &Arc<Self>,
        root: &Path,
        server: &Server,
        password: &Password,
        plugin_tar: &[u8],
    ) -> End {
        let kh = known_hosts(root);
        // the key the person trusted, again, before anything goes up: a changed one is refused
        let now_keys = self
            .ssh
            .scan(&server.host, server.port)
            .await
            .map_err(|_| "The server did not answer.".to_owned())?;
        let same = crate::places::preferred(&server.trusted).is_some_and(|t| {
            crate::places::parse_scan(&now_keys)
                .iter()
                .filter(|k| k.kind == t.kind)
                .all(|k| k == t)
        });
        if !same {
            return Err(crate::places::ssh::CHANGED.to_owned());
        }
        self.push(server, &kh, args::SCRIPT_NAME, args::SCRIPT.as_bytes())
            .await?;
        self.push(server, &kh, args::PLUGIN_NAME, plugin_tar)
            .await?;
        let sudo = args::sudo_args(server, &kh, IMAGE, ENGINE_TAG, &args::sha256(plugin_tar));
        let (runs, id, me) = (&self.runs, server.id.clone(), Arc::clone(self));
        let on_line = move |text: &str| {
            if let Some(line) = parse(text) {
                let next = runs
                    .lock()
                    .get(&id)
                    .map_or(Progress::IDLE, |e| e.0)
                    .after(&line);
                runs.set(&id, next);
                if matches!(line, Line::Stage { .. }) {
                    me.tell(&id, "setting_up");
                }
            }
        };
        let input = password.line();
        let exit = self.remote.run(&sudo, &input, LONG, &on_line).await;
        drop(input);
        let exit = exit.map_err(|e| password.scrub(&e))?;
        let progress = self
            .runs
            .lock()
            .get(&server.id)
            .map_or(Progress::IDLE, |e| e.0);
        match (exit.code, progress.state) {
            (Some(0), "done") => {
                let (id, engine) = (server.id.clone(), ENGINE_TAG.to_owned());
                Record::update(root, |r| {
                    if let Some(s) = r.servers.iter_mut().find(|s| s.id == id) {
                        s.set_up = Some(SetUp { engine, at: now() });
                        s.tested = Some(Tested {
                            ok: true,
                            reason: None,
                            at: now(),
                        });
                    }
                    Ok(())
                })
                .map_err(|e| e.to_string())
            }
            (Some(args::MISMATCH), _) => Err("checksum".to_owned()),
            (_, "failed") => Err(progress.reason.unwrap_or("usage").to_owned()),
            (code, _) => Err(format!(
                "ssh ended with {code:?}: {}",
                password.scrub(&exit.stderr)
            )),
        }
    }

    /// Take the two files away again: best effort, and nothing says so.
    pub(super) async fn cleanup(&self, root: &Path, server: &Server) {
        let a = args::cleanup_args(server, &known_hosts(root));
        let _ = self.remote.run(&a, &[], SHORT, &|_| {}).await;
    }
}
