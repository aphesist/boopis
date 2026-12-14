//! What the relay of this computer holds: the computers that may ask it (their relay certificates, given at pairing, one per key
//! tag) and for each the MACs it enrolled, and the limits on how often it is asked.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

const MAX_ASKERS: usize = 32;
const MAX_MACS: usize = 16;
/// Wakes one asker may ask for in a minute.
pub const PER_ASKER: usize = 3;
/// Wakes all askers together may ask for in a minute.
pub const ALL: usize = 10;
/// Enrolls or forgets one asker may ask for in a minute.
pub const EDITS: usize = 20;
/// The least time between two wakes of one MAC.
pub const SAME_MAC_MS: u64 = 10_000;
const MINUTE_MS: u64 = 60_000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Asker {
    tag: String,
    fp: String,
    macs: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    askers: Vec<Asker>,
}

static WRITE: Mutex<()> = Mutex::new(());

/// The file of pins and enrolled MACs, `<root>/boopis/relay.json`.
#[derive(Debug, Clone)]
pub struct Table(PathBuf);

impl Table {
    /// The table under the engine's `root`.
    #[must_use]
    pub fn at(root: &Path) -> Self {
        Self(root.join("boopis").join("relay.json"))
    }

    fn load(&self) -> Saved {
        std::fs::read_to_string(&self.0)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    fn change<T>(&self, f: impl FnOnce(&mut Saved) -> T) -> Result<T, String> {
        let _held = WRITE
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut s = self.load();
        let out = f(&mut s);
        let text = serde_json::to_vec_pretty(&s).map_err(|e| e.to_string())?;
        boopis_hostops::write_private(&self.0, &text).map_err(|r| r.message)?;
        Ok(out)
    }

    /// Let the computer whose key is `tag` ask, by its relay certificate `fp` (64 hex digits).
    #[allow(clippy::missing_errors_doc)] // The file could not be written, or there are as many as are kept.
    pub fn pin(&self, tag: &str, fp: &str) -> Result<(), String> {
        let full = self.change(|s| {
            s.askers.retain(|a| a.tag != tag);
            if s.askers.len() >= MAX_ASKERS {
                return true;
            }
            s.askers.push(Asker {
                tag: tag.to_owned(),
                fp: fp.to_owned(),
                macs: Vec::new(),
            });
            false
        })?;
        if full {
            Err("That is as many computers as boopis keeps.".to_owned())
        } else {
            Ok(())
        }
    }

    /// The computer whose key is `tag` may ask no more.
    pub fn unpin(&self, tag: &str) {
        let _ = self.change(|s| s.askers.retain(|a| a.tag != tag));
    }

    /// The computer whose relay certificate is `fp` may ask no more.
    pub fn unpin_fp(&self, fp: &[u8; 32]) {
        let want = super::id::hex(fp);
        let _ = self.change(|s| s.askers.retain(|a| a.fp != want));
    }

    /// Drop every pin whose key tag `keep` refuses (its key is no longer in the authorized keys).
    pub fn prune(&self, keep: impl Fn(&str) -> bool) {
        let _ = self.change(|s| s.askers.retain(|a| keep(&a.tag)));
    }

    /// The certificates that may ask, as 64 hex digits each.
    #[must_use]
    pub fn fps(&self) -> Vec<String> {
        self.load().askers.into_iter().map(|a| a.fp).collect()
    }

    /// Nobody may ask.
    pub fn unpin_all(&self) {
        let _ = self.change(|s| s.askers.clear());
    }

    /// Whether the certificate `fp` was given at a pairing.
    #[must_use]
    pub fn has(&self, fp: &[u8; 32]) -> bool {
        let want = super::id::hex(fp);
        self.load().askers.iter().any(|a| a.fp == want)
    }

    /// Whether `fp` enrolled `mac`.
    #[must_use]
    pub fn allows(&self, fp: &[u8; 32], mac: &str) -> bool {
        let want = super::id::hex(fp);
        self.load()
            .askers
            .iter()
            .any(|a| a.fp == want && a.macs.iter().any(|m| m == mac))
    }

    /// `fp` says `mac` is one of the computers paired with it. `false` when `fp` is not pinned or has enrolled as many as are kept.
    #[must_use]
    pub fn enroll(&self, fp: &[u8; 32], mac: &str) -> bool {
        let want = super::id::hex(fp);
        self.change(|s| {
            let Some(a) = s.askers.iter_mut().find(|a| a.fp == want) else {
                return false;
            };
            if a.macs.iter().any(|m| m == mac) {
                return true;
            }
            if a.macs.len() >= MAX_MACS {
                return false;
            }
            a.macs.push(mac.to_owned());
            true
        })
        .unwrap_or(false)
    }

    /// `fp` says `mac` is no longer paired with it.
    pub fn forget(&self, fp: &[u8; 32], mac: &str) {
        let want = super::id::hex(fp);
        let _ = self.change(|s| {
            for a in s.askers.iter_mut().filter(|a| a.fp == want) {
                a.macs.retain(|m| m != mac);
            }
        });
    }
}

/// Why a request was too many.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Busy;

/// How often each asker may ask: sliding minutes, in milliseconds given by the caller (so a test's clock is its own).
#[derive(Debug, Default)]
pub struct Limiter {
    wakes: HashMap<String, Vec<u64>>,
    all: Vec<u64>,
    edits: HashMap<String, Vec<u64>>,
    last: HashMap<(String, String), u64>,
}

fn recent(v: &mut Vec<u64>, now: u64) {
    v.retain(|t| now.saturating_sub(*t) < MINUTE_MS);
}

impl Limiter {
    /// May `fp` wake `mac` now? A wake that may go is counted at once; a refusal is not. [`Self::release`] gives one back.
    #[allow(clippy::missing_errors_doc)] // [`Busy`].
    pub fn wake(&mut self, fp: &str, mac: &str, now: u64) -> Result<(), Busy> {
        recent(&mut self.all, now);
        let mine = self.wakes.entry(fp.to_owned()).or_default();
        recent(mine, now);
        let key = (fp.to_owned(), mac.to_owned());
        let again = self
            .last
            .get(&key)
            .is_some_and(|t| now.saturating_sub(*t) < SAME_MAC_MS);
        if mine.len() >= PER_ASKER || self.all.len() >= ALL || again {
            return Err(Busy);
        }
        mine.push(now);
        self.all.push(now);
        self.last.retain(|_, t| now.saturating_sub(*t) < MINUTE_MS);
        self.last.insert(key, now);
        Ok(())
    }

    /// The wake counted at `now` by [`Self::wake`] sent no packet: it does not count.
    pub fn release(&mut self, fp: &str, mac: &str, now: u64) {
        let once = |v: &mut Vec<u64>| {
            if let Some(i) = v.iter().position(|t| *t == now) {
                v.remove(i);
            }
        };
        once(&mut self.all);
        if let Some(v) = self.wakes.get_mut(fp) {
            once(v);
        }
        let key = (fp.to_owned(), mac.to_owned());
        if self.last.get(&key) == Some(&now) {
            self.last.remove(&key);
        }
    }

    /// May `fp` enroll or forget now?
    #[allow(clippy::missing_errors_doc)] // [`Busy`].
    pub fn edit(&mut self, fp: &str, now: u64) -> Result<(), Busy> {
        let mine = self.edits.entry(fp.to_owned()).or_default();
        recent(mine, now);
        if mine.len() >= EDITS {
            return Err(Busy);
        }
        mine.push(now);
        Ok(())
    }

    /// Forget what is kept of askers that are no longer pinned (`pinned`: the fingerprints that are), and of any whose minute is over.
    pub fn retain_askers(&mut self, pinned: &[String], now: u64) {
        self.wakes.retain(|fp, v| {
            recent(v, now);
            pinned.contains(fp) && !v.is_empty()
        });
        self.edits.retain(|fp, v| {
            recent(v, now);
            pinned.contains(fp) && !v.is_empty()
        });
        self.last
            .retain(|(fp, _), t| pinned.contains(fp) && now.saturating_sub(*t) < MINUTE_MS);
    }
}
