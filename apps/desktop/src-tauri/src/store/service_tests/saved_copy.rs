use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::super::reasons::COPY_LOST;
use super::super::types::{Removed, RemovedBy, StoreSource};
use super::*;

const REGISTRY: &str = "mcp-registry";
const ENTRY: &str = "mcp-registry:ac.inference.sh/mcp";
const PLUGIN: &str = "anthropic:agent-sdk-dev";

fn rig(net: Arc<Net>) -> Rig {
    rig_with(net, plugin_script(Arc::default()))
}

fn file(r: &Rig, source: &str) -> PathBuf {
    r.dir.path().join(format!("store/catalog/{source}.json"))
}

fn rewrite(r: &Rig, source: &str, change: impl Fn(&mut Value)) {
    let mut doc: Value = serde_json::from_slice(&std::fs::read(file(r, source)).unwrap()).unwrap();
    doc["entries"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .for_each(change);
    std::fs::write(file(r, source), doc.to_string()).unwrap();
}

fn repin(e: &mut Value) {
    if e["item"]["pinned"].is_object() {
        e["item"]["pinned"]["value"] = json!("6.6.6");
    }
}

fn listed(r: &Rig, source: &str) -> (u32, bool) {
    let filter = StoreFilter {
        source: Some(source.into()),
        ..StoreFilter::default()
    };
    let b = r.store.browse(None, &filter, None, None).unwrap();
    (b.total, b.stale)
}

fn state(r: &Rig, source: &str) -> StoreSource {
    let all = r.store.sources();
    all.into_iter().find(|s| s.id == source).unwrap()
}

fn let_go(r: &Rig) {
    r.store.mem.sweep(Instant::now() + Duration::from_hours(1));
}

fn code<T>(got: Result<T>) -> &'static str {
    got.err().map_or("none", |e| e.code())
}

#[tokio::test]
async fn an_edit_of_boopiss_own_list_on_disk_changes_nothing_that_is_shown_or_staged() {
    let r = rig(world(|_| None));
    let id = "boopis:firecrawl";
    let was = r.store.find(id).unwrap();
    rewrite(&r, "boopis", repin);
    let_go(&r);
    assert_eq!(r.store.find(id).unwrap(), was);
    let staged = r.store.stage(id, None).await.unwrap();
    assert_eq!(Some(staged.pinned), was.item.pinned);
    std::fs::remove_file(file(&r, "boopis")).unwrap();
    assert_eq!(r.store.find(id).unwrap(), was);
}

#[tokio::test]
async fn an_item_taken_down_after_its_review_is_refused_when_its_source_cannot_be_read() {
    for lose in [false, true] {
        let sha = head();
        let r = rig(github_world(sha.clone(), plugin_tarball(&sha, &[])));
        let (st, plan) = staged_plugin(&r).await;
        let mut c = r.store.cache.source("anthropic").unwrap();
        let e = c.entries.iter_mut().find(|e| e.item.id == PLUGIN).unwrap();
        e.item.removed = Some(Removed {
            reason: "malware".into(),
            by: RemovedBy::Source,
            date: None,
        });
        r.store.mem.put("anthropic", c).unwrap();
        if lose {
            std::fs::remove_file(file(&r, "anthropic")).unwrap();
            let_go(&r);
            assert_eq!(listed(&r, "anthropic").0, 0);
        }
        let got = r
            .store
            .install(request(&st.stage_id, &plan.plan_hash), None, false);
        assert_eq!(code(got.await), "hx.store.removed");
    }
}

#[tokio::test]
async fn nothing_reviewed_installs_while_its_sources_copy_is_lost_and_it_does_once_read_again() {
    let sha = head();
    let r = rig(github_world(sha.clone(), plugin_tarball(&sha, &[])));
    let (st, plan) = staged_plugin(&r).await;
    std::fs::remove_file(file(&r, "anthropic")).unwrap();
    let ask = || {
        r.store
            .install(request(&st.stage_id, &plan.plan_hash), None, false)
    };
    assert_eq!(code(ask().await), "hx.store.source_unread");
    assert_eq!(
        code(r.store.stage(PLUGIN, None).await),
        "hx.store.source_unread"
    );
    r.store.refresh(Some("anthropic")).await.unwrap();
    assert_eq!(ask().await.unwrap().item_id, PLUGIN);
}

#[tokio::test]
async fn a_copy_that_is_gone_cut_or_edited_is_said_and_read_whole_again() {
    let harm: [fn(&Rig); 3] = [
        |r| std::fs::remove_file(file(r, REGISTRY)).unwrap(),
        |r| {
            let whole = std::fs::read(file(r, REGISTRY)).unwrap();
            std::fs::write(file(r, REGISTRY), &whole[..whole.len() / 2]).unwrap();
        },
        |r| rewrite(r, REGISTRY, repin),
    ];
    for hurt in harm {
        let r = rig(world(|_| None));
        r.store.refresh(Some(REGISTRY)).await.unwrap();
        let_go(&r);
        assert_eq!(listed(&r, REGISTRY).0, 7);
        assert_eq!(state(&r, REGISTRY).stale, Some(false));
        let was = r.store.find(ENTRY).unwrap();
        let_go(&r);
        hurt(&r);
        assert_eq!(listed(&r, REGISTRY), (0, true));
        let s = state(&r, REGISTRY);
        assert_eq!((s.error.as_deref(), s.stale), (Some(COPY_LOST), Some(true)));
        assert_eq!(code(r.store.find(ENTRY)), "hx.store.source_unread");
        assert!(!file(&r, REGISTRY).exists());
        r.store.refresh(Some(REGISTRY)).await.unwrap();
        assert_eq!(listed(&r, REGISTRY).0, 7);
        let s = state(&r, REGISTRY);
        assert_eq!((s.error, s.stale), (None, Some(false)));
        assert_eq!(r.store.find(ENTRY).unwrap().item.pinned, was.item.pinned);
        let asked = r.net.seen.lock().unwrap();
        let again = asked.iter().rfind(|u| u.contains("/v0.1/servers")).unwrap();
        assert!(!again.contains("updated_since"), "{again}");
    }
}

#[tokio::test]
async fn an_edited_copy_is_never_carried_into_the_next_read_and_a_failed_read_keeps_saying_why() {
    let up = Arc::new(std::sync::atomic::AtomicBool::new(true));
    let net = up.clone();
    let r = rig(world(move |_| {
        (!net.load(std::sync::atomic::Ordering::SeqCst)).then(|| Err(down()))
    }));
    r.store.refresh(Some(REGISTRY)).await.unwrap();
    rewrite(&r, REGISTRY, repin);
    up.store(false, std::sync::atomic::Ordering::SeqCst);
    assert!(r.store.refresh(Some(REGISTRY)).await.is_err());
    let s = state(&r, REGISTRY);
    assert!(s.error.unwrap().starts_with("Could not reach"));
    assert_eq!((s.items, s.stale), (Some(0), Some(true)));
    assert_eq!(code(r.store.find(ENTRY)), "hx.store.source_unread");
    assert!(!file(&r, REGISTRY).exists());
}
