//! Moving a bot to a server and back (owner, 14 December 2026): its profile folder and keys go over SSH as the engine's user and are
//! checked on arrival; the caller archives the bot here only after `Ok`, and a failure leaves nothing half-there.

use std::fmt::Write as _;
use std::path::Path;

use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use super::connect::SHORT;
use super::{Places, Record, Server, known_hosts, refused, ssh};
use crate::error::{Error, Result};

/// The most a profile folder may weigh to move: what fits in memory twice.
const MAX_BYTES: usize = 512 * 1024 * 1024;
/// A long copy (a big database over a slow link).
const LONG: std::time::Duration = std::time::Duration::from_mins(30);
/// What stays where the bot is: the engine's runtime files, which are the process's and not the bot's.
const SKIP: &[&str] = &[
    ".env",
    "gateway.pid",
    "gateway_state.json",
    "gateway.lock",
    "logs",
    "cache",
    ".boopis-manifest",
];
/// The manifest's name inside the tar.
const MANIFEST: &str = ".boopis-manifest";
/// The exit status of the arrival script when a bot of that name is there already.
const EXISTS: i32 = 73;

/// The line for a name that is taken at the destination.
fn exists() -> Error {
    Error::Bots(
        "hx.bots.exists",
        "A bot with that name exists already.".to_owned(),
    )
}

/// The `terminal` keys that name this computer or the place the bot works on here: they do not go to a server.
const HERE_ONLY: &[&str] = &[
    "cwd",
    "docker_volumes",
    "docker_image",
    "backend",
    "ssh_host",
    "ssh_user",
    "ssh_port",
    "ssh_key",
];

/// The bot's `config.yaml` for the server: its folders and place here dropped, and on a server boopis set up (`docker`) a
/// container of its own there. `None` when the text is not a YAML mapping (the move is refused rather than send it as it is).
#[must_use]
pub fn for_server(text: &str, docker: bool) -> Option<String> {
    use serde_norway::Value as Y;
    let mut root: Y = if text.trim().is_empty() {
        Y::Mapping(serde_norway::Mapping::new())
    } else {
        serde_norway::from_str(text).ok()?
    };
    let map = root.as_mapping_mut()?;
    let key = Y::String("terminal".to_owned());
    if !map.get(&key).is_none_or(|t| t.is_mapping() || t.is_null()) {
        return None;
    }
    let mut terminal = match map.remove(&key) {
        Some(Y::Mapping(t)) => t,
        _ => serde_norway::Mapping::new(),
    };
    for k in HERE_ONLY {
        terminal.remove(Y::String((*k).to_owned()));
    }
    if docker {
        terminal.insert(
            Y::String("backend".to_owned()),
            Y::String("docker".to_owned()),
        );
        terminal.insert(
            Y::String("docker_image".to_owned()),
            Y::String(super::IMAGE.to_owned()),
        );
    }
    if !terminal.is_empty() {
        map.insert(key, Y::Mapping(terminal));
    }
    serde_norway::to_string(&root).ok()
}

/// `terminal.cwd` of a bot's `config.yaml`, when it names a folder (not the engine's `.`, `auto` or `cwd`).
#[must_use]
pub fn cwd_of(text: &str) -> Option<String> {
    let root: serde_norway::Value = serde_norway::from_str(text).ok()?;
    root.get("terminal")?
        .get("cwd")?
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !matches!(*s, "." | "auto" | "cwd"))
        .map(str::to_owned)
}

/// The providers a `config.yaml` names exactly: `model.provider`, `fallback_providers`, `auxiliary.<task>.provider` and the
/// ladder's tiers (`provider/model`). A name anywhere else (inside a model's slug, a comment) is not a provider of the bot.
#[must_use]
pub fn providers_of(text: &str) -> std::collections::BTreeSet<String> {
    use serde_norway::Value as Y;
    let mut out = std::collections::BTreeSet::new();
    let Ok(root) = serde_norway::from_str::<Y>(text) else {
        return out;
    };
    let mut put = |v: Option<&Y>| {
        if let Some(s) = v
            .and_then(Y::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            out.insert(s.to_owned());
        }
    };
    put(root.get("model").and_then(|m| m.get("provider")));
    if let Some(list) = root.get("fallback_providers").and_then(Y::as_sequence) {
        for f in list {
            if f.is_string() {
                put(Some(f));
            } else {
                put(f.get("provider"));
            }
        }
    }
    if let Some(aux) = root.get("auxiliary").and_then(Y::as_mapping) {
        for (_, task) in aux {
            put(task.get("provider"));
        }
    }
    let tiers = root
        .get("plugins")
        .and_then(|p| p.get("entries"))
        .and_then(|e| e.get("boopis"))
        .and_then(|b| b.get("settings"))
        .and_then(|s| s.get("ladder"))
        .and_then(|l| l.get("tiers"))
        .and_then(Y::as_sequence);
    for tier in tiers.into_iter().flatten() {
        let provider = tier
            .get("model")
            .and_then(Y::as_str)
            .and_then(|m| m.split_once('/'))
            .map(|(p, _)| Y::String(p.to_owned()));
        put(provider.as_ref());
    }
    out
}

fn collect(dir: &Path, rel: &str, out: &mut Vec<(String, bool)>) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if rel.is_empty() && SKIP.contains(&name.as_str()) {
            continue;
        }
        let path = if rel.is_empty() {
            name
        } else {
            format!("{rel}/{name}")
        };
        let kind = entry.file_type()?;
        if kind.is_dir() {
            out.push((path.clone(), true));
            collect(&entry.path(), &path, out)?;
        } else if kind.is_file() {
            out.push((path, false));
        }
        // a link is the bot's way out of its folder, and it is not carried
    }
    Ok(())
}

/// `dir` as a tar with its manifest (`sha256  path` for every file) and `env` as a `.env` of mode 0600, in sorted order.
#[allow(clippy::missing_errors_doc)] // the I/O error of a file that cannot be read, or a folder that is too big
pub fn profile_tar(dir: &Path, env: &[u8]) -> std::io::Result<Zeroizing<Vec<u8>>> {
    profile_tar_with(dir, env, None)
}

/// [`profile_tar`] with `config` in place of the folder's `config.yaml` (the server's copy, [`for_server`]).
#[allow(clippy::missing_errors_doc)] // as `profile_tar`
pub fn profile_tar_with(
    dir: &Path,
    env: &[u8],
    config: Option<&[u8]>,
) -> std::io::Result<Zeroizing<Vec<u8>>> {
    let mut entries = Vec::new();
    collect(dir, "", &mut entries)?;
    entries.sort();
    let mut tar = tar::Builder::new(Vec::new());
    let mut manifest = String::new();
    let mut total = 0usize;
    let put = |tar: &mut tar::Builder<Vec<u8>>, rel: &str, bytes: &[u8], mode: u32| {
        let mut h = tar::Header::new_gnu();
        h.set_entry_type(tar::EntryType::Regular);
        h.set_mode(mode);
        h.set_size(bytes.len() as u64);
        h.set_mtime(0);
        tar.append_data(&mut h, rel, bytes)
    };
    for (rel, is_dir) in &entries {
        if *is_dir {
            let mut h = tar::Header::new_gnu();
            h.set_entry_type(tar::EntryType::Directory);
            h.set_mode(0o700);
            h.set_size(0);
            h.set_mtime(0);
            tar.append_data(&mut h, rel, std::io::empty())?;
        } else {
            let bytes = match config {
                Some(c) if rel == "config.yaml" => c.to_vec(),
                _ => std::fs::read(dir.join(rel))?,
            };
            total += bytes.len();
            if total > MAX_BYTES {
                return Err(std::io::Error::other("The bot is too big to move."));
            }
            let _ = writeln!(manifest, "{}  {rel}", hex::encode(Sha256::digest(&bytes)));
            put(&mut tar, rel, &bytes, 0o600)?;
        }
    }
    let _ = writeln!(manifest, "{}  .env", hex::encode(Sha256::digest(env)));
    put(&mut tar, ".env", env, 0o600)?;
    put(&mut tar, MANIFEST, manifest.as_bytes(), 0o600)?;
    Ok(Zeroizing::new(tar.into_inner()?))
}

/// The arrival, as the engine's user: the tar checked against its checksum and manifest, the `.env` private, then put in place.
/// It ends 73 when the name is taken and leaves nothing behind on any failure.
#[must_use]
pub fn arrive_script(name: &str, sha: &str) -> String {
    format!(
        "set -e; umask 077; P=\"$HOME/.hermes/profiles\"; mkdir -p \"$P\"; n={name}; [ ! -e \"$P/$n\" ] || exit {EXISTS}; d=$(mktemp -d \"$P/.boopis-move.XXXXXX\"); trap 'rm -rf \"$d\"' EXIT; cat > \"$d/in.tar\"; printf '%s  %s\\n' {sha} \"$d/in.tar\" | sha256sum -c --status -; mkdir \"$d/p\"; tar -xf \"$d/in.tar\" -C \"$d/p\" --no-same-owner --no-same-permissions; (cd \"$d/p\" && sha256sum -c --quiet {MANIFEST}); rm -f \"$d/p/{MANIFEST}\"; chmod 600 \"$d/p/.env\"; [ \"$(stat -c %a \"$d/p/.env\")\" = 600 ]; mv \"$d/p\" \"$P/$n\""
    )
}

/// What the server gives back: the folder as a tar in a file of its own (its checksum is the one line printed).
#[must_use]
pub fn pack_script(name: &str) -> String {
    format!(
        "set -e; umask 077; n={name}; p=\"$HOME/.hermes/profiles/$n\"; [ -d \"$p\" ]; t=\"$HOME/.hermes/.boopis-carry.$n.tar\"; tar -cf \"$t\" -C \"$p\" --exclude=./.env --exclude=./gateway.pid --exclude=./gateway_state.json --exclude=./logs .; sha256sum \"$t\" | cut -d' ' -f1"
    )
}

/// The file the pack made, as the command that prints it.
#[must_use]
pub fn cat_script(name: &str) -> String {
    format!("cat \"$HOME/.hermes/.boopis-carry.{name}.tar\"")
}

/// Take the pack away, and with `all` the folder too (after it is safely home).
#[must_use]
pub fn drop_script(name: &str, all: bool) -> String {
    let folder = if all {
        format!(" \"$HOME/.hermes/profiles/{name}\"")
    } else {
        String::new()
    };
    format!("rm -rf \"$HOME/.hermes/.boopis-carry.{name}.tar\"{folder}; exit 0")
}

fn ssh_args(server: &Server, kh: &Path, script: &str) -> Vec<String> {
    super::connect::scripts::run_args(server, kh, script, false)
}

impl Places {
    /// The set-up server `id` as a place that can take bots, or why not.
    fn carrier(root: &Path, id: &str) -> Result<Server> {
        let s = Record::load(root)
            .server(id)
            .cloned()
            .ok_or_else(super::not_found)?;
        if s.set_up.is_none() || s.trusted.is_empty() {
            return Err(refused("That place cannot take bots now."));
        }
        Ok(s)
    }

    /// Send the bot `name` (its folder `home`, its keys `env` as `NAME=value` lines) to the server `id` and check it there. The
    /// bot here is untouched; the caller archives it after this returns.
    #[allow(clippy::missing_errors_doc)] // `hx.bots.exists`, `hx.places.refused`, `hx.places.not_found`
    pub async fn send_bot(
        &self,
        root: &Path,
        id: &str,
        name: &str,
        home: &Path,
        env: Zeroizing<Vec<u8>>,
    ) -> Result<()> {
        let server = Self::carrier(root, id)?;
        self.restore_keys(root).await;
        let docker = server.set_up.as_ref().is_some_and(|u| u.own);
        let text = match std::fs::read_to_string(home.join("config.yaml")) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(Error::Io(e.to_string())),
        };
        let config = for_server(&text, docker)
            .ok_or_else(|| refused("The bot's settings could not be read."))?;
        let dir = home.to_owned();
        let tar = tokio::task::spawn_blocking(move || {
            profile_tar_with(&dir, &env, Some(config.as_bytes()))
        })
        .await
        .map_err(|e| crate::error::joined(&e))?
        .map_err(|e| Error::Io(e.to_string()))?;
        let sha = hex::encode(Sha256::digest(&tar[..]));
        let args = ssh_args(&server, &known_hosts(root), &arrive_script(name, &sha));
        let done = self.remote.run(&args, &tar, LONG, &|_| {}).await;
        match done {
            Ok(x) if x.code == Some(0) => Ok(()),
            Ok(x) if x.code == Some(EXISTS) => Err(exists()),
            Ok(x) => Err(refused(ssh::reason(&x.stderr, x.code))),
            Err(e) => Err(refused(&e)),
        }
    }

    /// Bring the bot `name` home from the server `id`: its folder (not its keys, which never left the host's store) as a tar,
    /// checked against the checksum the server computed. The server's copy is taken away by [`Places::drop_sent`].
    #[allow(clippy::missing_errors_doc)] // `hx.places.refused`
    pub async fn bring_bot(&self, root: &Path, id: &str, name: &str) -> Result<Vec<u8>> {
        let server = Self::carrier(root, id)?;
        self.restore_keys(root).await;
        let kh = known_hosts(root);
        let lines = self
            .run_lines(root, &server, &pack_script(name), false, &[])
            .await?;
        let [sha] = lines.as_slice() else {
            return Err(refused("That place cannot take bots now."));
        };
        let got = self
            .remote
            .fetch(&ssh_args(&server, &kh, &cat_script(name)), LONG, MAX_BYTES)
            .await
            .map_err(|e| refused(&e))?;
        if hex::encode(Sha256::digest(&got)) != *sha {
            return Err(refused("The bot did not arrive whole."));
        }
        Ok(got)
    }

    /// The bot is home: its copy on the server and the pack go.
    /// `true` when the server took them away.
    pub async fn drop_sent(&self, root: &Path, id: &str, name: &str, all: bool) -> bool {
        let Ok(server) = Self::carrier(root, id) else {
            return false;
        };
        let args = ssh_args(&server, &known_hosts(root), &drop_script(name, all));
        let done = self.remote.run(&args, &[], SHORT, &|_| {}).await;
        if !done.as_ref().is_ok_and(|x| x.code == Some(0)) {
            tracing::warn!(server = %id, bot = %name, "the bot's copy on the server could not be taken away");
            return false;
        }
        true
    }
}
