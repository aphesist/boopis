use std::path::Path;

use tokio::io::{AsyncRead, AsyncWrite};

#[cfg(unix)]
pub(crate) mod rlimits;
#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub(crate) mod unix_sys;

#[cfg(target_os = "linux")]
pub(crate) mod linux;
#[cfg(target_os = "linux")]
pub(crate) use linux as sys;

#[cfg(target_os = "macos")]
pub(crate) mod macos;
#[cfg(target_os = "macos")]
pub(crate) use macos as sys;

#[cfg(windows)]
pub(crate) mod windows;
#[cfg(windows)]
pub(crate) use windows as sys;

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
pub(crate) mod unsupported;
#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
pub(crate) use unsupported as sys;

pub(crate) use sys::{Child, Prepared, TreeKiller, capabilities, prepare};

#[cfg(unix)]
pub(crate) fn current_uid() -> u32 {
    unix_sys::effective_uid()
}

pub(crate) type BoxRead = Box<dyn AsyncRead + Send + Unpin>;
pub(crate) type BoxWrite = Box<dyn AsyncWrite + Send + Unpin>;

#[cfg(unix)]
pub type InheritedHandle = std::os::fd::OwnedFd;
#[cfg(windows)]
pub type InheritedHandle = std::os::windows::io::OwnedHandle;
#[cfg(not(any(unix, windows)))]
pub type InheritedHandle = std::convert::Infallible;

pub(crate) struct Streams {
    pub stdin: Option<BoxWrite>,
    pub stdout: BoxRead,
    pub stderr: BoxRead,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StdinMode {
    Null,
    Piped,
}

pub(crate) struct LaunchSpec<'a> {
    pub program: &'a Path,
    pub args: &'a [String],
    pub stdin: StdinMode,
    pub inherit: Option<InheritedHandle>,
}

#[allow(
    clippy::large_enum_variant,
    reason = "one short-lived value per spawn; boxing would add an allocation for nothing"
)]
pub(crate) enum Launch {
    Started(Child),
    Failed(String),
}

impl std::fmt::Debug for Launch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Launch::Started(_) => f.write_str("Launch::Started"),
            Launch::Failed(reason) => write!(f, "Launch::Failed({reason})"),
        }
    }
}
