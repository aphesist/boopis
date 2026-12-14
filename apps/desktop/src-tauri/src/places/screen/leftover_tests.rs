//! What a take over leaves when it ends without the person: quitting, a record of leases, a bot named to the next window, and
//! a watch that ended while its take over was being made.

use std::collections::VecDeque;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use super::Screens;
use super::control::Control;
use super::control_tests::{Fake, Screen, rig};

async fn settle() {
    super::control_tests::settle().await;
}

fn another_take_over(screens: &Screens, bot: &str, token: &str, control: &Arc<Fake>) {
    screens.held().insert(
        bot.to_owned(),
        super::Taken {
            token: token.to_owned(),
            viewer: Some("viewer-b".to_owned()),
            releasing: false,
            heartbeat: tokio_util::sync::CancellationToken::new(),
            control: Arc::clone(control) as Arc<dyn Control>,
            sink: Arc::new(|_| true),
        },
    );
}

#[tokio::test(start_paused = true)]
async fn a_watch_that_ended_while_taking_leaves_the_next_watch_s_take_over_alone() {
    let r = rig().await;
    let gate = Arc::new(tokio::sync::Notify::new());
    *r.control.gate.lock().unwrap() = Some(Arc::clone(&gate));
    let (screens, control, token) = (
        Arc::clone(&r.screens),
        Arc::clone(&r.control),
        r.token.clone(),
    );
    let taking =
        tokio::spawn(async move { screens.take(&token, control as Arc<dyn Control>).await });
    settle().await;
    // the watch ends and another watch of the bot takes over, while the engine is still deciding on the first lease
    r.screens.stop(&r.token);
    settle().await;
    another_take_over(&r.screens, "iris", "watch-b", &r.control);
    let mut before = r.control.said();
    before.push("lease iris".to_owned()); // the lease it was waiting for is taken; nothing after it is done
    gate.notify_one();
    assert!(taking.await.unwrap().is_err(), "the first take over fails");
    assert_eq!(
        r.control.said(),
        before,
        "and lifts no hold and gives back no lease that is not its own"
    );
    assert!(
        r.screens
            .held()
            .get("iris")
            .is_some_and(|t| t.token == "watch-b")
    );
    assert!(r.screens.arm("watch-a", "iris", "v").is_none());
    assert!(
        r.screens.held().contains_key("iris"),
        "arm takes away only its own entry"
    );
}

#[tokio::test(start_paused = true)]
async fn quitting_gives_every_take_over_back_and_waits_only_a_moment() {
    let r = rig().await;
    r.take().await.unwrap();
    r.screens
        .give_back_all(std::time::Duration::from_secs(3))
        .await;
    assert_eq!(
        r.control.said()[2..],
        ["unlease iris viewer-1 false", "hold iris false"]
    );
    assert_eq!(r.control_events().last(), Some(&(false, "left".to_owned())));
    let stuck = rig().await;
    stuck.take().await.unwrap();
    stuck.control.hang.store(true, Ordering::SeqCst);
    stuck
        .screens
        .give_back_all(std::time::Duration::from_secs(3))
        .await; // returns by its own deadline
    assert!(
        !stuck.screens.has_hands(&stuck.token),
        "input stopped before anything was awaited"
    );
}

#[tokio::test(start_paused = true)]
async fn a_bot_whose_take_over_ended_without_a_window_is_told_to_the_next_window_after_the_hold_was_lifted()
 {
    let r = rig().await;
    r.take().await.unwrap();
    assert!(
        r.screens.orphans().is_empty(),
        "a take over in progress is nobody's orphan"
    );
    r.screens.stop(&r.token);
    settle().await;
    assert_eq!(
        r.control.said().last().map(String::as_str),
        Some("hold iris false")
    );
    assert_eq!(r.screens.orphans(), ["iris"]);
    r.screens.swept(vec!["kai".to_owned()]);
    assert_eq!(r.screens.orphans(), ["iris"]);
    r.screens.swept(vec!["iris".to_owned()]);
    assert!(r.screens.orphans().is_empty());
    let done = rig().await;
    done.take().await.unwrap();
    done.screens.give_back(&done.token, "done").await;
    assert!(
        done.screens.orphans().is_empty(),
        "a hand back leaves a window that knows"
    );
}

#[tokio::test(start_paused = true)]
async fn leases_an_earlier_run_left_are_given_back_when_the_engine_answers() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("screen-control.json");
    std::fs::write(&file, r#"{"iris":"viewer-9","kai":"viewer-8"}"#).unwrap();
    let r = rig().await;
    r.screens.set_marks(file.clone());
    assert!(r.screens.has_left_over());
    r.take().await.unwrap(); // this run's take over of iris is its own: its lease is not released from under it
    let before = r.control.said().len();
    r.screens.release_left_over(r.control.as_ref()).await;
    assert_eq!(r.control.said()[before..], ["unlease kai viewer-8 true"]);
    assert_eq!(r.screens.left_over("kai"), None);
}

#[test]
fn the_record_of_leases_keeps_what_it_can_read_and_never_writes_over_what_it_cannot() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("screen-control.json");
    let screens = Screens::new(Arc::new(Screen {
        probes: Mutex::new(VecDeque::new()),
        stream: Mutex::new(None),
    }));
    screens.set_marks(file.clone());
    std::fs::write(&file, r#"{"iris":"v1","kai":5}"#).unwrap();
    screens.mark("lou", Some("v3"));
    let text = std::fs::read_to_string(&file).unwrap();
    assert!(
        text.contains("v1") && text.contains("v3") && !text.contains("kai"),
        "the readable leases stay"
    );
    std::fs::write(&file, "not json {").unwrap();
    screens.mark("iris", Some("v4"));
    assert_eq!(
        std::fs::read_to_string(file.with_extension("unreadable")).unwrap(),
        "not json {",
        "kept aside, not lost"
    );
    assert!(std::fs::read_to_string(&file).unwrap().contains("v4"));
}

#[test]
fn two_take_overs_recording_at_once_lose_neither() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("screen-control.json");
    let screens = Arc::new(Screens::new(Arc::new(Screen {
        probes: Mutex::new(VecDeque::new()),
        stream: Mutex::new(None),
    })));
    screens.set_marks(file);
    let threads: Vec<_> = (0..16)
        .map(|i| {
            let screens = Arc::clone(&screens);
            std::thread::spawn(move || screens.mark(&format!("bot{i}"), Some(&format!("v{i}"))))
        })
        .collect();
    for t in threads {
        t.join().unwrap();
    }
    assert_eq!(screens.marks.all().len(), 16);
}
