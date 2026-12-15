//! Where a bot made just now works.

use super::{Assignment, CONTAINER, HERE, IMAGE, Record, Server, assign, container};

pub mod look_again;
mod moves;
pub mod waiting;
use crate::bots::{Engine, Layout};
use crate::error::Result;
pub use moves::{Moved, bots_on, check_move, move_all, still_on};
use std::path::Path;

/// A bot made just now works where new bots work, written once, marked as using the default; while that place cannot take it
/// (a container without its image) it works on this computer and waits for it. The main bot keeps its own.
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
    let runtime = containers.runtime().await.answering();
    let want = record.default_place(runtime.is_some()).to_owned();
    let ready = match (want.as_str(), &runtime) {
        (HERE, _) => true,
        // a container takes bots once its image is here: the engine's own start of one gives a pull two minutes
        (CONTAINER, Some(rt)) => containers.has_image(rt, IMAGE).await,
        (CONTAINER, None) => false,
        (id, _) => record.server(id).is_some_and(Server::takes_bots),
    };
    if !ready {
        tracing::info!(bot = %name, place = %want, "a new bot works on this computer until its place is ready");
    }
    let target = if ready { want.as_str() } else { HERE };
    let done = if target == HERE {
        Record::update(&layout.root, |r| {
            r.bots.entry(name.to_owned()).or_insert_with(|| Assignment {
                place: HERE.to_owned(),
                follows_default: true,
                waiting: (want != HERE).then(|| want.clone()),
                ..Assignment::default()
            });
            Ok(())
        })
    } else {
        match assign(engine, layout, name, target).await {
            Ok(()) => follow(&layout.root, name),
            Err(e) => {
                // it works here meanwhile and waits for that place, saying why the move failed; the next ready tries again
                let code = e.code().to_owned();
                let _ = Record::update(&layout.root, |r| {
                    r.bots.entry(name.to_owned()).or_insert_with(|| Assignment {
                        place: HERE.to_owned(),
                        follows_default: true,
                        waiting: Some(target.to_owned()),
                        move_failed: Some(code),
                        ..Assignment::default()
                    });
                    Ok(())
                });
                Err(e)
            }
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

/// Forget where the bot `name` worked once it is deleted: no profile of that name, archived or not, is left under `root`.
/// An archived bot keeps its entry, so it comes back where it worked.
pub fn forget_deleted(root: &Path, name: &str) -> Result<()> {
    let profiles = root.join("profiles");
    let archived = format!("{}{name}", crate::bots::ARCHIVE_PREFIX);
    let left = profiles.join(name).exists()
        || std::fs::read_dir(&profiles).is_ok_and(|d| {
            d.flatten()
                .any(|e| e.file_name().to_string_lossy().starts_with(&archived))
        });
    if left {
        return Ok(());
    }
    Record::update(root, |r| {
        r.bots.remove(name);
        Ok(())
    })
}
