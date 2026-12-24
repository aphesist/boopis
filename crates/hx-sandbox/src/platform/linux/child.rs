use std::ffi::CString;
use std::io;
use std::os::fd::RawFd;

use seccompiler::BpfProgram;

use super::sys;
use crate::platform::rlimits::RlimitSpec;

pub(super) mod step {
    pub const SETSID: u8 = 1;
    pub const INHERIT_FD: u8 = 2;
    pub const UNSHARE_NS: u8 = 3;
    pub const USER_MAPS: u8 = 4;
    pub const LOOPBACK_UP: u8 = 5;
    pub const DROP_BOUNDING: u8 = 6;
    pub const CLEAR_CAPS: u8 = 7;
    pub const NO_NEW_PRIVS: u8 = 8;
    pub const LANDLOCK: u8 = 9;
    pub const SECCOMP: u8 = 10;
    pub const RLIMIT: u8 = 11;
    pub const PID_FORK: u8 = 12;
    pub const CGROUP_JOIN: u8 = 13;
    pub const SUBREAPER: u8 = 14;
}

pub(super) fn step_name(id: u8) -> &'static str {
    match id {
        step::SETSID => "setsid",
        step::INHERIT_FD => "keep inherited descriptor",
        step::UNSHARE_NS => "unshare namespaces",
        step::USER_MAPS => "write user namespace id maps",
        step::LOOPBACK_UP => "bring loopback interface up",
        step::DROP_BOUNDING => "drop capability bounding set",
        step::CLEAR_CAPS => "clear capabilities",
        step::NO_NEW_PRIVS => "prctl(PR_SET_NO_NEW_PRIVS)",
        step::LANDLOCK => "landlock_restrict_self",
        step::SECCOMP => "seccomp filter install",
        step::RLIMIT => "setrlimit",
        step::PID_FORK => "fork into the PID namespace",
        step::CGROUP_JOIN => "move into the run's cgroup",
        step::SUBREAPER => "start the subreaper supervisor",
        _ => "sandbox setup",
    }
}

#[derive(Debug, Clone)]
pub(super) struct NamespacePlan {
    pub net: bool,
    pub pid: bool,
    pub userns: Option<UserMaps>,
}

#[derive(Debug, Clone)]
pub(super) struct UserMaps {
    pub uid_map: Vec<u8>,
    pub gid_map: Vec<u8>,
}

impl UserMaps {
    pub(super) fn identity(uid: u32, gid: u32) -> Self {
        Self {
            uid_map: format!("{uid} {uid} 1\n").into_bytes(),
            gid_map: format!("{gid} {gid} 1\n").into_bytes(),
        }
    }
}

#[derive(Debug, Clone)]
pub(super) enum TreePlan {
    None,
    Cgroup(CString),
    Subreaper,
}

pub(super) struct ChildPlan {
    pub inherit_fd: RawFd,
    pub status_fd: RawFd,
    pub namespaces: Option<NamespacePlan>,
    pub tree: TreePlan,
    pub rlimits: Vec<RlimitSpec>,
    pub drop_bounding_to: Option<u32>,
    pub no_new_privs: bool,
    pub landlock_fd: Option<RawFd>,
    pub seccomp: Vec<BpfProgram>,
}

impl ChildPlan {
    fn fail(&self, id: u8, errno: i32) -> io::Error {
        crate::platform::unix_sys::child_report(self.status_fd, id);
        io::Error::from_raw_os_error(errno)
    }

    pub(super) fn run(&self) -> io::Result<()> {
        crate::platform::unix_sys::child_setsid().map_err(|e| self.fail(step::SETSID, e))?;
        if let TreePlan::Cgroup(procs) = &self.tree {
            sys::child_write_file(procs, b"0").map_err(|e| self.fail(step::CGROUP_JOIN, e))?;
        }
        sys::child_cloexec_all();
        if self.inherit_fd >= 0 {
            crate::platform::unix_sys::child_keep_fd(self.inherit_fd)
                .map_err(|e| self.fail(step::INHERIT_FD, e))?;
        }
        if let Some(ns) = &self.namespaces {
            setup_namespaces(ns).map_err(|(id, e)| self.fail(id, e))?;
        }
        if matches!(self.tree, TreePlan::Subreaper) {
            sys::child_become_subreaper_supervisor().map_err(|e| self.fail(step::SUBREAPER, e))?;
        }
        for spec in &self.rlimits {
            crate::platform::unix_sys::child_setrlimit(spec.resource, spec.soft, spec.hard)
                .map_err(|e| self.fail(step::RLIMIT, e))?;
        }
        if let Some(last) = self.drop_bounding_to {
            sys::child_drop_bounding_set(last).map_err(|e| self.fail(step::DROP_BOUNDING, e))?;
        }
        sys::child_clear_capabilities().map_err(|e| self.fail(step::CLEAR_CAPS, e))?;
        if self.no_new_privs {
            sys::child_no_new_privs().map_err(|e| self.fail(step::NO_NEW_PRIVS, e))?;
        }
        if let Some(fd) = self.landlock_fd {
            sys::child_landlock_restrict(fd).map_err(|e| self.fail(step::LANDLOCK, e))?;
        }
        for program in &self.seccomp {
            seccompiler::apply_filter(program).map_err(|e| match e {
                seccompiler::Error::Prctl(io) | seccompiler::Error::Seccomp(io) => {
                    crate::platform::unix_sys::child_report(self.status_fd, step::SECCOMP);
                    io
                }
                _ => self.fail(step::SECCOMP, libc::EINVAL),
            })?;
        }
        Ok(())
    }
}

pub(super) fn setup_namespaces(plan: &NamespacePlan) -> Result<(), (u8, i32)> {
    let mut flags = 0;
    if plan.userns.is_some() {
        flags |= libc::CLONE_NEWUSER;
    }
    if plan.net {
        flags |= libc::CLONE_NEWNET;
    }
    if plan.pid {
        flags |= libc::CLONE_NEWPID;
    }
    sys::child_unshare(flags).map_err(|e| (step::UNSHARE_NS, e))?;
    if let Some(maps) = &plan.userns {
        // HAZARD: the kernel refuses an unprivileged gid_map until setgroups says deny.
        sys::child_write_file(c"/proc/self/setgroups", b"deny")
            .and_then(|()| sys::child_write_file(c"/proc/self/uid_map", &maps.uid_map))
            .and_then(|()| sys::child_write_file(c"/proc/self/gid_map", &maps.gid_map))
            .map_err(|e| (step::USER_MAPS, e))?;
    }
    if plan.net {
        sys::child_loopback_up().map_err(|e| (step::LOOPBACK_UP, e))?;
    }
    if plan.pid {
        sys::child_become_pid_namespace_init().map_err(|e| (step::PID_FORK, e))?;
    }
    Ok(())
}
