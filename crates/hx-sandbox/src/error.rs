use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, Error>;

pub const CODE_UNAVAILABLE: &str = "hx.sandbox.unavailable";
pub const CODE_DENIED: &str = "hx.sandbox.denied";
pub const CODE_SPAWN_FAILED: &str = "hx.sandbox.spawn_failed";
pub const CODE_INVALID_POLICY: &str = "hx.invalid_params";

/// A policy dimension, for error reporting.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Dimension {
    /// Filesystem confinement (`ro_paths`, `rw_paths`).
    Fs,
    /// Network access.
    Network,
    /// Environment filtering.
    Env,
    /// Process limits: timeout, output cap, process-tree kill.
    Process,
}

impl Dimension {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Dimension::Fs => "fs",
            Dimension::Network => "network",
            Dimension::Env => "env",
            Dimension::Process => "process",
        }
    }
}

impl std::fmt::Display for Dimension {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    #[error("sandbox unavailable: cannot enforce {dimension}: {reason}")]
    Unavailable {
        dimension: Dimension,
        reason: String,
    },
    #[error("invalid sandbox policy: {0}")]
    InvalidPolicy(String),
    #[error("sandbox setup failed at {step}: {source}")]
    Setup {
        step: String,
        #[source]
        source: std::io::Error,
    },
    #[error("could not start the program: {0}")]
    Spawn(String),
    #[error("sandbox i/o: {0}")]
    Io(#[from] std::io::Error),
}

impl Error {
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Error::Unavailable { .. } => CODE_UNAVAILABLE,
            Error::InvalidPolicy(_) => CODE_INVALID_POLICY,
            Error::Spawn(_) => CODE_SPAWN_FAILED,
            Error::Setup { .. } | Error::Io(_) => CODE_DENIED,
        }
    }

    #[must_use]
    pub fn data(&self) -> Option<serde_json::Value> {
        match self {
            Error::Unavailable { dimension, reason } => {
                Some(serde_json::json!({"dimension": dimension, "reason": reason}))
            }
            Error::Setup { step, source } => {
                Some(serde_json::json!({"step": step, "os_error": source.to_string()}))
            }
            Error::InvalidPolicy(_) | Error::Spawn(_) | Error::Io(_) => None,
        }
    }

    pub(crate) fn unavailable(dimension: Dimension, reason: impl Into<String>) -> Self {
        Error::Unavailable {
            dimension,
            reason: reason.into(),
        }
    }

    pub(crate) fn invalid(reason: impl Into<String>) -> Self {
        Error::InvalidPolicy(reason.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_the_documented_strings() {
        let e = Error::unavailable(Dimension::Fs, "no landlock");
        assert_eq!(e.code(), "hx.sandbox.unavailable");
        assert_eq!(e.data().unwrap()["dimension"], "fs");
        assert_eq!(Error::invalid("x").code(), "hx.invalid_params");
        let s = Error::Setup {
            step: "seccomp".into(),
            source: std::io::Error::from_raw_os_error(1),
        };
        assert_eq!(s.code(), "hx.sandbox.denied");
        assert_eq!(s.data().unwrap()["step"], "seccomp");
    }
}
