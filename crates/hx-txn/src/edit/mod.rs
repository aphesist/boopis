pub mod closest;
pub mod diff;
pub mod replace;
pub mod text;

use hx_proto::txn::{ClosestMatch, FailureKind};

#[derive(Debug, Clone, PartialEq)]
pub struct Failure {
    pub kind: FailureKind,
    pub message: String,
    pub hunk: Option<u32>,
    pub closest: Option<ClosestMatch>,
    pub candidate_lines: Vec<u32>,
}

impl Failure {
    #[must_use]
    pub fn new(kind: FailureKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            hunk: None,
            closest: None,
            candidate_lines: Vec::new(),
        }
    }
}
