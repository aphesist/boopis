//! The boopis bot asks for the first run again (`onboarding.replay`, ADR-0073): the host tells the main window, which plays
//! the Sessions part and the bot's part again and resets only those two parts' record. Nothing else is touched here.

use boopis_hostops::Refusal;
use serde::Serialize;
use serde_json::{Value, json};
use specta::Type;

use super::House;

/// The boopis bot asked the window to play the first run's Sessions part and its own part again (ADR-0073).
#[derive(Debug, Clone, Serialize, Type, tauri_specta::Event)]
pub struct OnboardingReplayEvent {
    /// Who asked: `boopis`.
    pub from: String,
}

impl House {
    /// Ask the main window to play the first run again (`onboarding-replay-event`): `true` only when the main window is
    /// there and was told. With no window there is nobody to show it to, and the bot is told so.
    #[must_use]
    pub fn replay(&self) -> bool {
        use tauri::Manager as _;
        let Some(app) = &self.app else { return false };
        if app.get_webview_window("main").is_none() {
            return false;
        }
        let event = OnboardingReplayEvent {
            from: "boopis".to_owned(),
        };
        tauri_specta::Event::emit(&event, app)
            .inspect_err(|e| tracing::debug!(error = %e, "could not ask the window to play the first run again"))
            .is_ok()
    }
}

/// The verbs `LiveOps` does not answer itself: `onboarding.replay` (`hx.host.no_window` when no window took it), and
/// no other (`hx.method_not_found`).
pub(super) fn rest(op: &str, house: &House, dry_run: bool) -> Result<Value, Refusal> {
    if op != "onboarding.replay" {
        return Err(Refusal::new(
            "hx.method_not_found",
            "There is no such operation.",
        ));
    }
    if dry_run {
        return Ok(json!({"would": "replay"}));
    }
    if house.replay() {
        Ok(json!({"status": "started"}))
    } else {
        Err(Refusal::new(
            "hx.host.no_window",
            "The boopis window is not open, so the first run cannot be shown now.",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::{House, rest};

    #[test]
    fn a_replay_with_no_window_is_not_started_and_says_so() {
        let tmp = tempfile::tempdir().unwrap();
        let h = House::new(tmp.path(), None);
        assert!(!h.replay());
        assert_eq!(
            rest("onboarding.replay", &h, false).unwrap_err().code,
            "hx.host.no_window"
        );
        assert_eq!(
            rest("onboarding.replay", &h, true).unwrap()["would"],
            "replay"
        );
        assert_eq!(
            rest("team.apply", &h, false).unwrap_err().code,
            "hx.method_not_found"
        );
    }
}
