//! The one store the host uses: the OS keychain, or on Linux the encrypted file store when no keychain answers (ADR-0068).
//!
//! - **Chosen once per install.** The first call asks the keychain for an entry that does not exist. An answer (found or not)
//!   chooses the keychain; "no keychain answered" (`hx.secrets.unavailable`) chooses the file. The choice is written to
//!   `<data>/secrets/store` and read from there ever after, so a keychain that stops answering later is reported, never
//!   swapped for an empty file, and keys never split between two places.
//! - **A keychain that appears later** takes the file's entries: while the choice is the file, each start asks the keychain
//!   again, and when it answers every entry is copied into it, the choice becomes the keychain, and the file and its key are
//!   removed. One entry that does not copy keeps everything where it was.
//! - macOS and Windows always have a keychain: they never choose the file.
//! - Every call still goes through `validate_name` (`boopis.` services only) wherever it is served.

#[cfg(target_os = "linux")]
use std::path::Path;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use super::store::{Keychain, SecretStore};
use crate::error::{Error, Result};

/// The file that keeps the choice, in the store's folder.
pub const CHOICE_FILE: &str = "store";
/// The service and account asked for when probing the keychain. Never written.
const PROBE: (&str, &str) = ("boopis.store", "probe");

/// Which store holds the keys.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// The OS keychain.
    Keychain,
    /// The encrypted file in boopis's data folder.
    File,
}

impl Kind {
    /// The word the UI and the choice file use.
    #[must_use]
    pub const fn word(self) -> &'static str {
        match self {
            Self::Keychain => "keychain",
            Self::File => "file",
        }
    }
}

/// The host's store: the keychain or the file, chosen on first use.
pub struct HostStore {
    keychain: Arc<dyn SecretStore>,
    dir: Option<PathBuf>,
    file_allowed: bool,
    chosen: OnceLock<(Kind, Option<Arc<dyn SecretStore>>)>,
    changed: super::changes::Changes,
}

impl std::fmt::Debug for HostStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("HostStore")
            .field("dir", &self.dir)
            .finish_non_exhaustive()
    }
}

/// The store's folder: `<data>/<app id>/secrets`.
#[must_use]
pub fn default_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|d| d.join(crate::gpu::APP_IDENTIFIER).join("secrets"))
}

/// The process's one host store (the app, `boopis` commands): every caller shares the choice and the file's lock.
#[must_use]
pub fn host_store() -> Arc<HostStore> {
    static HOST: OnceLock<Arc<HostStore>> = OnceLock::new();
    HOST.get_or_init(|| {
        Arc::new(HostStore::new(
            Arc::new(Keychain),
            default_dir(),
            cfg!(target_os = "linux"),
        ))
    })
    .clone()
}

#[cfg(target_os = "linux")]
fn read_choice(dir: &Path) -> Option<Kind> {
    match std::fs::read_to_string(dir.join(CHOICE_FILE)).ok()?.trim() {
        "keychain" => Some(Kind::Keychain),
        "file" => Some(Kind::File),
        _ => None,
    }
}

#[cfg(target_os = "linux")]
fn write_choice(dir: &Path, kind: Kind) {
    use std::io::Write;
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
    let written = std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(dir)
        .and_then(|()| {
            std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(dir.join(CHOICE_FILE))
        })
        .and_then(|mut f| f.write_all(format!("{}\n", kind.word()).as_bytes()));
    if let Err(e) = written {
        tracing::warn!(error = %e, "could not keep the key store's choice; it is made again next start");
    }
}

impl HostStore {
    /// A store over `keychain`, keeping its choice and its file in `dir`. With `file_allowed` false (macOS, Windows) or no
    /// folder, it is the keychain.
    #[must_use]
    pub fn new(keychain: Arc<dyn SecretStore>, dir: Option<PathBuf>, file_allowed: bool) -> Self {
        Self {
            keychain,
            dir,
            file_allowed,
            chosen: OnceLock::new(),
            changed: super::changes::Changes::default(),
        }
    }

    /// Whether the keychain answers: an entry asked for comes back or is missing, rather than "no keychain".
    fn keychain_answers(&self) -> bool {
        !matches!(
            self.keychain.get(PROBE.0, PROBE.1),
            Err(Error::SecretsUnavailable(_))
        )
    }

    #[cfg(target_os = "linux")]
    fn file_store(dir: &Path) -> Arc<dyn SecretStore> {
        Arc::new(super::file::FileStore::new(dir.to_path_buf()))
    }

    /// Move the file's entries into the keychain that now answers. `true` when they all moved and the file is gone.
    #[cfg(target_os = "linux")]
    fn move_into_keychain(&self, dir: &Path) -> bool {
        let file = super::file::FileStore::new(dir.to_path_buf());
        let entries = match file.all() {
            Ok(e) => e,
            Err(e) => {
                tracing::warn!(error = %e, "the key file could not be read; its keys stay where they are");
                return false;
            }
        };
        for (service, account, value) in &entries {
            if let Err(e) = self.keychain.set(service, account, value) {
                tracing::warn!(error = %e, "a key did not move to the keychain; the file keeps them all");
                return false;
            }
        }
        write_choice(dir, Kind::Keychain);
        if let Err(e) = file.clear() {
            tracing::warn!(error = %e, "the key file stays after its keys moved to the keychain");
        }
        tracing::info!(
            moved = entries.len(),
            "the keychain answers now: the saved keys moved into it"
        );
        true
    }

    fn choose(&self) -> (Kind, Option<Arc<dyn SecretStore>>) {
        let dir = match (&self.dir, self.file_allowed) {
            (Some(d), true) => d.clone(),
            _ => return (Kind::Keychain, None),
        };
        #[cfg(target_os = "linux")]
        {
            match read_choice(&dir) {
                Some(Kind::Keychain) => (Kind::Keychain, None),
                Some(Kind::File) => {
                    if self.keychain_answers() && self.move_into_keychain(&dir) {
                        (Kind::Keychain, None)
                    } else {
                        (Kind::File, Some(Self::file_store(&dir)))
                    }
                }
                None => {
                    let kind = if self.keychain_answers() {
                        Kind::Keychain
                    } else {
                        Kind::File
                    };
                    write_choice(&dir, kind);
                    tracing::info!(
                        store = kind.word(),
                        "the key store was chosen for this install"
                    );
                    let file = (kind == Kind::File).then(|| Self::file_store(&dir));
                    (kind, file)
                }
            }
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = dir;
            (Kind::Keychain, None)
        }
    }

    fn chosen(&self) -> &(Kind, Option<Arc<dyn SecretStore>>) {
        self.chosen.get_or_init(|| self.choose())
    }

    fn active(&self) -> &dyn SecretStore {
        match self.chosen() {
            (_, Some(file)) => file.as_ref(),
            (_, None) => self.keychain.as_ref(),
        }
    }

    /// Which store holds the keys (chooses it on the first call; a D-Bus round trip on Linux, so call it off the main thread).
    #[must_use]
    pub fn kind(&self) -> Kind {
        self.chosen().0
    }
}

impl SecretStore for HostStore {
    fn set(&self, service: &str, account: &str, value: &str) -> Result<()> {
        let store = self.active();
        self.changed
            .around(store, (service, account), Some(value), || {
                store.set(service, account, value)
            })
    }

    fn renew(&self, service: &str, account: &str, value: &str) -> Result<()> {
        self.active().set(service, account, value)
    }

    fn get(&self, service: &str, account: &str) -> Result<Option<String>> {
        self.active().get(service, account)
    }

    fn delete(&self, service: &str, account: &str) -> Result<()> {
        let store = self.active();
        self.changed.around(store, (service, account), None, || {
            store.delete(service, account)
        })
    }

    fn changes(&self) -> Option<u64> {
        Some(self.changed.so_far())
    }

    fn changed_at(&self, service: &str) -> Option<std::time::Instant> {
        self.changed.last(service)
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use std::sync::atomic::Ordering;

    use super::super::store::MemoryStore;
    use super::*;

    fn keychain(up: bool) -> Arc<MemoryStore> {
        let m = Arc::new(MemoryStore::default());
        m.unavailable.store(!up, Ordering::Relaxed);
        m
    }

    #[test]
    fn no_keychain_chooses_the_file_and_the_choice_is_sticky() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("secrets");
        let kc = keychain(false);
        let s = HostStore::new(kc.clone(), Some(dir.clone()), true);
        assert_eq!(s.kind(), Kind::File);
        s.set("boopis.provider.openrouter", "api_key", "sk-or-v1-x")
            .unwrap();
        assert_eq!(
            s.get("boopis.provider.openrouter", "api_key")
                .unwrap()
                .as_deref(),
            Some("sk-or-v1-x")
        );
        assert!(dir.join(super::super::file::DATA_FILE).is_file());
        assert_eq!(
            std::fs::read_to_string(dir.join(CHOICE_FILE))
                .unwrap()
                .trim(),
            "file"
        );
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join(CHOICE_FILE))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        // a later start reads the choice and the file
        let again = HostStore::new(kc, Some(dir), true);
        assert_eq!(again.kind(), Kind::File);
        assert_eq!(
            again
                .get("boopis.provider.openrouter", "api_key")
                .unwrap()
                .as_deref(),
            Some("sk-or-v1-x")
        );
    }

    #[test]
    fn a_keychain_that_answers_is_chosen_and_kept_when_it_stops() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("secrets");
        let kc = keychain(true);
        let s = HostStore::new(kc.clone(), Some(dir.clone()), true);
        assert_eq!(s.kind(), Kind::Keychain);
        s.set("boopis.x", "k", "v").unwrap();
        assert_eq!(kc.get("boopis.x", "k").unwrap().as_deref(), Some("v"));
        assert!(!dir.join(super::super::file::DATA_FILE).exists());
        // the keychain stops answering: still the keychain, and the failure is reported, never an empty file
        kc.unavailable.store(true, Ordering::Relaxed);
        let later = HostStore::new(kc, Some(dir), true);
        assert_eq!(later.kind(), Kind::Keychain);
        assert_eq!(
            later.get("boopis.x", "k").unwrap_err().code(),
            "hx.secrets.unavailable"
        );
    }

    #[test]
    fn a_keychain_that_appears_later_takes_the_file_s_keys() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("secrets");
        let kc = keychain(false);
        let s = HostStore::new(kc.clone(), Some(dir.clone()), true);
        s.set("boopis.a", "k", "one").unwrap();
        s.set("boopis.b", "k", "two").unwrap();
        kc.unavailable.store(false, Ordering::Relaxed);
        let later = HostStore::new(kc.clone(), Some(dir.clone()), true);
        assert_eq!(later.kind(), Kind::Keychain);
        assert_eq!(later.get("boopis.a", "k").unwrap().as_deref(), Some("one"));
        assert_eq!(kc.get("boopis.b", "k").unwrap().as_deref(), Some("two"));
        assert!(!dir.join(super::super::file::DATA_FILE).exists());
        assert!(!dir.join(super::super::file::KEY_FILE).exists());
        assert_eq!(
            std::fs::read_to_string(dir.join(CHOICE_FILE))
                .unwrap()
                .trim(),
            "keychain"
        );
    }

    #[test]
    fn without_the_file_allowed_or_a_folder_it_is_the_keychain() {
        let t = tempfile::tempdir().unwrap();
        let s = HostStore::new(keychain(false), Some(t.path().join("s")), false);
        assert_eq!(s.kind(), Kind::Keychain);
        assert_eq!(
            s.set("boopis.x", "k", "v").unwrap_err().code(),
            "hx.secrets.unavailable"
        );
        assert!(!t.path().join("s").exists());
        assert_eq!(
            HostStore::new(keychain(false), None, true).kind(),
            Kind::Keychain
        );
    }

    #[test]
    fn the_file_refuses_names_outside_boopis() {
        let t = tempfile::tempdir().unwrap();
        let s = HostStore::new(keychain(false), Some(t.path().join("s")), true);
        assert!(s.set("openai", "api_key", "v").is_err());
        assert!(s.get("login", "x").is_err());
    }

    struct Watching(
        std::sync::OnceLock<Arc<HostStore>>,
        std::sync::Mutex<Vec<u64>>,
    );

    impl SecretStore for Watching {
        fn set(&self, _: &str, _: &str, _: &str) -> Result<()> {
            let now = self.0.get().and_then(|s| s.changes()).unwrap_or(0);
            if let Ok(mut seen) = self.1.lock() {
                seen.push(now);
            }
            Ok(())
        }
        fn get(&self, _: &str, _: &str) -> Result<Option<String>> {
            Ok(None)
        }
        fn delete(&self, _: &str, _: &str) -> Result<()> {
            Ok(())
        }
    }

    #[test]
    fn a_change_counts_before_and_after_the_write_so_one_seen_inside_it_is_never_the_last() {
        let inner = Arc::new(Watching(
            std::sync::OnceLock::new(),
            std::sync::Mutex::default(),
        ));
        let s = Arc::new(HostStore::new(inner.clone(), None, false));
        assert!(inner.0.set(s.clone()).is_ok());
        let before = s.changes().unwrap();
        s.set("boopis.provider.x", "api_key", "k").unwrap();
        let inside = inner.1.lock().unwrap()[0];
        assert!(before < inside && inside < s.changes().unwrap());
    }

    #[test]
    fn a_renewed_token_and_a_value_that_was_there_are_no_change() {
        let s = HostStore::new(keychain(true), None, true);
        s.set("boopis.xai", "access_token", "a").unwrap();
        let (count, at) = (s.changes(), s.changed_at("boopis.xai"));
        assert!(at.is_some() && s.changed_at("boopis.chatgpt").is_none());
        s.set("boopis.xai", "access_token", "a").unwrap();
        s.renew("boopis.xai", "access_token", "b").unwrap();
        s.delete("boopis.xai", "never_there").unwrap();
        assert_eq!((s.changes(), s.changed_at("boopis.xai")), (count, at));
        assert_eq!(
            s.get("boopis.xai", "access_token").unwrap().as_deref(),
            Some("b")
        );
        s.delete("boopis.xai", "access_token").unwrap();
        assert_ne!(s.changes(), count);
    }
}
