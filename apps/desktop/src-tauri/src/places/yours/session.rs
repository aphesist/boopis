//! This computer's side of one pairing, as the screen sees it: the code once there is one, and the person's answer to it.

use std::sync::{Mutex, MutexGuard};

use async_trait::async_trait;
use serde_json::{Value, json};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use super::super::pair::{LIFE, Shows};

#[derive(Default)]
struct Run {
    step: &'static str,
    code: Option<String>,
    answer: Option<bool>,
    cancel: Option<CancellationToken>,
}

/// What the "Add a computer of yours" dialog shows while a pairing runs: `{step, code}`, step `idle`, `connecting`, `code`.
#[derive(Default)]
pub struct Pairing {
    run: Mutex<Run>,
    changed: Notify,
}

impl std::fmt::Debug for Pairing {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Pairing").finish_non_exhaustive()
    }
}

fn lock(m: &Mutex<Run>) -> MutexGuard<'_, Run> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl Pairing {
    /// Where it stands.
    #[must_use]
    pub fn state(&self) -> Value {
        let r = lock(&self.run);
        json!({ "step": if r.step.is_empty() { "idle" } else { r.step }, "code": r.code })
    }

    /// The person said whether the codes match.
    pub fn answer(&self, yes: bool) {
        lock(&self.run).answer = Some(yes);
        self.changed.notify_waiters();
    }

    /// Stop the pairing that is going.
    pub fn cancel(&self) {
        if let Some(c) = &lock(&self.run).cancel {
            c.cancel();
        }
    }

    /// Start one; `None` while another is going.
    pub(super) fn begin(&self) -> Option<CancellationToken> {
        let mut r = lock(&self.run);
        if !r.step.is_empty() {
            return None;
        }
        let token = CancellationToken::new();
        *r = Run {
            step: "connecting",
            cancel: Some(token.clone()),
            ..Run::default()
        };
        Some(token)
    }

    /// It is over, whatever way.
    pub(super) fn end(&self) {
        *lock(&self.run) = Run::default();
    }
}

#[async_trait]
impl Shows for Pairing {
    async fn code(&self, code: &str) -> bool {
        {
            let mut r = lock(&self.run);
            (r.step, r.code, r.answer) = ("code", Some(code.to_owned()), None);
        }
        let end = tokio::time::Instant::now() + LIFE;
        loop {
            let waiting = self.changed.notified();
            tokio::pin!(waiting);
            waiting.as_mut().enable();
            if let Some(a) = lock(&self.run).answer.take() {
                return a;
            }
            if tokio::time::timeout_at(end, waiting).await.is_err() {
                return false;
            }
        }
    }
}
