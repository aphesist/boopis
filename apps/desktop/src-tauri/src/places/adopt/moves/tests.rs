//! Which bots a change of the default asks about, and what a move leaves.

use super::*;
use crate::error::Error;
use crate::places::{Assignment, CONTAINER};

fn names(of: &[&str]) -> Vec<String> {
    of.iter().map(|s| (*s).to_owned()).collect()
}

fn record() -> Record {
    let mut r = Record::default();
    for (bot, place) in [("iris", CONTAINER), ("kai", HERE), ("mo", "box")] {
        r.bots.insert(
            bot.to_owned(),
            Assignment {
                place: place.to_owned(),
                ..Assignment::default()
            },
        );
    }
    r
}

#[test]
fn a_bot_the_record_does_not_list_works_on_this_computer() {
    let all = names(&["iris", "kai", "lu", "mo", "boopis"]);
    assert_eq!(bots_on(&record(), &all, HERE), ["kai", "lu"]);
    assert_eq!(bots_on(&record(), &all, CONTAINER), ["iris"]);
    assert_eq!(bots_on(&record(), &all, "box"), ["mo"]);
    assert!(bots_on(&record(), &all, "elsewhere").is_empty());
}

#[tokio::test]
async fn every_bot_moves_and_a_failing_one_is_left_while_the_rest_go_on() {
    let all = names(&["iris", "kai", "lu"]);
    let seen = std::sync::Mutex::new(Vec::new());
    let out = move_all(&all, Ok(()), CONTAINER, |n| {
        seen.lock().unwrap().push(n.clone());
        async move {
            if n == "kai" {
                Err(Error::Io("the engine would not".into()))
            } else {
                Ok(true)
            }
        }
    })
    .await;
    assert_eq!(out.moved, ["iris", "lu"]);
    assert_eq!(out.left, ["kai"]);
    assert_eq!(*seen.lock().unwrap(), ["iris", "kai", "lu"]);
}

#[tokio::test]
async fn a_place_that_cannot_take_bots_moves_none() {
    let all = names(&["iris", "kai"]);
    let asked = std::sync::atomic::AtomicUsize::new(0);
    let unreachable = Err(Error::Bots(
        "hx.places.refused",
        "The server could not be reached.".to_owned(),
    ));
    let out = move_all(&all, unreachable, "box", |_| {
        asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        async { Ok(true) }
    })
    .await;
    assert!(out.moved.is_empty());
    assert_eq!(out.left, ["iris", "kai"]);
    assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_skipped_bot_is_neither_moved_nor_left() {
    let all = names(&["iris", "kai"]);
    let out = move_all(&all, Ok(()), "box", |n| async move { Ok(n != "iris") }).await;
    assert_eq!(out.moved, ["kai"]);
    assert!(out.left.is_empty());
}

#[test]
fn a_move_to_the_same_place_is_refused() {
    assert!(check_move("box", "box").is_err());
    assert!(check_move("box", CONTAINER).is_ok());
}

#[test]
fn a_bot_that_moved_meanwhile_is_not_on_the_old_place() {
    let dir = std::env::temp_dir().join(format!("bc-still-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(still_on(&dir, "kai", HERE), "no entry: this computer");
    Record::update(&dir, |r| {
        r.bots.insert(
            "kai".to_owned(),
            Assignment {
                place: "box".to_owned(),
                ..Assignment::default()
            },
        );
        Ok(())
    })
    .unwrap();
    assert!(!still_on(&dir, "kai", HERE));
    assert!(still_on(&dir, "kai", "box"));
    let _ = std::fs::remove_dir_all(&dir);
}
