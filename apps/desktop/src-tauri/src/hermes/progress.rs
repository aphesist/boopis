//! Where the engine's own long steps are told to the window: the setup-progress sink the app made, kept once for this process,
//! so a restart the host does by itself (the gateway an earlier run left up) says so on the launch page.

use std::sync::OnceLock;

use crate::runtime::Pass;
use crate::setup::{ProgressSink, SetupProgress};

static SINK: OnceLock<ProgressSink> = OnceLock::new();

/// Keep `sink` as where the engine's steps are told (the first one kept stays), and give it back.
pub fn keep(sink: ProgressSink) -> ProgressSink {
    let _ = SINK.set(sink.clone());
    sink
}

/// Tell the window the step `step` starts, as setup's own steps do (`read` and `total` 0); nothing when no window listens.
pub fn stage(step: &str) {
    if let Some(sink) = SINK.get() {
        sink(SetupProgress {
            step: step.into(),
            phase: Pass::Verify,
            read: 0,
            total: 0,
        });
    }
}
