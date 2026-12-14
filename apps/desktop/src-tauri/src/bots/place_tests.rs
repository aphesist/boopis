//! A bot's skills follow its place: the plugin's `bots.guide` is asked as soon as the place changes, so the skill that
//! teaches a bot to ask for its screen arrives with a container and leaves with it.

use super::engine;
use super::tests::{Fake, layout_of, owners_home};
use crate::places::{CONTAINER, HERE};

#[tokio::test]
async fn a_bot_is_guided_again_as_soon_as_its_place_changes() {
    let fake = std::sync::Arc::new(Fake::new());
    let home = owners_home(&fake);
    let layout = layout_of(&home, super::Strategy::here());
    fake.records.lock().unwrap().insert(
        "iris".to_owned(),
        serde_json::json!({"settings": {"gov": "ungoverned"}}),
    );
    let service = engine::Service::with_engine(fake.clone());
    service.set_place(&layout, "iris", CONTAINER).await.unwrap();
    assert_eq!(*fake.guided.lock().unwrap(), ["iris"], "into a container");
    service.set_place(&layout, "iris", HERE).await.unwrap();
    assert_eq!(*fake.guided.lock().unwrap(), ["iris", "iris"], "and back");
}

#[tokio::test]
async fn a_governed_bot_may_work_on_any_place() {
    // ADR-0070, addendum 3 ("can work everywhere"): the refusal of ADR-0067 (7) is gone, so a governed bot moves to a container
    // and back like any other, and its plugin is not asked whether it is governed to decide it.
    let fake = std::sync::Arc::new(Fake::new());
    let home = owners_home(&fake);
    let layout = layout_of(&home, super::Strategy::here());
    fake.records.lock().unwrap().insert(
        "iris".to_owned(),
        serde_json::json!({"settings": {"gov": "governed"}}),
    );
    let service = engine::Service::with_engine(fake.clone());
    service.set_place(&layout, "iris", CONTAINER).await.unwrap();
    service.set_place(&layout, "iris", HERE).await.unwrap();
    assert_eq!(*fake.guided.lock().unwrap(), ["iris", "iris"]);
}
