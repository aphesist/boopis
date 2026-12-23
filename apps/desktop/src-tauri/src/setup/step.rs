//! The checklist's lines, and the disk space a step lacked.

use serde::Serialize;
use specta::Type;

/// Where a step stands.
#[derive(Debug, Clone, Copy, Default, Serialize, Type, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StepState {
    /// Not reached yet.
    #[default]
    Pending,
    /// Done (or already was).
    Done,
    /// Waiting for the user's answer to the open form.
    NeedsInput,
    /// Stopped; `code` and `detail` say why and what to do.
    Blocked,
    /// Left out on purpose; the detail says what it costs.
    Skipped,
}

/// One line of the checklist.
#[derive(Debug, Clone, Default, Serialize, Type)]
pub struct Step {
    /// `hermes`, `plugin`, `hx`, `config`, `models`, `restart` or `receipt`.
    pub id: String,
    /// The label.
    pub title: String,
    /// The state.
    pub state: StepState,
    /// What happened, or what is needed.
    pub detail: String,
    /// A stable `hx.setup.*` code when blocked.
    pub code: Option<String>,
    /// With `hx.setup.disk_full`: how much room is needed, how much there is, and where.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub space: Option<Space>,
}

/// The disk space an engine step lacked: what it needs and has, in megabytes (1,000,000 bytes), and the folder it writes to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct Space {
    /// About how much it needs there.
    pub needed_mb: u32,
    /// How much is free there, when it could be read.
    pub free_mb: Option<u32>,
    /// The folder it writes to (the app's data folder for the engine).
    pub folder: String,
}

impl Space {
    /// `needed` and `free` bytes in `folder`.
    #[must_use]
    pub fn of(needed: u64, free: Option<u64>, folder: &std::path::Path) -> Self {
        let mb = |b: u64| u32::try_from(b.div_ceil(1_000_000)).unwrap_or(u32::MAX);
        Self {
            needed_mb: mb(needed),
            free_mb: free.map(|b| u32::try_from(b / 1_000_000).unwrap_or(u32::MAX)),
            folder: folder.display().to_string(),
        }
    }
}

impl std::fmt::Display for Space {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "there is not enough disk space: about {} MB is needed in {}",
            self.needed_mb, self.folder
        )?;
        match self.free_mb {
            Some(free) => write!(f, ", and {free} MB is free"),
            None => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Error, Run};
    use super::*;

    #[test]
    fn a_step_blocked_by_a_full_disk_carries_its_code_and_how_much_room_where() {
        let mut run = Run {
            steps: Vec::new(),
            form: None,
            install_command: None,
            stop: false,
            later: Vec::new(),
            engine: super::super::watched::OnTheEngine::default(),
        };
        let space = Space::of(
            402_000_000,
            Some(12_500_000),
            std::path::Path::new("/home/o/.local/share/boopis/runtime"),
        );
        run.blocked(
            "runtime",
            "boopis engine",
            "hx.setup.runtime_unpack_failed",
            &Error::DiskFull(space),
        );
        let step = &run.steps[0];
        assert_eq!(step.code.as_deref(), Some("hx.setup.disk_full"));
        assert_eq!(step.detail, "Free some disk space, then try again.");
        let space = step.space.as_ref().unwrap();
        assert_eq!((space.needed_mb, space.free_mb), (402, Some(12)));
        assert_eq!(space.folder, "/home/o/.local/share/boopis/runtime");
        assert!(run.stop);
        // any other failure has no space
        run.blocked(
            "hx",
            "hx tool",
            "hx.setup.plugin_install_failed",
            &Error::Io("denied".into()),
        );
        assert!(run.steps[1].space.is_none());
    }
}
