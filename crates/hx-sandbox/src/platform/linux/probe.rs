use std::path::PathBuf;
use std::sync::OnceLock;

use super::child::{NamespacePlan, UserMaps, setup_namespaces};
use super::landlock::{MIN_ABI, handled_fs, scopes};
use super::seccomp::{SocketMode, build};
use super::sys;
use super::tree;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum NsAccess {
    None,
    Direct,
    ViaUserns,
}

#[derive(Debug, Clone)]
#[allow(
    clippy::struct_excessive_bools,
    reason = "a flat record of independent probe results; a state machine would hide them"
)]
pub(super) struct Probe {
    pub kernel: String,
    pub landlock_abi: Result<u32, String>,
    pub landlock_enforces: bool,
    pub seccomp_enforces: bool,
    pub netns: NsAccess,
    pub pidns: NsAccess,
    pub cgroup: Result<PathBuf, String>,
    pub subreaper: Result<(), String>,
    pub cap_last: u32,
    pub can_drop_bounding: bool,
    pub is_root: bool,
    pub own_no_new_privs: bool,
    pub own_filters_counted: bool,
}

impl Probe {
    pub(super) fn usable_landlock_abi(&self) -> Option<u32> {
        match self.landlock_abi {
            Ok(abi) if abi >= MIN_ABI && self.landlock_enforces => Some(abi),
            _ => None,
        }
    }
}

pub(super) fn get() -> &'static Probe {
    static PROBE: OnceLock<Probe> = OnceLock::new();
    PROBE.get_or_init(run)
}

const CAP_SETPCAP: u64 = 1 << 8;

fn errno_text(errno: i32) -> String {
    match errno {
        libc::ENOSYS => "the kernel was built without Landlock (ENOSYS)".to_owned(),
        libc::EOPNOTSUPP => "Landlock is built in but disabled at boot (EOPNOTSUPP)".to_owned(),
        other => format!(
            "landlock_create_ruleset failed: {}",
            std::io::Error::from_raw_os_error(other)
        ),
    }
}

fn status_field(name: &str) -> Option<String> {
    let status = std::fs::read_to_string("/proc/self/status").ok()?;
    status
        .lines()
        .find_map(|l| l.strip_prefix(name).and_then(|r| r.strip_prefix(':')))
        .map(|v| v.trim().to_owned())
}

fn run() -> Probe {
    let (uid, gid, euid) = sys::ids();
    let landlock_abi = sys::landlock_abi().map_err(errno_text);
    let landlock_enforces = landlock_abi.as_ref().is_ok_and(|abi| probe_landlock(*abi));
    let seccomp_enforces = probe_seccomp();
    let netns = probe_ns(uid, gid, true, false);
    let pidns = probe_ns(uid, gid, false, true);
    let cgroup = tree::probe_cgroup();
    let subreaper = tree::probe_subreaper();
    let cap_last = std::fs::read_to_string("/proc/sys/kernel/cap_last_cap")
        .ok()
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(40);
    let cap_eff = status_field("CapEff")
        .and_then(|h| u64::from_str_radix(&h, 16).ok())
        .unwrap_or(0);
    Probe {
        kernel: std::fs::read_to_string("/proc/sys/kernel/osrelease")
            .map_or_else(|_| "unknown".to_owned(), |s| s.trim().to_owned()),
        landlock_abi,
        landlock_enforces,
        seccomp_enforces,
        netns,
        pidns,
        cgroup,
        subreaper,
        cap_last,
        can_drop_bounding: cap_eff & CAP_SETPCAP != 0,
        is_root: euid == 0,
        own_no_new_privs: status_field("NoNewPrivs").as_deref() != Some("0"),
        own_filters_counted: status_field("Seccomp_filters").is_some()
            || status_field("Seccomp").as_deref() == Some("0"),
    }
}

fn probe_landlock(abi: u32) -> bool {
    let Ok(ruleset) = sys::Ruleset::new(handled_fs(abi), scopes(abi)) else {
        return false;
    };
    let fd = ruleset.raw_fd();
    sys::fork_probe(|| {
        sys::child_no_new_privs().is_ok()
            && sys::child_landlock_restrict(fd).is_ok()
            && sys::child_write_dev_null_denied()
    })
}

fn probe_seccomp() -> bool {
    let Ok(programs) = build(SocketMode::Off) else {
        return false;
    };
    sys::fork_probe(|| {
        programs
            .iter()
            .all(|program| seccompiler::apply_filter(program).is_ok())
            && sys::child_inet_socket_denied()
    })
}

fn probe_ns(uid: u32, gid: u32, net: bool, pid: bool) -> NsAccess {
    let direct = NamespacePlan {
        net,
        pid,
        userns: None,
    };
    if sys::fork_probe(|| setup_namespaces(&direct).is_ok()) {
        return NsAccess::Direct;
    }
    let via_user = NamespacePlan {
        net,
        pid,
        userns: Some(UserMaps::identity(uid, gid)),
    };
    if sys::fork_probe(|| setup_namespaces(&via_user).is_ok()) {
        return NsAccess::ViaUserns;
    }
    NsAccess::None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_is_consistent() {
        let p = get();
        assert!(!p.kernel.is_empty());
        if p.usable_landlock_abi().is_some() {
            assert!(p.landlock_enforces);
        }
        assert!(std::ptr::eq(p, get()));
    }
}
