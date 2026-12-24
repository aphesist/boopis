use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use crate::root::Root;
use crate::types::WithheldFile;

pub const DEFAULT_TTL: Duration = Duration::from_mins(1);
pub const DEFAULT_SETTLE: Duration = Duration::from_secs(2);
const MAX_ROOTS: usize = 4;

#[derive(Debug, Default, Clone)]
pub(crate) struct Snapshot {
    pub files: Vec<String>,
    pub withheld: Vec<WithheldFile>,
    pub stamps: Vec<(String, Option<SystemTime>)>,
}

struct Entry {
    root: PathBuf,
    skip: Vec<String>,
    built: Instant,
    used: u64,
    snapshot: Arc<Snapshot>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CacheStats {
    pub hits: u64,
    pub misses: u64,
}

#[derive(Debug)]
pub struct WalkCache {
    ttl: Duration,
    settle: Duration,
    entries: Mutex<Vec<Entry>>,
    clock: AtomicU64,
    hits: AtomicU64,
    misses: AtomicU64,
}

impl std::fmt::Debug for Entry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Entry")
            .field("root", &self.root)
            .field("files", &self.snapshot.files.len())
            .finish_non_exhaustive()
    }
}

impl Default for WalkCache {
    fn default() -> Self {
        Self::new(DEFAULT_TTL)
    }
}

impl WalkCache {
    #[must_use]
    pub fn new(ttl: Duration) -> Self {
        Self {
            ttl,
            settle: DEFAULT_SETTLE,
            entries: Mutex::new(Vec::new()),
            clock: AtomicU64::new(0),
            hits: AtomicU64::new(0),
            misses: AtomicU64::new(0),
        }
    }

    #[must_use]
    pub fn with_settle(mut self, settle: Duration) -> Self {
        self.settle = settle;
        self
    }

    pub fn invalidate_all(&self) {
        self.lock().clear();
    }

    pub fn invalidate_root(&self, root: &std::path::Path) {
        self.lock().retain(|e| e.root != root);
    }

    #[must_use]
    pub fn stats(&self) -> CacheStats {
        CacheStats {
            hits: self.hits.load(Ordering::Relaxed),
            misses: self.misses.load(Ordering::Relaxed),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<Entry>> {
        self.entries.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn get(&self, root: &Root, skip: &[String]) -> Option<Arc<Snapshot>> {
        let candidate = {
            let mut entries = self.lock();
            let tick = self.clock.fetch_add(1, Ordering::Relaxed);
            entries
                .iter_mut()
                .find(|e| e.root == root.path() && e.skip == skip)
                .map(|e| {
                    e.used = tick;
                    (e.built, Arc::clone(&e.snapshot))
                })
        };
        let valid = candidate.filter(|(built, snap)| {
            built.elapsed() < self.ttl
                && snap
                    .stamps
                    .iter()
                    .all(|(rel, stamp)| root.modified(rel) == *stamp)
        });
        if let Some((_, snap)) = valid {
            self.hits.fetch_add(1, Ordering::Relaxed);
            Some(snap)
        } else {
            self.misses.fetch_add(1, Ordering::Relaxed);
            self.lock()
                .retain(|e| !(e.root == root.path() && e.skip == skip));
            None
        }
    }

    pub(crate) fn put(
        &self,
        root: &Root,
        skip: &[String],
        snap: &Arc<Snapshot>,
        started: SystemTime,
    ) {
        let too_fresh = started.checked_sub(self.settle).is_some_and(|limit| {
            snap.stamps
                .iter()
                .any(|(_, m)| m.is_some_and(|m| m > limit))
        });
        if too_fresh {
            return;
        }
        let mut entries = self.lock();
        entries.retain(|e| !(e.root == root.path() && e.skip == skip));
        if entries.len() >= MAX_ROOTS
            && let Some(oldest) = entries
                .iter()
                .enumerate()
                .min_by_key(|(_, e)| e.used)
                .map(|(i, _)| i)
        {
            entries.remove(oldest);
        }
        entries.push(Entry {
            root: root.path().to_path_buf(),
            skip: skip.to_vec(),
            built: Instant::now(),
            used: self.clock.fetch_add(1, Ordering::Relaxed),
            snapshot: Arc::clone(snap),
        });
    }
}

impl WalkCache {
    #[must_use]
    pub fn len(&self) -> usize {
        self.lock().len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}
