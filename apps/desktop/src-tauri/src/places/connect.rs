//! One flow for every server (owner, 14 December 2026): an address, the host key pinned on first use, the person's own keys first
//! and a password only if refused; boopis's key goes on, then it joins the engine that runs there or sets up its own.

mod existing;
pub use existing::CANCELLED;
pub mod login;
pub mod scripts;
pub mod undo;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};

use super::setup::Password;
use super::{
    Key, NewServer, Places, Record, Server, known_hosts, not_found, refused, split_address, ssh,
};
use crate::error::{Error, Result};
use login::Refusal;

pub(super) const SHORT: Duration = Duration::from_mins(1);

/// What the person typed: `host`, `user@host` or `host:port`; the user is `root` unless given.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Address {
    /// The login user.
    pub user: String,
    /// The host name or address.
    pub host: String,
    /// The port, when given.
    pub port: Option<u16>,
}

/// Read an address.
#[allow(clippy::missing_errors_doc)] // `InvalidInput` for a user or host that cannot be one
pub fn parse_address(text: &str) -> Result<Address> {
    let text = text.trim();
    let (user, rest) = match text.split_once('@') {
        Some((u, r)) => (u, r),
        None => ("root", text),
    };
    if !scripts::user_ok(user) {
        return Err(Error::InvalidInput(
            "That user name cannot log in.".to_owned(),
        ));
    }
    let (host, port) = split_address(rest)?;
    Ok(Address {
        user: user.to_owned(),
        host,
        port,
    })
}

/// The wrong password: one code, the lead's line.
fn wrong_password() -> Error {
    Error::Bots(
        "hx.places.wrong_password",
        "That password didn't work.".to_owned(),
    )
}

fn gone(why: &str) -> Error {
    super::bare::gone(why)
}

/// What a server's engine is, as far as boopis is concerned.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Plan {
    /// Set up boopis's own engine beside whatever runs, as the `boopis` user.
    Own,
    /// An engine that serves boopis runs there under this user.
    Existing(String),
}

impl Places {
    /// Replace the password login (the tests').
    #[must_use]
    pub fn with_login(mut self, login: Arc<dyn login::PasswordLogin>) -> Self {
        self.login = login;
        self
    }

    /// Connect to the server at `address`: `{id, step}` is `password` (ask again with it), `working` (the setup runs; its progress
    /// says the rest) or `ready`. A key file replaces boopis's own key.
    #[allow(clippy::missing_errors_doc)] // `hx.places.unreachable`, `refused` (a changed key), `hx.places.wrong_password`
    pub async fn connect_server(
        self: &Arc<Self>,
        root: &Path,
        address: &str,
        password: Option<Password>,
        key_file: Option<String>,
        bundle: Option<PathBuf>,
    ) -> Result<Value> {
        let addr = parse_address(address)?;
        let id = self.known_or_new(root, &addr, key_file.as_deref()).await?;
        let server = Record::load(root)
            .server(&id)
            .cloned()
            .ok_or_else(not_found)?;
        if server.set_up.is_some() {
            return Ok(json!({"id": id, "step": "ready"}));
        }
        if !self.logged_in(root, &server).await? {
            let public = super::setup::session::public_key(&server)
                .await
                .map_err(|e| gone(&e))?;
            match self
                .first_login(root, &server, &public, password.as_ref())
                .await?
            {
                Some(()) => {}
                None => return Ok(json!({"id": id, "step": "password"})),
            }
            if !self.logged_in(root, &server).await? {
                return Err(refused("The server refused the key."));
            }
        }
        let lines = self
            .run_lines(root, &server, &scripts::detect(), false, &[])
            .await?;
        let plan = scripts::detected(&lines)
            .filter(|u| u != super::setup::args::SERVICE_USER)
            .map_or(Plan::Own, Plan::Existing);
        let admin = server.user != "root"
            && match &plan {
                Plan::Own => true,
                Plan::Existing(u) => *u != server.user,
            };
        if admin && password.is_none() {
            return Ok(json!({"id": id, "step": "password"}));
        }
        self.set_up_server(root, &id, plan, password, bundle)
            .await?;
        Ok(json!({"id": id, "step": "working"}))
    }

    /// The record of the server at `addr`, made (its host key pinned on first use, a key of boopis's own) when there is none.
    async fn known_or_new(
        &self,
        root: &Path,
        addr: &Address,
        key_file: Option<&str>,
    ) -> Result<String> {
        let port = addr.port.unwrap_or(22);
        let found = Record::load(root)
            .servers
            .into_iter()
            .find(|s| s.paired.is_none() && s.host == addr.host && s.port == port);
        let Some(s) = found else {
            let new = NewServer {
                name: addr.host.clone(),
                host: addr.host.clone(),
                port: addr.port,
                user: addr.user.clone(),
                key_path: key_file.map(str::to_owned),
                ..Default::default()
            };
            let id = self.add_server(root, &new).await?["id"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
            // not a place until it is set up or joined
            Record::update(root, |r| {
                if let Some(x) = r.servers.iter_mut().find(|x| x.id == id) {
                    x.unfinished = true;
                }
                Ok(())
            })?;
            return Ok(id);
        };
        // the same server again: a key file the person gave now is the key, and a user they typed is the user, until it is set up
        let (user, file) = (addr.user.clone(), key_file.map(str::to_owned));
        if s.set_up.is_none() {
            Record::update(root, |r| {
                if let Some(x) = r.servers.iter_mut().find(|x| x.id == s.id) {
                    x.user = user;
                    if let Some(path) = file {
                        x.key = Key::File { path };
                    }
                    x.tested = None;
                }
                Ok(())
            })?;
        }
        Ok(s.id)
    }

    /// Whether boopis's key gets in now: the pinned host key checked again (a changed one is refused), then the test.
    async fn logged_in(&self, root: &Path, server: &Server) -> Result<bool> {
        let v = self.test(root, &server.id).await?;
        if v["reason"] == ssh::CHANGED {
            return Err(refused(ssh::CHANGED));
        }
        // the record's test, not the view's state: an unfinished server shows `unfinished` until it is set up
        Ok(Record::load(root)
            .server(&server.id)
            .and_then(|s| s.tested.as_ref())
            .is_some_and(|t| t.ok)
            && v["reason"].is_null())
    }

    /// Put boopis's key on the server through the first login. `Some` when it is there; `None` when the person's own keys were
    /// refused and no password was given yet.
    async fn first_login(
        &self,
        root: &Path,
        server: &Server,
        public: &str,
        password: Option<&Password>,
    ) -> Result<Option<()>> {
        let script = scripts::authorize(public);
        let kh = known_hosts(root);
        let args = scripts::first_login_args(server, &kh, &script);
        let tried = self.remote.run(&args, &[], SHORT, &|_| {}).await;
        match tried {
            Ok(x) if x.code == Some(0) => return Ok(Some(())),
            Ok(x) if !x.stderr.contains("Permission denied") => {
                return Err(gone(ssh::reason(&x.stderr, x.code)));
            }
            Err(e) => return Err(gone(&e)),
            Ok(_) => {}
        }
        let Some(password) = password else {
            return Ok(None);
        };
        let done = self
            .login
            .run(server, password, &scripts::password_command(&script), &[])
            .await;
        match done {
            Ok(x) if x.code == Some(0) => Ok(Some(())),
            Ok(x) => Err(gone(&password.scrub(ssh::reason(&x.stderr, x.code)))),
            Err(Refusal::Password) => Err(wrong_password()),
            Err(Refusal::Changed) => Err(refused(ssh::CHANGED)),
            Err(Refusal::Gone(m)) => Err(gone(&password.scrub(&m))),
        }
    }

    /// Run `script` as the server's user (under `sudo -S` when `admin`, the password on the input) and give back its lines.
    pub(in crate::places) async fn run_lines(
        &self,
        root: &Path,
        server: &Server,
        script: &str,
        admin: bool,
        input: &[u8],
    ) -> Result<Vec<String>> {
        let lines = std::sync::Mutex::new(Vec::<String>::new());
        let on_line = |t: &str| {
            if let Ok(mut l) = lines.lock() {
                l.push(t.trim().to_owned());
            }
        };
        let args = scripts::run_args(server, &known_hosts(root), script, admin);
        let done = self.remote.run(&args, input, SHORT, &on_line).await;
        match done {
            Ok(x) if x.code == Some(0) => Ok(lines.into_inner().unwrap_or_default()),
            Ok(x) => Err(gone(ssh::reason(&x.stderr, x.code))),
            Err(e) => Err(gone(&e)),
        }
    }
}
