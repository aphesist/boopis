//! Where a bot made just now works.

use super::{Assignment, CONTAINER, HERE, Record, Server, assign, container};

mod moves;
use crate::bots::{Engine, Layout};
use crate::error::Result;
pub use moves::{Moved, bots_on, check_move, move_all, still_on};
use std::path::Path;

/// A bot made just now works where new bots work (this computer when that cannot take it), written once, marked as using
/// the default. The main bot keeps its own. Returns a problem line only when its place could not be written.
pub async fn adopt_default(
    engine: &dyn Engine,
    layout: &Layout,
    containers: &dyn container::Containers,
    name: &str,
) -> Option<String> {
    if name == crate::bots::main::NAME {
        return None;
    }
    let record = Record::load(&layout.root);
    if record.bots.contains_key(name) {
        return None;
    }
    let runtime = containers.runtime().await.answering().is_some();
    let want = record.default_place(runtime).to_owned();
    let ready = match want.as_str() {
        HERE => true,
        CONTAINER => runtime,
        id => record.server(id).is_some_and(Server::takes_bots),
    };
    if !ready {
        tracing::info!(bot = %name, place = %want, "a new bot works on this computer: its place was not ready");
    }
    let target = if ready { want.as_str() } else { HERE };
    let done = if target == HERE {
        Record::update(&layout.root, |r| {
            r.bots.entry(name.to_owned()).or_insert_with(|| Assignment {
                place: HERE.to_owned(),
                follows_default: want == HERE,
                ..Assignment::default()
            });
            Ok(())
        })
    } else {
        match assign(engine, layout, name, target).await {
            Ok(()) => follow(&layout.root, name),
            Err(e) => Err(e),
        }
    };
    done.err()
        .map(|e| format!("where it works could not be kept: {e}"))
}

/// Mark `name` as using the default: it works where the default is, and shows it.
pub fn follow(root: &Path, name: &str) -> Result<()> {
    Record::update(root, |r| {
        if let Some(a) = r.bots.get_mut(name) {
            a.follows_default = true;
        }
        Ok(())
    })
}
