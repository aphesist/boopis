//! Two processes preparing one new bot at once (the app's roster and its `team apply`), over a double of the engine whose
//! `plugins enable` refuses, like the real one, when any home's settings changed between its read and its write.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use serde_json::{Value, json};

use super::engine::Service;
use super::*;

const RACED: &str = "could not enable boopis: exit 1: ✗ Enable 'boopis' refused: Plugin configuration changed since \
                     this selection was read; retry.";

/// The engine: one settings tree per home, one version for all of them (the engine's compare covers every live home).
#[derive(Default)]
struct Racing {
    config: Mutex<BTreeMap<PathBuf, Value>>,
    version: AtomicU64,
    enables: AtomicU32,
    /// Enables refused because another writer changed a home meanwhile.
    raced: AtomicU32,
    sets: AtomicU32,
    /// How many enables refuse as raced before one goes through; `u32::MAX` refuses with another reason every time.
    refuse: AtomicU32,
}

impl Racing {
    fn put(&self, home: &Path, key: &str, value: Value) {
        let mut all = self.config.lock().unwrap();
        let tree = all.entry(home.to_path_buf()).or_insert_with(|| json!({}));
        let mut at = tree;
        let parts: Vec<&str> = key.split('.').collect();
        for k in &parts[..parts.len() - 1] {
            if !at.get(*k).is_some_and(Value::is_object) {
                at[*k] = json!({});
            }
            at = at.get_mut(*k).unwrap();
        }
        at[parts[parts.len() - 1]] = value;
        self.version.fetch_add(1, Ordering::SeqCst);
    }
}

#[async_trait]
impl Engine for Racing {
    async fn config_get(&self, home: &Path, key: &str) -> Result<Option<Value>> {
        tokio::time::sleep(Duration::from_millis(1)).await;
        let all = self.config.lock().unwrap();
        Ok(all
            .get(home)
            .and_then(|c| key.split('.').try_fold(c, |at, k| at.get(k)))
            .cloned())
    }
    async fn config_set(&self, home: &Path, key: &str, value: &str) -> Result<()> {
        tokio::time::sleep(Duration::from_millis(2)).await;
        let parsed =
            serde_json::from_str(value).unwrap_or_else(|_| Value::String(value.to_owned()));
        self.put(home, key, parsed);
        self.sets.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
    async fn config_unset(&self, _home: &Path, _key: &str) -> Result<()> {
        Ok(())
    }
    async fn enable_plugin(&self, home: &Path, name: &str) -> Result<()> {
        self.enables.fetch_add(1, Ordering::SeqCst);
        let left = self.refuse.load(Ordering::SeqCst);
        if left == u32::MAX {
            return Err(Error::Bots(
                "hx.bots.engine_failed",
                "could not enable boopis: exit 1: No plugin named 'boopis'.".into(),
            ));
        }
        if left > 0 {
            self.refuse.fetch_sub(1, Ordering::SeqCst);
            return Err(Error::Bots("hx.bots.engine_failed", RACED.into()));
        }
        // read, resolve for a while, then write only if nothing changed meanwhile
        let read = self.version.load(Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(30)).await;
        if self.version.load(Ordering::SeqCst) != read {
            self.raced.fetch_add(1, Ordering::SeqCst);
            return Err(Error::Bots("hx.bots.engine_failed", RACED.into()));
        }
        self.put(home, "plugins.enabled", json!([name]));
        Ok(())
    }
    async fn call(&self, _root: &Path, method: &str, _params: Value) -> Result<Value> {
        Ok(match method {
            "plugin.boopis.bots.read" => json!({"bots": []}),
            "plugin.boopis.bots.guide" => json!({"written": false}),
            _ => json!({}),
        })
    }
    async fn reload_plugins(&self, _root: &Path, _home: &Path) -> Result<()> {
        Ok(())
    }
    async fn restart_when_idle(&self, _root: &Path) -> Result<bool> {
        Ok(false)
    }
}

/// A root with the boopis plugin and the bot `kai` just made: its home has the engine's files and nothing of boopis's.
fn house() -> (tempfile::TempDir, Layout) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("engine");
    let plugin = root.join("plugins").join(BOOPIS);
    std::fs::create_dir_all(&plugin).unwrap();
    std::fs::write(plugin.join("plugin.yaml"), "name: boopis\nversion: 1.0.0\n").unwrap();
    let kai = root.join("profiles").join("kai");
    std::fs::create_dir_all(&kai).unwrap();
    std::fs::write(kai.join("config.yaml"), "").unwrap();
    let mut layout = Layout::new(root, &[]);
    layout.system = "linux".into();
    (tmp, layout)
}

#[tokio::test]
async fn two_preparers_without_the_house_lock_race_the_engines_enable() {
    // the interleaving the owner's build met: both write kai's settings while the other's enable is between read and write
    let engine = Racing::default();
    let (_tmp, layout) = house();
    let (mut v1, mut v2) = (RootView::default(), RootView::default());
    let (a, b) = tokio::join!(
        prepare(&engine, &layout, &mut v1, "kai", Ask::default()),
        prepare(&engine, &layout, &mut v2, "kai", Ask::default()),
    );
    let problems: Vec<String> = [a.unwrap(), b.unwrap()]
        .into_iter()
        .flat_map(|d| d.problems)
        .collect();
    assert!(
        engine.raced.load(Ordering::SeqCst) >= 1,
        "the two preparers did not overlap"
    );
    // whatever is left over reads as a true sentence, never a settings file's
    assert!(
        problems.iter().all(|p| !p.contains("settings file")),
        "{problems:?}"
    );
}

#[tokio::test]
async fn two_services_in_two_processes_prepare_one_new_bot_one_after_the_other() {
    let engine = Arc::new(Racing::default());
    let (_tmp, layout) = house();
    // two services are two processes: each has its own turn, and only the house's lock is shared
    let app = Arc::new(Service::with_engine(engine.clone()));
    let build = Arc::new(Service::with_engine(engine.clone()));
    let (a, b) = tokio::join!(
        build.prepare(&layout, "kai", false),
        app.prepare(&layout, "kai", false)
    );
    let (a, b) = (a.unwrap(), b.unwrap());
    assert!(
        a.problems.is_empty() && b.problems.is_empty(),
        "{:?} {:?}",
        a.problems,
        b.problems
    );
    assert_eq!(
        engine.enables.load(Ordering::SeqCst),
        1,
        "the plugin was enabled twice"
    );
    assert_eq!(engine.raced.load(Ordering::SeqCst), 0);
    // the second found everything done and wrote nothing
    let (first, second) = if a.enabled { (a, b) } else { (b, a) };
    assert!(first.changed());
    assert!(
        !second.enabled && second.written.is_empty() && second.placed.is_empty() && !second.seated
    );
    let sets = engine.sets.load(Ordering::SeqCst);
    app.prepare(&layout, "kai", false).await.unwrap();
    assert_eq!(
        engine.sets.load(Ordering::SeqCst),
        sets,
        "a third look rewrote settings"
    );
}

#[tokio::test]
async fn a_raced_enable_is_tried_once_more_and_a_second_refusal_fails_plainly() {
    let (_tmp, layout) = house();
    let engine = Racing::default();
    engine.refuse.store(1, Ordering::SeqCst);
    let done = prepare(
        &engine,
        &layout,
        &mut RootView::default(),
        "kai",
        Ask::default(),
    )
    .await
    .unwrap();
    assert!(
        done.enabled && done.problems.is_empty(),
        "{:?}",
        done.problems
    );
    assert_eq!(engine.enables.load(Ordering::SeqCst), 2);

    let (_tmp, layout) = house();
    let engine = Racing::default();
    engine.refuse.store(2, Ordering::SeqCst);
    let done = prepare(
        &engine,
        &layout,
        &mut RootView::default(),
        "kai",
        Ask::default(),
    )
    .await
    .unwrap();
    assert!(!done.enabled);
    assert_eq!(
        engine.enables.load(Ordering::SeqCst),
        2,
        "tried more than once more"
    );
    assert_eq!(
        done.problems,
        ["enabling boopis: boopis's engine could not change that bot."]
    );
}

#[tokio::test]
async fn any_other_refusal_is_not_tried_again() {
    let (_tmp, layout) = house();
    let engine = Racing::default();
    engine.refuse.store(u32::MAX, Ordering::SeqCst);
    let done = prepare(
        &engine,
        &layout,
        &mut RootView::default(),
        "kai",
        Ask::default(),
    )
    .await
    .unwrap();
    assert_eq!(engine.enables.load(Ordering::SeqCst), 1);
    assert_eq!(
        done.problems,
        ["enabling boopis: boopis's engine could not change that bot."]
    );
    // what the engine said is kept for Diagnostics, scrubbed
    assert!(crate::error::recent().iter().any(
        |e| e.code == "hx.bots.engine_failed" && e.detail.contains("No plugin named 'boopis'")
    ));
}

#[tokio::test]
async fn the_plugin_is_not_enabled_before_its_link_reaches_the_roots_copy() {
    let (_tmp, layout) = house();
    std::fs::remove_dir_all(layout.root.join("plugins")).unwrap();
    let engine = Racing::default();
    let done = prepare(
        &engine,
        &layout,
        &mut RootView::default(),
        "kai",
        Ask::default(),
    )
    .await
    .unwrap();
    assert_eq!(engine.enables.load(Ordering::SeqCst), 0);
    assert_eq!(
        done.problems,
        ["enabling boopis: the boopis plugin is not in its folder"]
    );
}

#[tokio::test]
async fn a_half_made_bot_removed_leaves_no_mark_and_no_place_behind() {
    let (_tmp, layout) = house();
    let root = layout.root.clone();
    crate::team::making::mark(&root, "kai").unwrap();
    crate::places::Record::update(&root, |r| {
        r.bots.insert(
            "kai".into(),
            crate::places::Assignment {
                place: crate::places::HERE.into(),
                waiting: Some(crate::places::CONTAINER.into()),
                ..Default::default()
            },
        );
        Ok(())
    })
    .unwrap();
    let service = Service::with_engine(Arc::new(Racing::default()));
    // the engine deleted its profile (`bots.delete`), then the app releases it
    std::fs::remove_dir_all(root.join("profiles").join("kai")).unwrap();
    service.release(&root, "kai").await.unwrap();
    assert!(!crate::team::making::is(&root, "kai"));
    assert!(!crate::places::Record::load(&root).bots.contains_key("kai"));
    // nothing of the house's lock is held for it
    drop(super::house::take(&root, Duration::ZERO).await.unwrap());
}

#[tokio::test]
async fn an_archived_bot_released_keeps_its_place() {
    let (_tmp, layout) = house();
    let root = layout.root.clone();
    crate::places::Record::update(&root, |r| {
        r.bots.insert(
            "kai".into(),
            crate::places::Assignment {
                place: crate::places::CONTAINER.into(),
                ..Default::default()
            },
        );
        Ok(())
    })
    .unwrap();
    std::fs::rename(
        root.join("profiles/kai"),
        root.join("profiles/archived--kai"),
    )
    .unwrap();
    Service::with_engine(Arc::new(Racing::default()))
        .release(&root, "kai")
        .await
        .unwrap();
    assert_eq!(
        crate::places::Record::load(&root).bots["kai"].place,
        crate::places::CONTAINER
    );
}
