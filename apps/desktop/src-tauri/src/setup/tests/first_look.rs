use super::{finished, main_provider, quick, rig};
use crate::endpoint::Gate;
use crate::setup::first_look::FirstLook;
use crate::setup::update::Notice;

#[tokio::test]
async fn no_link_dials_before_the_outdated_plugin_is_replaced() {
    let r = rig(main_provider());
    finished(&r).await;
    let bundled = r.bundle.plugin_dir.clone().unwrap();
    std::fs::write(bundled.join("__init__.py"), "V = 'new'\n").unwrap();
    let gate = Gate::default();
    let first = FirstLook::at(&gate);
    first.look(&r.setup()).await;
    let dialled = tokio::spawn({
        let (gate, home) = (gate.clone(), r.fake.home.clone());
        async move {
            gate.wait().await;
            std::fs::read_to_string(home.join("plugins/boopis/__init__.py")).unwrap()
        }
    });
    let (_, update) = r.setup().assess().await.unwrap();
    assert!(update && !gate.is_open());
    let closed = gate.close();
    drop(first.take());
    let notice = r.setup().update(closed, quick(), &|_| {}).await;
    assert!(matches!(notice, Some(Notice::Done(_))));
    assert_eq!(dialled.await.unwrap(), "V = 'new'\n");
}

#[tokio::test]
async fn a_launch_with_nothing_outdated_opens_at_once() {
    let r = rig(main_provider());
    finished(&r).await;
    let gate = Gate::default();
    let first = FirstLook::at(&gate);
    assert!(!gate.is_open());
    first.look(&r.setup()).await;
    assert!(gate.is_open());
}
