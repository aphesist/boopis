//! Matching what a team file names with what is there.

use super::{Current, RoomNow};

/// Whether the file's `want` names the model `provider`/`model` (with its provider or without).
pub(super) fn same_model(want: &str, provider: &str, model: &str) -> bool {
    let want = want.trim();
    want == model || want == format!("{provider}/{model}")
}

/// The room the file means: by its id when it names one, else by its name.
pub(super) fn find_room<'a>(now: &'a Current, name: &str, id: Option<&str>) -> Option<&'a RoomNow> {
    id.and_then(|i| now.rooms.iter().find(|r| r.id == i))
        .or_else(|| {
            now.rooms
                .iter()
                .find(|r| r.name.trim().eq_ignore_ascii_case(name.trim()))
        })
}
