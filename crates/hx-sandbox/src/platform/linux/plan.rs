use super::landlock::MIN_ABI;
use super::probe::{NsAccess, Probe};
use super::seccomp::SocketMode;
use crate::error::{Dimension, Error, Result};
use crate::normalize::ResolvedPolicy;
use crate::policy::NetworkPolicy;
use crate::report::DimensionReport;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum TreeMethod {
    PidNamespace(NsAccess),
    Cgroup,
    Subreaper,
    GroupOnly,
}

#[derive(Debug)]
pub(super) struct Plan {
    pub landlock_abi: Option<u32>,
    pub socket_mode: Option<SocketMode>,
    pub netns: Option<NsAccess>,
    pub pidns: Option<NsAccess>,
    pub tree: TreeMethod,
    pub fs: DimensionReport,
    pub network: DimensionReport,
}

fn fs_reason(probe: &Probe) -> String {
    match &probe.landlock_abi {
        Err(why) => format!("Landlock is not available: {why}"),
        Ok(abi) if *abi < MIN_ABI => format!(
            "Landlock ABI {abi} is too old (need {MIN_ABI}+: earlier ABIs cannot stop renames out of, or truncation of files in, a read-only tree)"
        ),
        Ok(abi) => format!(
            "Landlock ABI {abi} is reported by the kernel but a forked probe could not restrict itself (blocked by a container or LSM policy)"
        ),
    }
}

fn degrade_network(
    why: &str,
    requested: &str,
    seccomp_ok: bool,
) -> (DimensionReport, Option<SocketMode>) {
    if seccomp_ok {
        (
            DimensionReport::degraded(
                &["seccomp"],
                format!(
                    "network: off ({requested} unavailable: {why}); seccomp denies inet sockets and Unix socket paths"
                ),
            ),
            Some(SocketMode::Off),
        )
    } else {
        (
            DimensionReport::degraded(
                &[],
                format!(
                    "requested network {requested} cannot be enforced ({why}) and neither can network off (no seccomp); running with unrestricted network because the policy allows degrading it"
                ),
            ),
            None,
        )
    }
}

fn choose_tree(probe: &Probe, policy: &ResolvedPolicy) -> Result<TreeMethod> {
    if probe.pidns != NsAccess::None {
        Ok(TreeMethod::PidNamespace(probe.pidns))
    } else if probe.cgroup.is_ok() {
        Ok(TreeMethod::Cgroup)
    } else if probe.subreaper.is_ok() {
        Ok(TreeMethod::Subreaper)
    } else if policy.degraded.process {
        Ok(TreeMethod::GroupOnly)
    } else {
        Err(Error::unavailable(
            Dimension::Process,
            format!(
                "nothing here can end a descendant that calls setsid: no PID namespace (needs \
                 CAP_SYS_ADMIN or unprivileged user namespaces), no cgroup ({}), no child subreaper ({})",
                probe.cgroup.as_ref().err().map_or("", String::as_str),
                probe.subreaper.as_ref().err().map_or("", String::as_str),
            ),
        ))
    }
}

fn plan_fs(probe: &Probe, policy: &ResolvedPolicy) -> Result<(Option<u32>, DimensionReport)> {
    let landlock_abi = probe.usable_landlock_abi();
    let fs = if landlock_abi.is_some() {
        DimensionReport::enforced(&["landlock"], String::new())
    } else if policy.degraded.fs {
        DimensionReport::degraded(
            &[],
            format!(
                "{}; running without filesystem confinement because the policy allows degrading it",
                fs_reason(probe)
            ),
        )
    } else {
        return Err(Error::unavailable(Dimension::Fs, fs_reason(probe)));
    };
    Ok((landlock_abi, fs))
}

type NetworkPlan = (DimensionReport, Option<SocketMode>, Option<NsAccess>);

fn plan_loopback(probe: &Probe, policy: &ResolvedPolicy) -> Result<NetworkPlan> {
    let how = match probe.netns {
        NsAccess::None => {
            let why = "no network namespace can be created here (needs CAP_SYS_ADMIN or unprivileged user namespaces)";
            if !policy.degraded.network {
                return Err(Error::unavailable(Dimension::Network, why));
            }
            let (report, mode) = degrade_network(why, "loopback", probe.seccomp_enforces);
            return Ok((report, mode, None));
        }
        NsAccess::Direct => "direct unshare(CLONE_NEWNET)",
        NsAccess::ViaUserns => "unprivileged user namespace",
    };
    if probe.seccomp_enforces {
        let report = DimensionReport::enforced(
            &["netns", "seccomp"],
            format!(
                "a private network namespace ({how}) with only a loopback interface; other socket families are denied by seccomp"
            ),
        );
        Ok((report, Some(SocketMode::Loopback), Some(probe.netns)))
    } else if policy.degraded.network {
        let report = DimensionReport::degraded(
            &["netns"],
            format!(
                "a private network namespace ({how}) with only a loopback interface; other socket families are NOT denied (no seccomp)"
            ),
        );
        Ok((report, None, Some(probe.netns)))
    } else {
        Err(Error::unavailable(
            Dimension::Network,
            "loopback needs seccomp to deny the socket families a network namespace does not cover, and seccomp-bpf is not available or a probe could not install it",
        ))
    }
}

pub(super) fn make(probe: &Probe, policy: &ResolvedPolicy) -> Result<Plan> {
    let (landlock_abi, fs) = plan_fs(probe, policy)?;

    let seccomp_ok = probe.seccomp_enforces;
    let need_seccomp = |why: &str| -> Result<()> {
        if seccomp_ok {
            Ok(())
        } else {
            Err(Error::unavailable(Dimension::Network, why.to_owned()))
        }
    };

    let (network, socket_mode, netns) = match &policy.network {
        NetworkPolicy::Off => {
            match need_seccomp("seccomp-bpf is not available or a probe could not install it") {
                Ok(()) => (
                    DimensionReport::enforced(
                        &["seccomp"],
                        "socket() is limited to AF_UNIX stream sockets (socketpair() also allows seqpacket pairs); connect, bind and listen are denied, so nothing is reachable over the network or by Unix socket path",
                    ),
                    Some(SocketMode::Off),
                    None,
                ),
                Err(e) if policy.degraded.network => {
                    let (report, mode) = degrade_network(&e.to_string(), "off", false);
                    (report, mode, None)
                }
                Err(e) => return Err(e),
            }
        }
        NetworkPolicy::Loopback => plan_loopback(probe, policy)?,
        NetworkPolicy::Allowlist(hosts) => {
            let why = "no OS mechanism here filters by host name; that needs an egress proxy outside hx-sandbox";
            if policy.degraded.network {
                let (report, mode) = degrade_network(
                    why,
                    &format!("allowlist of {} host(s)", hosts.len()),
                    seccomp_ok,
                );
                (report, mode, None)
            } else {
                return Err(Error::unavailable(Dimension::Network, why));
            }
        }
        NetworkPolicy::On => (
            DimensionReport::unrestricted(if seccomp_ok {
                "network unrestricted by request; AF_VSOCK (host bridge) is still denied"
            } else {
                "network unrestricted by request"
            }),
            seccomp_ok.then_some(SocketMode::Open),
            None,
        ),
    };

    let tree = choose_tree(probe, policy)?;
    let pidns = match tree {
        TreeMethod::PidNamespace(how) => Some(how),
        _ => None,
    };
    Ok(Plan {
        landlock_abi,
        socket_mode,
        netns,
        pidns,
        tree,
        fs,
        network,
    })
}

pub(super) fn channel(probe: &Probe, plan: &Plan) -> std::result::Result<(), String> {
    let filtered = plan.socket_mode.is_some();
    let landlocked = plan.landlock_abi.is_some();
    let descends = match plan.tree {
        TreeMethod::PidNamespace(_) => true,
        TreeMethod::Subreaper => plan.landlock_abi.is_some_and(|abi| abi >= 6),
        TreeMethod::Cgroup | TreeMethod::GroupOnly => false,
    };
    let marked = (filtered && probe.own_filters_counted)
        || ((filtered || landlocked) && !probe.own_no_new_privs);
    if descends || marked {
        return Ok(());
    }
    let seccomp = if filtered {
        "this kernel does not count seccomp filters"
    } else {
        "no working seccomp"
    };
    let privileges = if filtered || landlocked {
        "hx already runs with no_new_privs"
    } else {
        "no Landlock"
    };
    Err(format!(
        "a private channel is not opened here, because a process of the program that leaves its parent and its session cannot be told from the plugin: no PID namespace, {seccomp}, and {privileges}"
    ))
}

#[cfg(test)]
mod tests;
