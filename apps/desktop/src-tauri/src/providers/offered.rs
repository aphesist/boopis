//! When a way of the catalogue is offered (`offered_when` in `providers.json`, ADR-0039 and ADR-0071).

use serde::Deserialize;

/// When a way is offered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OfferedWhen {
    /// Always.
    Always,
    /// Only when the entry's other sign-in is not possible or not in use (xAI: driving the user's own grok program).
    SigninUnused,
    /// Only on Linux and macOS, the systems its plugin runs on (Google: driving the user's own agy program, ADR-0071).
    LinuxMacos,
}

impl OfferedWhen {
    /// Whether a way with this rule is offered now, given whether its entry's sign-in is in use (connected, or waiting for the
    /// person). `always` is always; `signin_unused` only while the sign-in is not in use; `linux_macos` on Linux and macOS.
    #[must_use]
    pub const fn offered(self, signin_in_use: bool) -> bool {
        match self {
            Self::Always => true,
            Self::SigninUnused => !signin_in_use,
            Self::LinuxMacos => !cfg!(windows),
        }
    }
}
