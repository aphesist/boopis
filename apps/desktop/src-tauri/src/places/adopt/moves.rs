//! Moving the bots that work on the old default when the person changes it (owner, 14 December 2026).

use std::future::Future;

use crate::error::Result;
use crate::places::{HERE, Record};

/// What a move did: the bots that now work on the new place, and the ones left where they were.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Moved {
    /// Their place changes from their next conversation.
    pub moved: Vec<String>,
    /// Left as they were; the reason of each is kept for Diagnostics.
    pub left: Vec<String>,
}

/// The bots of `names` that work on `place`: where the record puts them, and this computer for a bot it does not list.
/// The main bot keeps its own place.
#[must_use]
pub fn bots_on(record: &Record, names: &[String], place: &str) -> Vec<String> {
    names
        .iter()
        .filter(|n| n.as_str() != crate::bots::main::NAME)
        .filter(|n| {
            let at = record.bots.get(*n).map_or("", |a| a.place.as_str());
            (if at.is_empty() { HERE } else { at }) == place
        })
        .cloned()
        .collect()
}

/// Move each of `names` with `put`, which writes one bot's place. The new place is checked once first (`ready`): when it
/// cannot take bots now, none moves. A bot that cannot move is left and listed; the rest go on.
pub async fn move_all<F, Fut>(names: &[String], ready: Result<()>, to: &str, mut put: F) -> Moved
where
    F: FnMut(String) -> Fut,
    Fut: Future<Output = Result<()>>,
{
    let mut out = Moved::default();
    for name in names {
        let why = match &ready {
            Err(e) => Some(e.to_string()),
            Ok(()) => put(name.clone()).await.err().map(|e| e.to_string()),
        };
        if let Some(why) = why {
            tracing::warn!(bot = %name, place = %to, reason = %why, "a bot was left where it works: it cannot move");
            out.left.push(name.clone());
        } else {
            out.moved.push(name.clone());
        }
    }
    out
}

#[cfg(test)]
mod tests;
