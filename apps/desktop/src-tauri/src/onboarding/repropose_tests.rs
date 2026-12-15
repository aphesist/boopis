//! "Change it", then the main bot proposes the same plan again: the wait ends with that plan, open again to hold.

use std::time::Duration;

use super::tests::{Bot, house};
use super::*;

#[tokio::test]
async fn the_same_plan_proposed_after_a_no_ends_the_wait_with_ready() {
    let (_tmp, h, l) = house();
    let bot = Bot::new(&h, Some(JOB), false);
    let goals = ["Code and reviews".to_owned()];
    let first = propose(&l, &h, &bot, true, &goals, Duration::from_secs(5), &|_| {})
        .await
        .unwrap();
    h.plans()
        .reject(
            &first,
            Some("smaller, please"),
            "gui",
            boopis_hostops::now_ms(),
        )
        .unwrap();
    // the bot proposes the very same plan: the wait ends with it, `ready`, well before the clock
    let heard = std::sync::Mutex::new(Vec::new());
    let began = std::time::Instant::now();
    let again = propose(&l, &h, &bot, true, &goals, Duration::from_secs(10), &|e| {
        heard.lock().unwrap().push(e.clone());
    })
    .await
    .unwrap();
    assert!(began.elapsed() < Duration::from_secs(5));
    assert_eq!(again, first);
    let last = heard.lock().unwrap().last().cloned().unwrap();
    assert_eq!(
        (last.state.as_str(), last.plan_hash.as_deref()),
        ("ready", Some(first.as_str()))
    );
    assert_eq!(h.plans().get(&first).unwrap()["state"], "proposed");
}

#[tokio::test]
async fn a_wait_with_no_plan_fails_with_its_reason_and_code() {
    let (_tmp, h, l) = house();
    let bot = Bot::new(&h, None, true);
    let heard = std::sync::Mutex::new(Vec::new());
    let goals = ["Data and reports".to_owned()];
    let e = propose(
        &l,
        &h,
        &bot,
        true,
        &goals,
        Duration::from_millis(200),
        &|e| {
            heard.lock().unwrap().push(e.clone());
        },
    )
    .await
    .unwrap_err();
    let last = heard.lock().unwrap().last().cloned().unwrap();
    assert_eq!(last.state, "failed");
    assert_eq!(last.code.as_deref(), Some(e.code));
    assert!(last.reason.is_some());
}
