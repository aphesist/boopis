//! Room on the disk for the runtime: checked before an unpack starts (a disk clearly too full is said at once, never halfway),
//! and a write that runs out of room is the same `hx.setup.disk_full`, with how much is needed and where.

use std::path::Path;

use super::{Manifest, Runtime};
use crate::error::{Error, Result};
use crate::setup::Space;

/// The bytes free for this user on the disk that holds `dir`, when the system says.
#[must_use]
pub fn free_bytes(dir: &Path) -> Option<u64> {
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        use std::os::unix::ffi::OsStrExt;
        let c = std::ffi::CString::new(dir.as_os_str().as_bytes()).ok()?;
        let mut st = std::mem::MaybeUninit::<libc::statvfs>::uninit();
        // SAFETY: `c` is a NUL-terminated path that lives through the call, and `st` is written by `statvfs` before it is read.
        #[allow(unsafe_code)]
        let st = unsafe {
            if libc::statvfs(c.as_ptr(), st.as_mut_ptr()) != 0 {
                return None;
            }
            st.assume_init()
        };
        #[allow(clippy::useless_conversion)] // the field types differ by system
        Some(u64::from(st.f_bavail).saturating_mul(u64::from(st.f_frsize)))
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        let _ = dir;
        None
    }
}

/// `hx.setup.disk_full` for the runtime of `m` in `dir`, with what is free there when the system says.
pub(super) fn full(m: &Manifest, dir: &Path, free: Option<u64>) -> Error {
    Error::DiskFull(Space::of(
        m.unpacked_size,
        free.or_else(|| free_bytes(dir)),
        dir,
    ))
}

/// Refuse at once when the disk under `dir` has clearly less room than the unpacked runtime takes.
pub(super) fn enough(m: &Manifest, dir: &Path, free: fn(&Path) -> Option<u64>) -> Result<()> {
    match free(dir) {
        Some(have) if have < m.unpacked_size => Err(full(m, dir, Some(have))),
        _ => Ok(()),
    }
}

impl Runtime {
    /// The same runtime, reading free space with `free` (the tests' full disk).
    #[cfg(test)]
    #[must_use]
    pub(crate) fn with_free_space(mut self, free: fn(&Path) -> Option<u64>) -> Self {
        self.free = free;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{bundle, standard};
    use super::*;

    #[allow(clippy::unnecessary_wraps)] // the probe's own signature
    fn nothing_free(_: &Path) -> Option<u64> {
        Some(1_000)
    }

    #[test]
    fn a_disk_too_full_is_said_before_the_unpack_starts_and_nothing_is_left() {
        let tmp = tempfile::tempdir().unwrap();
        let rt = bundle(
            &tmp.path().join("bundle"),
            "0.23.2",
            &standard("0.23.2"),
            None,
        )
        .with_free_space(nothing_free);
        let runtimes = tmp.path().join("runtimes");
        let e = rt
            .install(&runtimes, &mut |_| panic!("nothing is read"))
            .unwrap_err();
        assert_eq!(e.code(), "hx.setup.disk_full");
        let Error::DiskFull(space) = &e else {
            panic!("{e:?}")
        };
        assert_eq!(
            space.needed_mb,
            u32::try_from(rt.manifest().unpacked_size.div_ceil(1_000_000)).unwrap()
        );
        assert_eq!(space.free_mb, Some(0));
        assert_eq!(space.folder, runtimes.display().to_string());
        // no runtime and no partial unpack: only the lock file the install takes
        let left: Vec<String> = std::fs::read_dir(&runtimes)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n != ".lock")
            .collect();
        assert!(left.is_empty(), "{left:?}");
        // the person reads the catalog's sentence; the figures stay data
        assert_eq!(
            crate::error::HostError::from(e).message,
            "Free some disk space, then try again."
        );
    }

    #[test]
    fn a_write_that_runs_out_of_room_is_the_same_disk_full() {
        let tmp = tempfile::tempdir().unwrap();
        let rt = bundle(
            &tmp.path().join("bundle"),
            "0.23.2",
            &standard("0.23.2"),
            None,
        );
        let e = super::super::unpack_failed(
            "write",
            &std::io::Error::from(std::io::ErrorKind::StorageFull),
            rt.manifest(),
            tmp.path(),
        );
        assert_eq!(e.code(), "hx.setup.disk_full");
        // enough room: the unpack goes on (the real disk of the test)
        let ok = bundle(&tmp.path().join("b2"), "0.23.2", &standard("0.23.2"), None);
        ok.install(&tmp.path().join("r2"), &mut |_| {}).unwrap();
    }
}
