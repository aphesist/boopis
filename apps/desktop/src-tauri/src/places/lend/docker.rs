//! Docker on a lent computer, only when the person chose it as its own yes (question 7): the first run's own plan
//! (`install::plan_for`, its package map), run through the system's prompt. Bots there still use the plain SSH backend.

use crate::places::install::{Plan, Step};

/// The steps of `plan`, or `None` where boopis cannot run it (the person is told what to do instead).
#[must_use]
pub fn steps(plan: &Plan) -> Option<Vec<Step>> {
    match plan {
        Plan::Run { steps, .. } => Some(steps.clone()),
        Plan::Manual { .. } => None,
    }
}
