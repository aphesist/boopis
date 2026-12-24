// Derived in part from OpenAI Codex, `codex-rs/linux-sandbox/src/seccomp.rs`
// (Copyright 2025 OpenAI, Apache License 2.0; see NOTICE and LICENSE-APACHE in this crate).
// What was taken: the idea of a deny-list filter over `socket`/`socketpair` domains, the x32
// syscall-number handling on x86_64, and the list of syscalls that bypass socket-family
// rules (io_uring) or the sandbox itself (ptrace, process_vm_*).
// What changed: the filter is built from a mode enum (off / loopback / open) instead of
// Codex's proxy-routing modes; with the network off only `AF_UNIX` stream sockets exist and
// `connect`, `bind` and `listen` are closed; x32 is denied wholesale by a hand-written prefix
// instead of per-syscall aliases; namespace creation (`unshare`, `setns`, `clone` with
// `CLONE_NEW*`) is denied and `clone3` answers `ENOSYS`; the list of always-denied syscalls is
// larger; the code is rewritten around this crate's error and policy types.

use std::collections::BTreeMap;

use seccompiler::{
    BpfProgram, SeccompAction, SeccompCmpArgLen, SeccompCmpOp, SeccompCondition, SeccompFilter,
    SeccompRule, TargetArch,
};

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum SocketMode {
    Off,
    Loopback,
    Open,
}

const ALWAYS_DENIED: &[i64] = &[
    libc::SYS_ptrace,
    libc::SYS_process_vm_readv,
    libc::SYS_process_vm_writev,
    libc::SYS_io_uring_setup,
    libc::SYS_io_uring_enter,
    libc::SYS_io_uring_register,
    libc::SYS_bpf,
    libc::SYS_userfaultfd,
    libc::SYS_perf_event_open,
    libc::SYS_kexec_load,
    libc::SYS_init_module,
    libc::SYS_finit_module,
    libc::SYS_delete_module,
    libc::SYS_reboot,
    libc::SYS_add_key,
    libc::SYS_request_key,
    libc::SYS_keyctl,
    libc::SYS_mount,
    libc::SYS_umount2,
    libc::SYS_pivot_root,
    libc::SYS_swapon,
    libc::SYS_swapoff,
    libc::SYS_unshare,
    libc::SYS_setns,
    libc::SYS_pidfd_getfd,
    libc::SYS_kcmp,
    libc::SYS_open_by_handle_at,
    libc::SYS_fsopen,
    libc::SYS_fsconfig,
    libc::SYS_fsmount,
    libc::SYS_fspick,
    libc::SYS_move_mount,
    libc::SYS_open_tree,
    libc::SYS_mount_setattr,
];

const UNIX_ADDRESSING: &[i64] = &[libc::SYS_connect, libc::SYS_bind, libc::SYS_listen];

const CLONE_NEW_FLAGS: &[u64] = &[
    0x0002_0000,
    0x0200_0000,
    0x0400_0000,
    0x0800_0000,
    0x1000_0000,
    0x2000_0000,
    0x4000_0000,
    0x0000_0080,
];

const SOCK_STREAM: u64 = 1;
const SOCK_SEQPACKET: u64 = 5;
const SOCK_TYPE_MASK: u64 = 0xf;

#[cfg(target_arch = "x86_64")]
// HAZARD: x32 calls carry the native architecture tag, so a filter by syscall number misses them.
const X32_SYSCALL_BIT: u32 = 0x4000_0000;

type Rules = BTreeMap<i64, Vec<SeccompRule>>;

fn cond(arg: u8, op: SeccompCmpOp, value: u64) -> Result<SeccompCondition, String> {
    SeccompCondition::new(arg, SeccompCmpArgLen::Dword, op, value).map_err(|e| e.to_string())
}

fn rule(conds: Vec<SeccompCondition>) -> Result<SeccompRule, String> {
    SeccompRule::new(conds).map_err(|e| e.to_string())
}

fn domain_is_not(domain: i32) -> Result<SeccompRule, String> {
    rule(vec![cond(
        0,
        SeccompCmpOp::Ne,
        u64::from(domain.unsigned_abs()),
    )?])
}

fn deny(map: &mut Rules, nr: i64) {
    map.insert(nr, Vec::new());
}

fn off_rules(allowed: &[u64]) -> Result<Vec<SeccompRule>, String> {
    let mut rules = vec![domain_is_not(libc::AF_UNIX)?];
    for kind in (0..=SOCK_TYPE_MASK).filter(|k| !allowed.contains(k)) {
        rules.push(rule(vec![cond(
            1,
            SeccompCmpOp::MaskedEq(SOCK_TYPE_MASK),
            kind,
        )?])?);
    }
    Ok(rules)
}

fn socket_rules(mode: SocketMode) -> Result<Vec<SeccompRule>, String> {
    match mode {
        SocketMode::Off => off_rules(&[SOCK_STREAM]),
        SocketMode::Loopback => {
            let denied = rule(
                [
                    libc::AF_UNIX,
                    libc::AF_INET,
                    libc::AF_INET6,
                    libc::AF_NETLINK,
                ]
                .into_iter()
                .map(|d| cond(0, SeccompCmpOp::Ne, u64::from(d.unsigned_abs())))
                .collect::<Result<_, _>>()?,
            )?;
            Ok(vec![denied])
        }
        SocketMode::Open => Ok(vec![rule(vec![cond(
            0,
            SeccompCmpOp::Eq,
            u64::from(libc::AF_VSOCK.unsigned_abs()),
        )?])?]),
    }
}

fn clone_rules() -> Result<Vec<SeccompRule>, String> {
    CLONE_NEW_FLAGS
        .iter()
        .map(|flag| rule(vec![cond(0, SeccompCmpOp::MaskedEq(*flag), *flag)?]))
        .collect()
}

fn target_arch() -> Result<TargetArch, String> {
    if cfg!(target_arch = "x86_64") {
        Ok(TargetArch::x86_64)
    } else if cfg!(target_arch = "aarch64") {
        Ok(TargetArch::aarch64)
    } else {
        Err("seccomp filters are built for x86_64 and aarch64 only".to_owned())
    }
}

#[cfg(target_arch = "x86_64")]
fn x32_prefix() -> Vec<seccompiler::sock_filter> {
    use seccompiler::sock_filter;
    const BPF_LD_W_ABS: u16 = 0x20;
    const BPF_ALU_AND_K: u16 = 0x54;
    const BPF_JEQ_K: u16 = 0x15;
    const BPF_RET_K: u16 = 0x06;
    const SECCOMP_RET_ERRNO: u32 = 0x0005_0000;
    let stmt = |code, k| sock_filter {
        code,
        jt: 0,
        jf: 0,
        k,
    };
    vec![
        stmt(BPF_LD_W_ABS, 0),
        stmt(BPF_ALU_AND_K, X32_SYSCALL_BIT),
        sock_filter {
            code: BPF_JEQ_K,
            jt: 1,
            jf: 0,
            k: 0,
        },
        stmt(BPF_RET_K, SECCOMP_RET_ERRNO | libc::EPERM.unsigned_abs()),
    ]
}

#[cfg(not(target_arch = "x86_64"))]
fn x32_prefix() -> Vec<seccompiler::sock_filter> {
    Vec::new()
}

fn main_program(mode: SocketMode, arch: TargetArch) -> Result<BpfProgram, String> {
    let mut map: Rules = BTreeMap::new();
    for nr in ALWAYS_DENIED {
        deny(&mut map, *nr);
    }
    if mode == SocketMode::Off {
        for nr in UNIX_ADDRESSING {
            deny(&mut map, *nr);
        }
    }
    map.insert(libc::SYS_socket, socket_rules(mode)?);
    let pair = socketpair_rules(mode)?;
    if !pair.is_empty() {
        map.insert(libc::SYS_socketpair, pair);
    }
    map.insert(libc::SYS_clone, clone_rules()?);

    let filter = SeccompFilter::new(
        map,
        SeccompAction::Allow,
        SeccompAction::Errno(libc::EPERM.unsigned_abs()),
        arch,
    )
    .map_err(|e| e.to_string())?;
    let compiled: BpfProgram = filter
        .try_into()
        .map_err(|e: seccompiler::BackendError| e.to_string())?;
    let mut program = x32_prefix();
    program.extend(compiled);
    Ok(program)
}

// HAZARD: clone3 passes its flags behind a pointer, which seccomp cannot read, so the call has to look absent.
fn clone3_program(arch: TargetArch) -> Result<BpfProgram, String> {
    let mut map: Rules = BTreeMap::new();
    deny(&mut map, libc::SYS_clone3);
    SeccompFilter::new(
        map,
        SeccompAction::Allow,
        SeccompAction::Errno(libc::ENOSYS.unsigned_abs()),
        arch,
    )
    .map_err(|e| e.to_string())?
    .try_into()
    .map_err(|e: seccompiler::BackendError| e.to_string())
}

// HAZARD: a datagram pair can still send to a path and the kernel makes SOCK_RAW a datagram; a seqpacket pair cannot.
fn socketpair_rules(mode: SocketMode) -> Result<Vec<SeccompRule>, String> {
    match mode {
        SocketMode::Off => off_rules(&[SOCK_STREAM, SOCK_SEQPACKET]),
        SocketMode::Loopback | SocketMode::Open => Ok(Vec::new()),
    }
}

pub(super) fn build(mode: SocketMode) -> Result<Vec<BpfProgram>, String> {
    let arch = target_arch()?;
    Ok(vec![main_program(mode, arch)?, clone3_program(arch)?])
}
