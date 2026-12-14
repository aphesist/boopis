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
                Ok(())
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
        async { Ok(()) }
    })
    .await;
    assert!(out.moved.is_empty());
    assert_eq!(out.left, ["iris", "kai"]);
    assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 0);
}
