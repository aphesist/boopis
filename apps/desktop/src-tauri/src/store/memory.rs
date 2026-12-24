use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};

use super::cache::{Cache, SourceCache, SourceHead, entry_in, head_in, items_in, written};
use super::normalize::Entry;
use super::reasons::COPY_LOST;
use super::service::lock;
use super::types::StoreItem;
use crate::error::{Error, Result};

pub(super) const OWN: &str = "boopis";

type Sum = [u8; 32];

fn sum(file: &[u8]) -> Sum {
    Sha256::digest(file).into()
}

#[derive(Default)]
struct Kept {
    head: Arc<SourceHead>,
    sum: Option<Sum>,
    lost: bool,
    items: Option<(Arc<Vec<StoreItem>>, Instant)>,
}

#[derive(Default)]
struct State {
    by_id: BTreeMap<String, Kept>,
    own: Vec<Entry>,
    watched: bool,
}

#[derive(Clone)]
pub(super) struct Memory {
    cache: Cache,
    idle: Duration,
    state: Arc<Mutex<State>>,
}

fn unread() -> Error {
    Error::Store(
        "hx.store.source_unread",
        "That source could not be read.".into(),
    )
}

impl Memory {
    pub(super) fn new(cache: Cache, idle: Duration) -> Self {
        Self {
            cache,
            idle,
            state: Arc::default(),
        }
    }

    pub(super) fn head(&self, id: &str) -> Arc<SourceHead> {
        self.known(&mut lock(&self.state), id).head.clone()
    }

    pub(super) fn items(&self, id: &str) -> Arc<Vec<StoreItem>> {
        let mut state = lock(&self.state);
        let kept = self.known(&mut state, id);
        let held = kept.items.as_ref().map(|(i, _)| i.clone());
        let Some(items) = held.or_else(|| {
            let file = self.unchanged(kept, id)?;
            items_in(&file).map(Arc::new)
        }) else {
            return Arc::default();
        };
        kept.items = Some((items.clone(), Instant::now()));
        self.watch_over(&mut state);
        items
    }

    pub(super) fn entry(&self, source: &str, id: &str) -> Result<Option<Entry>> {
        let mut state = lock(&self.state);
        if source == OWN {
            return Ok(state.own.iter().find(|e| e.item.id == id).cloned());
        }
        let kept = self.known(&mut state, source);
        let file = self.unchanged(kept, source);
        if kept.lost {
            return Err(unread());
        }
        let Some(pin) = kept.head.entries.pins.get(id) else {
            return Ok(None);
        };
        file.and_then(|f| entry_in(&f, id))
            .filter(|e| e.item.pinned == *pin)
            .map(Some)
            .ok_or_else(unread)
    }

    pub(super) fn whole(&self, id: &str) -> Result<()> {
        let mut state = lock(&self.state);
        let kept = self.known(&mut state, id);
        let whole = id == OWN || self.unchanged(kept, id).is_some();
        whole.then_some(()).ok_or_else(unread)
    }

    pub(super) fn catalogue(&self, id: &str) -> SourceCache {
        let mut state = lock(&self.state);
        let kept = self.known(&mut state, id);
        self.unchanged(kept, id)
            .and_then(|f| serde_json::from_slice(&f).ok())
            .unwrap_or_default()
    }

    pub(super) fn put(&self, id: &str, c: SourceCache) -> Result<()> {
        let file = written(&c)?;
        let head = Arc::new(c.head());
        let sum = Some(sum(&file));
        let mut state = lock(&self.state);
        self.cache.write_source(id, &file)?;
        if id == OWN {
            state.own.clone_from(&c.entries);
        }
        let items = Arc::new(c.entries.into_iter().map(|e| e.item).collect());
        let kept = Kept {
            head,
            sum,
            lost: false,
            items: Some((items, Instant::now())),
        };
        state.by_id.insert(id.to_owned(), kept);
        self.watch_over(&mut state);
        Ok(())
    }

    pub(super) fn failed(&self, id: &str, error: String, offline: bool) -> Result<()> {
        let mut c = self.catalogue(id);
        if let Some(kept) = lock(&self.state).by_id.get_mut(id).filter(|k| k.lost) {
            let head = Arc::make_mut(&mut kept.head);
            (head.error, head.offline) = (Some(error), offline);
            return Ok(());
        }
        (c.error, c.offline) = (Some(error), offline);
        self.put(id, c)
    }

    pub(super) fn remove(&self, id: &str) {
        let mut state = lock(&self.state);
        self.cache.remove_source(id);
        state.by_id.remove(id);
    }

    fn known<'a>(&self, state: &'a mut State, id: &str) -> &'a mut Kept {
        state.by_id.entry(id.to_owned()).or_insert_with(|| {
            let file = self.cache.source_file(id);
            let read = file.and_then(|f| Some((head_in(&f)?, sum(&f))));
            read.map_or_else(Kept::default, |(head, sum)| Kept {
                head: Arc::new(head),
                sum: Some(sum),
                ..Kept::default()
            })
        })
    }

    fn unchanged(&self, kept: &mut Kept, id: &str) -> Option<Vec<u8>> {
        let was = kept.sum?;
        let file = self.cache.source_file(id);
        if let Some(f) = &file
            && sum(f) == was
        {
            return file;
        }
        tracing::warn!(
            source = id,
            gone = file.is_none(),
            "a source's saved copy is not the one that was read"
        );
        if file.is_some() {
            self.cache.remove_source(id);
        }
        let head = Arc::make_mut(&mut kept.head);
        head.entries.items = 0;
        head.entries.pins.clear();
        head.error = Some(COPY_LOST.to_owned());
        (kept.sum, kept.lost, kept.items) = (None, true, None);
        None
    }

    fn watch_over(&self, state: &mut State) {
        if state.watched {
            return;
        }
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            state.watched = true;
            runtime.spawn(self.clone().watch());
        }
    }

    async fn watch(self) {
        while let Some(wait) = self.sweep(Instant::now()) {
            tokio::time::sleep(wait).await;
        }
        let _ = tokio::task::spawn_blocking(crate::os::return_free_memory).await;
    }

    pub(super) fn sweep(&self, now: Instant) -> Option<Duration> {
        let mut state = lock(&self.state);
        let mut next: Option<Duration> = None;
        for (id, kept) in &mut state.by_id {
            let Some((_, used)) = kept.items.as_ref().filter(|_| id != OWN) else {
                continue;
            };
            let left = (*used + self.idle).saturating_duration_since(now);
            if left.is_zero() {
                kept.items = None;
            } else {
                next = Some(next.map_or(left, |n| n.min(left)));
            }
        }
        state.watched = next.is_some();
        next
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::store::types::Bundle;

    const IDLE: Duration = Duration::from_mins(1);

    fn catalogue() -> SourceCache {
        let items = serde_json::from_str::<Bundle>(include_str!(
            "../../../../shared/data/store.fixtures.json"
        ))
        .unwrap()
        .items
        .unwrap();
        SourceCache {
            fetched_at: Some("2026-11-21T09:30:00Z".into()),
            entries: items
                .into_iter()
                .map(|item| Entry {
                    raw: serde_json::json!({"id": item.id}),
                    item,
                })
                .collect(),
            error: Some("why".into()),
            offline: true,
            ..SourceCache::default()
        }
    }

    fn items() -> Vec<StoreItem> {
        catalogue().entries.into_iter().map(|e| e.item).collect()
    }

    fn loaded(m: &Memory, id: &str) -> bool {
        lock(&m.state)
            .by_id
            .get(id)
            .is_some_and(|k| k.items.is_some())
    }

    #[test]
    fn the_state_of_a_source_is_its_catalogues_and_does_not_load_the_items() {
        let d = tempfile::tempdir().unwrap();
        let cache = Cache::new(d.path());
        cache.save_source("anthropic", &catalogue()).unwrap();
        let m = Memory::new(cache, IDLE);
        assert_eq!(*m.head("anthropic"), catalogue().head());
        let tally = m.head("anthropic").entries.clone();
        assert_eq!(tally.items, catalogue().entries.len());
        let marked = catalogue()
            .entries
            .iter()
            .filter(|e| e.item.removed.is_some())
            .count();
        assert!(marked > 0 && tally.removed.len() == marked);
        assert!(!loaded(&m, "anthropic"));
        assert_eq!(*m.items("anthropic"), items());
        assert_eq!(*m.head("mcp-registry"), SourceHead::default());
    }

    #[test]
    fn a_catalogue_with_an_item_this_version_cannot_read_is_absent_to_both() {
        let d = tempfile::tempdir().unwrap();
        let cache = Cache::new(d.path());
        cache.save_source("anthropic", &catalogue()).unwrap();
        let file = d.path().join("catalog/anthropic.json");
        let mut doc: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        doc["entries"][1]["item"]["kind"] = "a kind of tomorrow".into();
        std::fs::write(&file, doc.to_string()).unwrap();
        let m = Memory::new(cache, IDLE);
        assert_eq!(*m.head("anthropic"), SourceHead::default());
        assert_eq!(*m.items("anthropic"), vec![]);
        assert_eq!(m.entry("anthropic", &items()[0].id).unwrap(), None);
        assert!(m.whole("anthropic").is_err());
    }

    #[test]
    fn items_nobody_used_for_a_while_are_let_go_and_come_back_the_same() {
        let d = tempfile::tempdir().unwrap();
        let m = Memory::new(Cache::new(d.path()), IDLE);
        m.put(OWN, catalogue()).unwrap();
        m.put("anthropic", catalogue()).unwrap();
        let now = Instant::now();
        assert!(m.sweep(now).is_some_and(|w| w <= IDLE));
        assert!(loaded(&m, "anthropic"));
        assert_eq!(m.sweep(now + IDLE), None);
        assert!(!loaded(&m, "anthropic"));
        assert!(loaded(&m, OWN));
        assert_eq!(*m.head("anthropic"), catalogue().head());
        assert_eq!(*m.items("anthropic"), items());
    }

    #[test]
    fn an_item_is_found_with_the_sources_own_record_as_it_was_saved() {
        let d = tempfile::tempdir().unwrap();
        let m = Memory::new(Cache::new(d.path()), IDLE);
        m.put("anthropic", catalogue()).unwrap();
        for e in catalogue().entries {
            assert_eq!(m.entry("anthropic", &e.item.id).unwrap(), Some(e));
        }
        assert_eq!(m.entry("anthropic", "anthropic:nothing").unwrap(), None);
        assert_eq!(m.entry("../anthropic", &items()[0].id).unwrap(), None);
    }

    #[tokio::test]
    async fn the_items_are_let_go_without_anyone_asking() {
        let d = tempfile::tempdir().unwrap();
        let m = Memory::new(Cache::new(d.path()), Duration::from_millis(20));
        m.put("anthropic", catalogue()).unwrap();
        tokio::time::timeout(Duration::from_secs(10), async {
            while loaded(&m, "anthropic") {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .unwrap();
        assert_eq!(*m.items("anthropic"), items());
    }
}
