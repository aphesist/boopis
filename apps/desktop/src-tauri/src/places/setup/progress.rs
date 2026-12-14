//! What the setup script prints (`packaging/server/setup.sh`): one JSON line per stage on its standard output, and nothing
//! else is read. A line that is not one of these is dropped, so nothing the server sends is ever taken as more than a number.

use serde::Serialize;

/// The stages in the order the window draws them: its rows "The engine", "boopis" and "Docker".
pub const STAGES: [&str; 3] = ["engine", "boopis", "docker"];

/// The words a failure may carry (the script's `REASONS`); the person is never shown one, Diagnostics keeps it.
const REASONS: &[&str] = &[
    "usage",
    "not_root",
    "no_systemd",
    "unsupported_distro",
    "no_user",
    "checksum",
    "package_install",
    "engine_install",
    "plugin_install",
    "docker_install",
    "service",
    "not_ready",
];

/// One line of the script's output.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Line {
    /// Stage `stage` began; `done` stages are finished, of `total`.
    Stage {
        /// One of [`STAGES`].
        stage: &'static str,
        /// Stages finished.
        done: u32,
        /// Stages in all.
        total: u32,
    },
    /// Everything is in place.
    Done,
    /// A stage failed, for one of the script's reasons.
    Failed {
        /// The stage.
        stage: &'static str,
        /// The reason.
        reason: &'static str,
    },
}

fn known(list: &[&'static str], word: &str) -> Option<&'static str> {
    list.iter().find(|w| **w == word).copied()
}

/// Read one line of the script's standard output; `None` for anything else.
#[must_use]
pub fn parse(line: &str) -> Option<Line> {
    let v: serde_json::Value = serde_json::from_str(line.trim()).ok()?;
    let word = v.get("stage")?.as_str()?;
    let number = |k: &str| {
        v.get(k)
            .and_then(serde_json::Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
    };
    match word {
        "done" => Some(Line::Done),
        "failed" => Some(Line::Failed {
            stage: known(&STAGES, v.get("failed")?.as_str()?)?,
            reason: known(REASONS, v.get("reason")?.as_str()?)?,
        }),
        other => {
            let stage = known(&STAGES, other)?;
            let (done, total) = (number("done")?, number("total")?);
            let at = u32::try_from(STAGES.iter().position(|s| *s == stage)?).ok()?;
            // a stage begins after exactly the stages before it
            (total == 3 && done == at).then_some(Line::Stage { stage, done, total })
        }
    }
}

/// Where a run is, as the window reads it (`server_setup_state`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Progress {
    /// `idle`, `running`, `failed` or `done`.
    pub state: &'static str,
    /// The stage under way (or the one that failed).
    pub stage: Option<&'static str>,
    /// Stages finished.
    pub done: u32,
    /// Stages in all.
    pub total: u32,
    /// Why it failed, in the script's word (for Diagnostics).
    pub reason: Option<&'static str>,
}

impl Progress {
    /// Nothing under way.
    pub const IDLE: Self = Self {
        state: "idle",
        stage: None,
        done: 0,
        total: 3,
        reason: None,
    };

    /// A run that has begun and has said nothing yet.
    #[must_use]
    pub const fn started() -> Self {
        Self {
            state: "running",
            stage: Some(STAGES[0]),
            done: 0,
            total: 3,
            reason: None,
        }
    }

    /// This progress after `line`.
    #[must_use]
    pub fn after(&self, line: &Line) -> Self {
        match *line {
            Line::Stage { stage, done, total } => Self {
                state: "running",
                stage: Some(stage),
                done,
                total,
                reason: None,
            },
            Line::Done => Self {
                state: "done",
                stage: None,
                done: self.total,
                ..*self
            },
            Line::Failed { stage, reason } => Self {
                state: "failed",
                stage: Some(stage),
                reason: Some(reason),
                ..*self
            },
        }
    }
}
