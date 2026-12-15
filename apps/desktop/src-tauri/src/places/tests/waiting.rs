//! Bots made while the default place could not take them: they work on this computer, say what they wait for, and go there
//! once, when it takes bots.

use std::sync::atomic::{AtomicU32, Ordering};

use super::runtime::entry;
use super::*;
use crate::places::adopt::waiting::move_waiting;

fn choose_container(root: &Path) {
    Record::update(root, |r| {
        r.default = Some(CONTAINER.to_owned());
        Ok(())
    })
    .unwrap();
}

#[tokio::test]
async fn a_bot_made_while_the_image_downloads_waits_and_moves_when_it_is_here() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    choose_container(&f.root);
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!(
        (a.place.as_str(), a.follows_default, a.waiting.as_deref()),
        (HERE, true, Some(CONTAINER))
    );
    // it works directly meanwhile: nothing of the container is in its settings
    let home = f.layout.home("kai").unwrap();
    assert_eq!(f.engine.get(&home, "terminal.backend"), None);
    // the window reads it: on the bot, on the place, and in the onboarding's places
    let view = Record::load(&f.root).bot_view("kai", true);
    assert_eq!(
        (view["place"].as_str(), view["waiting_for"].as_str()),
        (Some(HERE), Some(CONTAINER))
    );
    assert_eq!(view["uses_default"], false);
    let list = f.places.list(&f.root).await;
    assert_eq!(entry(&list, CONTAINER)["waiting"], json!(["kai"]));
    assert_eq!(
        crate::onboarding::offered(&list)[0]["waiting"],
        json!(["kai"])
    );
    assert!(!f.places.takes_bots_now(&f.root, CONTAINER).await);

    // the image is here: the bot goes, and uses the default
    *f.containers.image.lock().unwrap() = true;
    assert!(f.places.takes_bots_now(&f.root, CONTAINER).await);
    let (engine, layout) = (&f.engine, &f.layout);
    let done = move_waiting(&f.root, CONTAINER, |name| async move {
        assign(engine, layout, &name, CONTAINER).await
    })
    .await;
    assert_eq!((done.moved, done.left), (vec!["kai".to_owned()], vec![]));
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!(
        (a.place.as_str(), a.follows_default, a.waiting),
        (CONTAINER, true, None)
    );
    assert_eq!(
        f.engine.get(&home, "terminal.backend"),
        Some(json!("docker"))
    );
    assert_eq!(
        Record::load(&f.root).bot_view("kai", true)["uses_default"],
        true
    );
    assert_eq!(
        entry(&f.places.list(&f.root).await, CONTAINER)["waiting"],
        json!([])
    );
}

#[tokio::test]
async fn a_runtime_that_never_comes_leaves_the_bot_working_directly_and_saying_so() {
    let f = fixture();
    choose_container(&f.root);
    assert_eq!(
        adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await,
        None
    );
    assert!(!f.places.takes_bots_now(&f.root, CONTAINER).await);
    let view = Record::load(&f.root).bot_view("kai", false);
    assert_eq!(
        (view["place"].as_str(), view["waiting_for"].as_str()),
        (Some(HERE), Some(CONTAINER))
    );
    let home = f.layout.home("kai").unwrap();
    assert_eq!(f.engine.get(&home, "terminal.backend"), None);
    // a stopped runtime is no better: the bot keeps working directly, still waiting
    *f.containers.found.lock().unwrap() = Detected::Stopped(docker());
    assert!(!f.places.takes_bots_now(&f.root, CONTAINER).await);
    assert_eq!(
        Record::load(&f.root).bots["kai"].waiting.as_deref(),
        Some(CONTAINER)
    );
}

#[tokio::test]
async fn nothing_moves_twice() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    choose_container(&f.root);
    adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
    adopt_default(&f.engine, &f.layout, &*f.containers, "lia").await;
    *f.containers.image.lock().unwrap() = true;
    let puts = AtomicU32::new(0);
    let (engine, layout, puts) = (&f.engine, &f.layout, &puts);
    let put = |name: String| async move {
        puts.fetch_add(1, Ordering::SeqCst);
        tokio::task::yield_now().await;
        assign(engine, layout, &name, CONTAINER).await
    };
    // the place's ready and a bot appearing settle at once
    let (a, b) = tokio::join!(
        move_waiting(&f.root, CONTAINER, put),
        move_waiting(&f.root, CONTAINER, put)
    );
    assert_eq!(puts.load(Ordering::SeqCst), 2, "a bot was moved twice");
    let mut moved: Vec<String> = a.moved.into_iter().chain(b.moved).collect();
    moved.sort();
    assert_eq!(moved, ["kai", "lia"]);
    // and once more later: nothing waits any more
    let again = move_waiting(&f.root, CONTAINER, put).await;
    assert_eq!((again.moved.len(), again.left.len()), (0, 0));
    assert_eq!(puts.load(Ordering::SeqCst), 2);
}

#[tokio::test]
async fn a_bot_that_cannot_move_keeps_working_where_it_did_and_it_is_reported() {
    let f = fixture_with(FakeContainers::new(Detected::Ready(docker())));
    choose_container(&f.root);
    adopt_default(&f.engine, &f.layout, &*f.containers, "kai").await;
    *f.containers.image.lock().unwrap() = true;
    *f.engine.fails.lock().unwrap() = true;
    let (engine, layout) = (&f.engine, &f.layout);
    let done = move_waiting(&f.root, CONTAINER, |name| async move {
        assign(engine, layout, &name, CONTAINER).await
    })
    .await;
    assert_eq!((done.moved, done.left), (vec![], vec!["kai".to_owned()]));
    let a = Record::load(&f.root).bots["kai"].clone();
    assert_eq!(
        (a.place.as_str(), a.waiting.as_deref()),
        (HERE, Some(CONTAINER))
    );
    assert!(
        crate::error::recent()
            .iter()
            .any(|e| e.detail.contains("kai could not move to container"))
    );
    // the next time the place is ready it is tried again, and goes
    *f.engine.fails.lock().unwrap() = false;
    let done = move_waiting(&f.root, CONTAINER, |name| async move {
        assign(engine, layout, &name, CONTAINER).await
    })
    .await;
    assert_eq!(done.moved, ["kai"]);
}
