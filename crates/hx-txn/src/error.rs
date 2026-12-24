use hx_proto::error::{AppError, codes};
use hx_proto::txn::EditFailure;

#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    #[error("{} edit(s) failed validation; nothing was written", failures.len())]
    AbortedBeforeWrite { failures: Vec<EditFailure> },
    #[error("{} path(s) are outside the allowed scope", paths.len())]
    ScopeViolation { paths: Vec<String> },
    #[error("{} path(s) are protected", paths.len())]
    ProtectedPath { paths: Vec<String> },
    #[error("invalid glob `{pattern}`: {reason}")]
    InvalidGlob { pattern: String, reason: String },
    #[error("cannot open workspace root `{root}`: {source}")]
    InvalidRoot {
        root: String,
        source: std::io::Error,
    },
    #[error("{0}")]
    LimitExceeded(String),
    #[error("`{path}` changed while the transaction was being prepared")]
    Conflict { path: String },
    #[error("{} path(s) changed since the caller looked: {}", paths.len(), paths.join(", "))]
    ChangedSince { paths: Vec<String> },
    #[error("another transaction holds the workspace lock")]
    WorkspaceBusy,
    #[error("a write failed and the workspace was restored: {cause}")]
    ApplyFailed { cause: String },
    #[error("journal `{0}` not found")]
    JournalNotFound(String),
    #[error("journal `{id}` is corrupt: {reason}")]
    JournalCorrupt { id: String, reason: String },
    #[error("journal `{0}` is in use by a live transaction")]
    JournalBusy(String),
    #[error("journal `{id}` is {state}; this operation needs another state")]
    InvalidState { id: String, state: String },
    #[error("restoring journal `{id}` failed: {cause}")]
    RestoreFailed { id: String, cause: String },
    #[error("cancelled")]
    Cancelled,
    #[error("{context}: {source}")]
    Io {
        context: String,
        source: std::io::Error,
    },
    #[cfg(feature = "dev-fixtures")]
    #[error("injected crash")]
    InjectedCrash,
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn io(context: impl Into<String>, source: std::io::Error) -> Self {
        Error::Io {
            context: context.into(),
            source,
        }
    }

    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Error::AbortedBeforeWrite { .. } => codes::HX_TXN_ABORTED_BEFORE_WRITE,
            Error::ScopeViolation { .. } => codes::HX_TXN_SCOPE_VIOLATION,
            Error::ProtectedPath { .. } => codes::HX_TXN_PROTECTED_PATH,
            Error::InvalidGlob { .. } => codes::HX_INVALID_PARAMS,
            Error::InvalidRoot { .. } => codes::HX_TXN_INVALID_ROOT,
            Error::LimitExceeded(_) => codes::HX_TXN_LIMIT_EXCEEDED,
            Error::Conflict { .. } => codes::HX_TXN_CONFLICT,
            Error::ChangedSince { .. } => codes::HX_TXN_CHANGED_SINCE,
            Error::WorkspaceBusy => codes::HX_TXN_WORKSPACE_BUSY,
            Error::ApplyFailed { .. } => codes::HX_TXN_APPLY_FAILED,
            Error::JournalNotFound(_) => codes::HX_TXN_JOURNAL_NOT_FOUND,
            Error::JournalCorrupt { .. } => codes::HX_TXN_JOURNAL_CORRUPT,
            Error::JournalBusy(_) => codes::HX_TXN_JOURNAL_BUSY,
            Error::InvalidState { .. } => codes::HX_TXN_INVALID_STATE,
            Error::RestoreFailed { .. } => codes::HX_TXN_RESTORE_FAILED,
            Error::Cancelled => codes::HX_CANCELLED,
            Error::Io { .. } => codes::HX_TXN_IO_ERROR,
            #[cfg(feature = "dev-fixtures")]
            Error::InjectedCrash => codes::HX_INTERNAL_ERROR,
        }
    }
}

impl From<Error> for AppError {
    fn from(err: Error) -> Self {
        let app = AppError::new(err.code(), err.to_string());
        match err {
            Error::AbortedBeforeWrite { failures } => app.with(
                "failures",
                serde_json::to_value(failures).unwrap_or_default(),
            ),
            Error::ScopeViolation { paths }
            | Error::ProtectedPath { paths }
            | Error::ChangedSince { paths } => app.with("paths", paths),
            Error::ApplyFailed { .. } => app.with("restored", true),
            Error::Conflict { path } => app.with("path", path),
            Error::JournalNotFound(id)
            | Error::JournalBusy(id)
            | Error::JournalCorrupt { id, .. }
            | Error::InvalidState { id, .. }
            | Error::RestoreFailed { id, .. } => app.with("journal_id", id),
            _ => app,
        }
    }
}
