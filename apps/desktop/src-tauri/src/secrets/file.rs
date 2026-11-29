//! The encrypted file store: where boopis keeps keys on Linux when no keychain answers (ADR-0068, the owner's decision of
//! 29 November 2026). Tiling desktops such as Hyprland often run no Secret Service, and without one no key could be saved, so
//! no bot could reply.
//!
//! - **Where:** `<data>/secrets/` in boopis's own data folder, mode 0700. `secrets.json` holds the entries, `key` the random
//!   32-byte key they are sealed with, both mode 0600. Every open puts the modes back if something widened them.
//! - **How:** each value is sealed with ChaCha20-Poly1305 (`ring`, already the host's TLS and ID-token crate) under a fresh
//!   random 96-bit nonce, and the entry's service and account are the associated data, so an entry moved to another name
//!   does not open. The service must start with `boopis.` here too.
//! - **What it protects against:** the same as `gh` and the Docker CLI on Linux: another user, a backup or a sync that copies
//!   the entries without the key, a casual read. Not a program running as the same user, which can read the key too.
//! - **Writes** go to a temporary file (0600) that is synced and renamed over the old one, under a lock (`lock`, `flock`) so
//!   the app and a `boopis` command never interleave.
//! - **Damage** fails closed: a file that does not parse, an entry that does not open (a wrong key) or a key of the wrong
//!   length is never read as empty. A read says so in one sentence; a write moves an unreadable file aside to
//!   `secrets.json.damaged` and starts a new one, since what it held cannot be read by anyone.

use std::fs::{self, File, OpenOptions, Permissions};
use std::io::{ErrorKind, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use ring::aead::{Aad, CHACHA20_POLY1305, LessSafeKey, NONCE_LEN, Nonce, UnboundKey};
use serde::{Deserialize, Serialize};

use super::store::{SecretStore, validate_name, validate_value};
use crate::error::{Error, Result};

/// The entries.
pub const DATA_FILE: &str = "secrets.json";
/// The key the entries are sealed with.
pub const KEY_FILE: &str = "key";
/// Where an unreadable data file is moved before a write starts a new one.
pub const DAMAGED_FILE: &str = "secrets.json.damaged";
const LOCK_FILE: &str = "lock";
const TEMP_FILE: &str = "secrets.json.tmp";
const KEY_LEN: usize = 32;
const TAG_LEN: usize = 16;
const VERSION: u32 = 1;
const DIR_MODE: u32 = 0o700;
const FILE_MODE: u32 = 0o600;

#[derive(Debug, Serialize, Deserialize)]
struct Data {
    version: u32,
    entries: Vec<Entry>,
}

impl Default for Data {
    fn default() -> Self {
        Self {
            version: VERSION,
            entries: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Entry {
    service: String,
    account: String,
    /// hex of nonce, then ciphertext and tag
    sealed: String,
}

/// The encrypted file store in one folder.
#[derive(Debug)]
pub struct FileStore {
    dir: PathBuf,
    lock: Mutex<()>,
}

/// A read that found the store damaged: what a person reads, after keeping `detail` for Diagnostics.
fn damaged(detail: &str) -> Error {
    crate::error::keep(
        "hx.secrets.failed",
        &format!("the key file store: {detail}"),
    );
    Error::Secrets("Saved keys can't be read and need adding again.".into())
}

/// A file operation failed: what a person reads, after keeping what the system said.
fn io_failed(what: &str, e: &std::io::Error) -> Error {
    crate::error::keep(
        "hx.secrets.failed",
        &format!("the key file store: {what}: {e}"),
    );
    Error::Secrets("Keys couldn't be saved here.".into())
}

fn tighten(path: &Path, mode: u32) -> Result<()> {
    let meta = fs::symlink_metadata(path).map_err(|e| io_failed("stat", &e))?;
    if meta.file_type().is_symlink() {
        return Err(damaged(&format!("{} is a link", path.display())));
    }
    if meta.permissions().mode() & 0o777 != mode {
        fs::set_permissions(path, Permissions::from_mode(mode))
            .map_err(|e| io_failed("chmod", &e))?;
    }
    Ok(())
}

fn aad(service: &str, account: &str) -> Vec<u8> {
    format!("boopis-secrets-v{VERSION}\0{service}\0{account}").into_bytes()
}

fn sealing_key(bytes: &[u8]) -> Result<LessSafeKey> {
    UnboundKey::new(&CHACHA20_POLY1305, bytes)
        .map(LessSafeKey::new)
        .map_err(|_| damaged("the key is not 32 bytes"))
}

fn seal(key: &LessSafeKey, service: &str, account: &str, value: &str) -> Result<String> {
    let mut nonce = [0u8; NONCE_LEN];
    getrandom::fill(&mut nonce)
        .map_err(|e| io_failed("random bytes", &std::io::Error::other(e.to_string())))?;
    let mut sealed = value.as_bytes().to_vec();
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        Aad::from(aad(service, account)),
        &mut sealed,
    )
    .map_err(|_| damaged("sealing failed"))?;
    let mut out = nonce.to_vec();
    out.extend_from_slice(&sealed);
    Ok(hex::encode(out))
}

fn open(key: &LessSafeKey, entry: &Entry) -> Result<String> {
    let raw = hex::decode(&entry.sealed).map_err(|_| damaged("an entry is not hex"))?;
    if raw.len() < NONCE_LEN + TAG_LEN {
        return Err(damaged("an entry is too short"));
    }
    let (nonce, rest) = raw.split_at(NONCE_LEN);
    let nonce = Nonce::try_assume_unique_for_key(nonce).map_err(|_| damaged("a bad nonce"))?;
    let mut body = rest.to_vec();
    let plain = key
        .open_in_place(
            nonce,
            Aad::from(aad(&entry.service, &entry.account)),
            &mut body,
        )
        .map_err(|_| damaged("an entry does not open with this key"))?;
    String::from_utf8(plain.to_vec()).map_err(|_| damaged("an entry is not text"))
}

/// Write `bytes` to a new file at `path`, mode 0600, synced.
fn write_new(path: &Path, bytes: &[u8]) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => {}
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(io_failed("remove a stale file", &e)),
    }
    let mut f = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(FILE_MODE)
        .open(path)
        .map_err(|e| io_failed("create", &e))?;
    f.write_all(bytes).map_err(|e| io_failed("write", &e))?;
    f.sync_all().map_err(|e| io_failed("sync", &e))
}

/// An exclusive `flock` on the store's lock file, held until it is dropped.
struct Held(File);

impl Drop for Held {
    #[allow(unsafe_code)] // flock has no std wrapper; the descriptor is this open file's own
    fn drop(&mut self) {
        // SAFETY: the descriptor is this open file's own, alive for the call.
        unsafe { libc::flock(self.0.as_raw_fd(), libc::LOCK_UN) };
    }
}

impl FileStore {
    /// The store in `dir` (`<data>/secrets`). Nothing is created until the first call.
    #[must_use]
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            lock: Mutex::new(()),
        }
    }

    /// The store's folder.
    #[must_use]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn ensure_dir(&self) -> Result<()> {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(DIR_MODE)
            .create(&self.dir)
            .map_err(|e| io_failed("create the folder", &e))?;
        tighten(&self.dir, DIR_MODE)
    }

    #[allow(unsafe_code)] // flock has no std wrapper; the descriptor is this open file's own
    fn hold(&self) -> Result<Held> {
        self.ensure_dir()?;
        let path = self.dir.join(LOCK_FILE);
        let f = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(FILE_MODE)
            .open(&path)
            .map_err(|e| io_failed("open the lock", &e))?;
        // SAFETY: as in `Held::drop`.
        if unsafe { libc::flock(f.as_raw_fd(), libc::LOCK_EX) } != 0 {
            return Err(io_failed("lock", &std::io::Error::last_os_error()));
        }
        Ok(Held(f))
    }

    /// Run `f` under the in-process and the cross-process lock.
    fn locked<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        let _guard = self.lock.lock().unwrap_or_else(PoisonError::into_inner);
        let _held = self.hold()?;
        f()
    }

    /// The key, made when `create` and there is none.
    fn key(&self, create: bool) -> Result<Option<LessSafeKey>> {
        let path = self.dir.join(KEY_FILE);
        match fs::read(&path) {
            Ok(bytes) => {
                tighten(&path, FILE_MODE)?;
                if bytes.len() != KEY_LEN {
                    return Err(damaged("the key is not 32 bytes"));
                }
                sealing_key(&bytes).map(Some)
            }
            Err(e) if e.kind() == ErrorKind::NotFound && create => {
                let mut bytes = [0u8; KEY_LEN];
                getrandom::fill(&mut bytes).map_err(|e| {
                    io_failed("random bytes", &std::io::Error::other(e.to_string()))
                })?;
                write_new(&path, &bytes)?;
                sealing_key(&bytes).map(Some)
            }
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(io_failed("read the key", &e)),
        }
    }

    fn read(&self) -> Result<Data> {
        let path = self.dir.join(DATA_FILE);
        match fs::read(&path) {
            Ok(bytes) => {
                tighten(&path, FILE_MODE)?;
                let data: Data = serde_json::from_slice(&bytes)
                    .map_err(|_| damaged("the file does not parse"))?;
                if data.version != VERSION {
                    return Err(damaged(&format!("version {}", data.version)));
                }
                Ok(data)
            }
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Data::default()),
            Err(e) => Err(io_failed("read", &e)),
        }
    }

    /// The entries to write over: an unreadable file is moved aside first (nobody can read what it held).
    fn read_for_write(&self) -> Result<Data> {
        match self.read() {
            Ok(d) => Ok(d),
            Err(Error::Secrets(_)) if self.dir.join(DATA_FILE).is_file() => {
                fs::rename(self.dir.join(DATA_FILE), self.dir.join(DAMAGED_FILE))
                    .map_err(|e| io_failed("move the damaged file aside", &e))?;
                Ok(Data::default())
            }
            Err(e) => Err(e),
        }
    }

    fn write(&self, data: &Data) -> Result<()> {
        let bytes = serde_json::to_vec_pretty(data)
            .map_err(|e| io_failed("encode", &std::io::Error::other(e)))?;
        let temp = self.dir.join(TEMP_FILE);
        write_new(&temp, &bytes)?;
        fs::rename(&temp, self.dir.join(DATA_FILE)).map_err(|e| io_failed("replace", &e))?;
        if let Ok(d) = File::open(&self.dir) {
            let _ = d.sync_all();
        }
        Ok(())
    }

    /// Every entry, opened, for moving them into a keychain that appeared later.
    ///
    /// # Errors
    /// `Secrets` when the store is damaged.
    pub fn all(&self) -> Result<Vec<(String, String, String)>> {
        self.locked(|| {
            let data = self.read()?;
            if data.entries.is_empty() {
                return Ok(Vec::new());
            }
            let key = self
                .key(false)?
                .ok_or_else(|| damaged("entries but no key"))?;
            data.entries
                .iter()
                .map(|e| Ok((e.service.clone(), e.account.clone(), open(&key, e)?)))
                .collect()
        })
    }

    /// Remove the entries and the key, once they live in the keychain.
    ///
    /// # Errors
    /// `Secrets` when a file could not be removed.
    pub fn clear(&self) -> Result<()> {
        self.locked(|| {
            for name in [DATA_FILE, KEY_FILE] {
                match fs::remove_file(self.dir.join(name)) {
                    Ok(()) => {}
                    Err(e) if e.kind() == ErrorKind::NotFound => {}
                    Err(e) => return Err(io_failed("remove", &e)),
                }
            }
            Ok(())
        })
    }
}

impl SecretStore for FileStore {
    fn set(&self, service: &str, account: &str, value: &str) -> Result<()> {
        validate_name(service, account)?;
        validate_value(value)?;
        self.locked(|| {
            let mut data = self.read_for_write()?;
            let key = self.key(true)?.ok_or_else(|| damaged("no key"))?;
            let sealed = seal(&key, service, account, value)?;
            data.entries
                .retain(|e| !(e.service == service && e.account == account));
            data.entries.push(Entry {
                service: service.to_owned(),
                account: account.to_owned(),
                sealed,
            });
            self.write(&data)
        })
    }

    fn get(&self, service: &str, account: &str) -> Result<Option<String>> {
        validate_name(service, account)?;
        self.locked(|| {
            let data = self.read()?;
            let Some(entry) = data
                .entries
                .iter()
                .find(|e| e.service == service && e.account == account)
            else {
                return Ok(None);
            };
            let key = self
                .key(false)?
                .ok_or_else(|| damaged("an entry but no key"))?;
            open(&key, entry).map(Some)
        })
    }

    fn delete(&self, service: &str, account: &str) -> Result<()> {
        validate_name(service, account)?;
        self.locked(|| {
            let mut data = self.read()?;
            let before = data.entries.len();
            data.entries
                .retain(|e| !(e.service == service && e.account == account));
            if data.entries.len() == before {
                return Ok(());
            }
            self.write(&data)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, FileStore) {
        let t = tempfile::tempdir().unwrap();
        let s = FileStore::new(t.path().join("data").join("secrets"));
        (t, s)
    }

    fn mode(p: &Path) -> u32 {
        fs::metadata(p).unwrap().permissions().mode() & 0o777
    }

    #[test]
    fn a_value_round_trips_is_replaced_and_deleted() {
        let (_t, s) = store();
        assert_eq!(
            s.get("boopis.provider.openrouter", "api_key").unwrap(),
            None
        );
        s.set("boopis.provider.openrouter", "api_key", "sk-or-v1-first")
            .unwrap();
        s.set("boopis.chatgpt", "id_token", &"e".repeat(2400))
            .unwrap();
        s.set("boopis.provider.openrouter", "api_key", "sk-or-v1-second")
            .unwrap();
        assert_eq!(
            s.get("boopis.provider.openrouter", "api_key")
                .unwrap()
                .as_deref(),
            Some("sk-or-v1-second")
        );
        assert_eq!(
            s.get("boopis.chatgpt", "id_token").unwrap(),
            Some("e".repeat(2400))
        );
        // a second store on the same folder (another process) reads the same
        let again = FileStore::new(s.dir().to_path_buf());
        assert_eq!(
            again
                .get("boopis.provider.openrouter", "api_key")
                .unwrap()
                .as_deref(),
            Some("sk-or-v1-second")
        );
        s.delete("boopis.provider.openrouter", "api_key").unwrap();
        s.delete("boopis.provider.openrouter", "api_key").unwrap();
        assert_eq!(
            s.get("boopis.provider.openrouter", "api_key").unwrap(),
            None
        );
        assert_eq!(s.all().unwrap().len(), 1);
    }

    #[test]
    fn the_value_is_never_on_disk_in_the_clear() {
        let (_t, s) = store();
        s.set("boopis.provider.openai", "api_key", "sk-plain-text-marker")
            .unwrap();
        for name in [DATA_FILE, KEY_FILE] {
            let bytes = fs::read(s.dir().join(name)).unwrap();
            let text = String::from_utf8_lossy(&bytes);
            assert!(!text.contains("sk-plain-text-marker"), "{name}");
            assert!(
                !text.contains(&hex::encode("sk-plain-text-marker")),
                "{name}"
            );
        }
        assert!(!s.dir().join(TEMP_FILE).exists());
    }

    #[test]
    fn the_folder_is_0700_and_the_files_0600_and_widened_modes_are_put_back() {
        let (_t, s) = store();
        s.set("boopis.x", "k", "v").unwrap();
        assert_eq!(mode(s.dir()), 0o700);
        assert_eq!(mode(&s.dir().join(DATA_FILE)), 0o600);
        assert_eq!(mode(&s.dir().join(KEY_FILE)), 0o600);
        assert_eq!(mode(&s.dir().join(LOCK_FILE)), 0o600);
        fs::set_permissions(s.dir(), Permissions::from_mode(0o755)).unwrap();
        fs::set_permissions(s.dir().join(DATA_FILE), Permissions::from_mode(0o644)).unwrap();
        fs::set_permissions(s.dir().join(KEY_FILE), Permissions::from_mode(0o644)).unwrap();
        assert_eq!(s.get("boopis.x", "k").unwrap().as_deref(), Some("v"));
        assert_eq!(mode(s.dir()), 0o700);
        assert_eq!(mode(&s.dir().join(DATA_FILE)), 0o600);
        assert_eq!(mode(&s.dir().join(KEY_FILE)), 0o600);
    }

    #[test]
    fn a_wrong_key_fails_closed_and_never_reads_as_empty() {
        let (_t, s) = store();
        s.set("boopis.x", "k", "secret").unwrap();
        fs::write(s.dir().join(KEY_FILE), [7u8; KEY_LEN]).unwrap();
        let e = s.get("boopis.x", "k").unwrap_err();
        assert_eq!(e.code(), "hx.secrets.failed");
        assert_eq!(
            e.to_string(),
            "Saved keys can't be read and need adding again."
        );
        assert!(s.all().is_err());
        // a key of the wrong length, and a missing key with entries, are damage too
        fs::write(s.dir().join(KEY_FILE), [7u8; 5]).unwrap();
        assert!(s.get("boopis.x", "k").is_err());
        fs::remove_file(s.dir().join(KEY_FILE)).unwrap();
        assert!(s.get("boopis.x", "k").is_err());
    }

    #[test]
    fn an_entry_moved_to_another_name_does_not_open() {
        let (_t, s) = store();
        s.set("boopis.a", "k", "for a").unwrap();
        let path = s.dir().join(DATA_FILE);
        let text = fs::read_to_string(&path)
            .unwrap()
            .replace("boopis.a", "boopis.b");
        fs::write(&path, text).unwrap();
        assert!(s.get("boopis.b", "k").is_err());
    }

    #[test]
    fn a_corrupt_file_fails_reads_and_a_write_moves_it_aside() {
        let (_t, s) = store();
        s.set("boopis.x", "k", "v").unwrap();
        fs::write(s.dir().join(DATA_FILE), b"{ not json").unwrap();
        let e = s.get("boopis.x", "k").unwrap_err();
        assert_eq!(e.code(), "hx.secrets.failed");
        assert!(s.delete("boopis.x", "k").is_err());
        // a truncated entry is damage too
        s.set("boopis.y", "k", "w").unwrap();
        assert!(s.dir().join(DAMAGED_FILE).is_file());
        assert_eq!(s.get("boopis.y", "k").unwrap().as_deref(), Some("w"));
        assert_eq!(s.get("boopis.x", "k").unwrap(), None);
        let path = s.dir().join(DATA_FILE);
        let mut data: Data = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        data.entries[0].sealed.truncate(20);
        fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        assert!(s.get("boopis.y", "k").is_err());
        // another version is not read as this one
        fs::write(&path, br#"{"version":2,"entries":[]}"#).unwrap();
        assert!(s.get("boopis.y", "k").is_err());
    }

    #[test]
    fn only_the_boopis_namespace_and_plain_values_are_accepted() {
        let (_t, s) = store();
        for (service, account) in [
            ("openai", "api_key"),
            ("login", "x"),
            ("boopis.x", "a b"),
            ("", "a"),
        ] {
            assert_eq!(
                s.set(service, account, "v").unwrap_err().code(),
                "hx.invalid_params",
                "{service:?} {account:?}"
            );
            assert!(s.get(service, account).is_err());
            assert!(s.delete(service, account).is_err());
        }
        assert!(s.set("boopis.x", "k", "").is_err());
        assert!(
            s.set(
                "boopis.x",
                "k",
                &"x".repeat(super::super::store::MAX_VALUE + 1)
            )
            .is_err()
        );
        assert!(!s.dir().join(DATA_FILE).exists());
    }

    #[test]
    fn clear_removes_the_entries_and_the_key() {
        let (_t, s) = store();
        s.set("boopis.x", "k", "v").unwrap();
        s.clear().unwrap();
        assert!(!s.dir().join(DATA_FILE).exists() && !s.dir().join(KEY_FILE).exists());
        assert_eq!(s.get("boopis.x", "k").unwrap(), None);
        assert!(s.all().unwrap().is_empty());
    }
}
