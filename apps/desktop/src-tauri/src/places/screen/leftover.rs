//! What a take over leaves behind when it ends without the person: a lease in the record, a bot named to the next window.

use std::sync::{Arc, PoisonError};
use std::time::Duration;

use super::Screens;
use super::control::Control;

impl Screens {
    /// The app is quitting: every take over gives the screen back, for no longer than `wait` in all.
    pub async fn give_back_all(self: &Arc<Self>, wait: Duration) {
        let tokens: Vec<String> = self.held().values().map(|t| t.token.clone()).collect();
        let all = futures_util::future::join_all(tokens.iter().map(|t| self.give_back(t, "left")));
        if tokio::time::timeout(wait, all).await.is_err() {
            tracing::warn!(
                "a take over was not given back before the app quit; its lease is released at the next start"
            );
        }
    }

    /// The engine answers: give back every lease an earlier run left (and no take over of this run has).
    pub async fn release_left_over(&self, control: &dyn Control) {
        for (bot, viewer) in self.marks.all() {
            if !self.held().contains_key(&bot) && control.unlease(&bot, &viewer, true).await.is_ok()
            {
                self.forget(&bot);
            }
        }
    }

    /// Whether the screens remember a lease an earlier run left.
    #[must_use]
    pub fn has_left_over(&self) -> bool {
        !self.marks.all().is_empty()
    }

    /// A lease an earlier run of the app took and never gave back (it crashed, or the gateway was gone), when no take over
    /// of this run has the bot: its viewer id, to be released (`Control::unlease` with `force`) and then forgotten.
    #[must_use]
    pub fn left_over(&self, bot: &str) -> Option<String> {
        if self.held().contains_key(bot) {
            return None;
        }
        self.marks.all().remove(bot)
    }

    /// A left-over lease was given back (or the engine no longer has it).
    pub fn forget(&self, bot: &str) {
        self.mark(bot, None);
    }

    pub(super) fn mark(&self, bot: &str, viewer: Option<&str>) {
        self.marks.put(bot, viewer);
    }

    /// The bots whose take over ended with its watch since the window last looked.
    #[must_use]
    pub fn orphans(&self) -> Vec<String> {
        self.orphans
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .cloned()
            .collect()
    }

    /// The window has looked at these bots.
    pub fn swept(&self, bots: Vec<String>) {
        let mut all = self.orphans.lock().unwrap_or_else(PoisonError::into_inner);
        for b in bots {
            all.remove(&b);
        }
    }
}
