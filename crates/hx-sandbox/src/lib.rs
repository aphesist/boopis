mod capabilities;
mod capture;
mod channel;
#[cfg(unix)]
mod child;
mod defaults;
mod error;
mod handler;
pub mod normalize;
mod platform;
pub mod policy;
mod process;
mod program;
pub mod report;
#[cfg_attr(
    not(any(target_os = "macos", test)),
    allow(
        dead_code,
        reason = "only the macOS backend runs the generator; it is compiled and tested everywhere"
    )
)]
mod seatbelt;
#[cfg_attr(
    not(any(windows, test)),
    allow(
        dead_code,
        reason = "only the Windows backend applies these; they are compiled and tested everywhere"
    )
)]
mod winpolicy;
pub mod wire;

pub use capabilities::{Capabilities, Capability};
pub use capture::StreamStats;
#[cfg(unix)]
pub use child::inherited_stream;
pub use error::{
    CODE_DENIED, CODE_INVALID_POLICY, CODE_SPAWN_FAILED, CODE_UNAVAILABLE, Dimension, Error, Result,
};
pub use normalize::{ResolvedLimits, ResolvedPath, ResolvedPolicy};
pub use policy::{
    CpuLimit, DEFAULT_ENV_ALLOWLIST, Degraded, NetworkPolicy, ResourceLimits, SandboxPolicy, limits,
};
pub use process::{
    ChildReader, ChildWriter, Handle, InheritedHandle, KillSwitch, SpawnOptions, run, spawn,
};
pub use report::{Captured, DimensionReport, Enforcement, ExitOutcome, RunResult, Status};

pub use handler::SandboxHandler;
pub use wire::add_schema;

#[must_use]
pub fn capabilities() -> Capabilities {
    platform::capabilities()
}

pub fn forbid_exec() -> std::io::Result<()> {
    #[cfg(target_os = "linux")]
    {
        platform::linux::forbid_exec()
    }
    #[cfg(not(target_os = "linux"))]
    {
        Err(std::io::Error::from(std::io::ErrorKind::Unsupported))
    }
}
