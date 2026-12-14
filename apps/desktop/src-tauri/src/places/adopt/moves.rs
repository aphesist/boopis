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

/// A move from a place to itself is refused.
#[allow(clippy::missing_errors_doc)] // `hx.places.refused` when `from` is `to`
pub fn check_move(from: &str, to: &str) -> Result<()> {
    if from == to {
        return Err(crate::places::refused("The bots already work there."));
    }
    Ok(())
}

/// Whether the record, read now, still puts `name` on `from` (a bot with no entry is on this computer). A bot that moved
/// meanwhile is not moved again.
#[must_use]
pub fn still_on(root: &std::path::Path, name: &str, from: &str) -> bool {
    let record = Record::load(root);
    let at = record.bots.get(name).map_or("", |a| a.place.as_str());
    (if at.is_empty() { HERE } else { at }) == from
}

/// Move each of `names` with `put` (`Ok(false)`: skipped, neither moved nor left) unless `ready` says `to` cannot take bots.
/// A bot that cannot move is left and listed; the rest go on.
pub async fn move_all<F, Fut>(names: &[String], ready: Result<()>, to: &str, mut put: F) -> Moved
where
    F: FnMut(String) -> Fut,
    Fut: Future<Output = Result<bool>>,
{
    let mut out = Moved::default();
    for name in names {
        let why = match &ready {
            Err(e) => Some(e.to_string()),
            Ok(()) => match put(name.clone()).await {
                Ok(false) => continue,
                Ok(true) => None,
                Err(e) => Some(e.to_string()),
            },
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
