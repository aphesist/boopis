use std::path::Path;
use std::time::{Duration, Instant};

use super::super::plan::TreeMethod;
use super::super::prepare_with;
use super::super::probe::{self, NsAccess, Probe};
use super::*;
use crate::error::{Dimension, Error};
use crate::platform::unix::TreeKiller;
use crate::platform::{Child, Launch, LaunchSpec, StdinMode};
use crate::policy::{NetworkPolicy, SandboxPolicy};
use crate::report::{ExitOutcome, Status};

mod orphans;

#[test]
fn mountinfo_fields_are_unescaped() {
    assert_eq!(
        unescape_mountinfo("/sys/fs/cgroup/with\\040space"),
        PathBuf::from("/sys/fs/cgroup/with space")
    );
    assert_eq!(
        unescape_mountinfo("/plain/path"),
        PathBuf::from("/plain/path")
    );
    assert_eq!(unescape_mountinfo("/a\\04"), PathBuf::from("/a\\04"));
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Forced {
    Cgroup,
    Subreaper,
}

impl Forced {
    fn probe(self) -> Option<Probe> {
        let mut p = probe::get().clone();
        p.pidns = NsAccess::None;
        match self {
            Forced::Cgroup if p.cgroup.is_err() => {
                eprintln!("SKIPPED: no usable cgroup here: {:?}", p.cgroup);
                return None;
            }
            Forced::Subreaper => {
                if p.subreaper.is_err() {
                    eprintln!("SKIPPED: no subreaper here: {:?}", p.subreaper);
                    return None;
                }
                p.cgroup = Err("hidden by the test".to_owned());
            }
            Forced::Cgroup => {}
        }
        Some(p)
    }

    fn mechanism(self) -> &'static str {
        match self {
            Forced::Cgroup => "cgroup-kill",
            Forced::Subreaper => "subreaper",
        }
    }
}

struct Run {
    child: Child,
    killer: TreeKiller,
    dir: PathBuf,
    _tmp: tempfile::TempDir,
}

fn policy(dir: &Path) -> SandboxPolicy {
    let mut ro = SandboxPolicy::system_read_paths();
    ro.extend(["/usr", "/bin"].map(PathBuf::from));
    let mut p = SandboxPolicy::new(dir)
        .with_ro(ro)
        .with_rw([dir.to_path_buf()]);
    p.env_set
        .insert("PATH".to_owned(), "/usr/bin:/bin".to_owned());
    p.degraded.fs = true;
    p.degraded.network = true;
    p
}

fn start(forced: Forced, script: impl FnOnce(&Path) -> String) -> Option<Run> {
    let probe = forced.probe()?;
    let tmp = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(tmp.path()).unwrap();
    let resolved = policy(&dir).resolve().unwrap();
    let prepared = prepare_with(&probe, &resolved).unwrap();
    let process = &prepared.enforcement().process;
    assert_eq!(process.status, Status::Enforced, "{process:?}");
    assert!(
        process.mechanisms.contains(&forced.mechanism().to_owned()),
        "{process:?}"
    );
    let args = ["-c".to_owned(), script(&dir)];
    let launch = prepared
        .spawn(LaunchSpec {
            program: Path::new("/bin/sh"),
            args: &args,
            stdin: StdinMode::Null,
            inherit: None,
        })
        .unwrap();
    let Launch::Started(child) = launch else {
        panic!("the shell did not start: {launch:?}");
    };
    let killer = child.killer();
    Some(Run {
        child,
        killer,
        dir,
        _tmp: tmp,
    })
}

fn pid_from(file: &Path) -> i32 {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if let Some(pid) = std::fs::read_to_string(file)
            .ok()
            .and_then(|s| s.trim().parse().ok())
        {
            return pid;
        }
        assert!(
            Instant::now() < deadline,
            "{} never appeared",
            file.display()
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn group_and_session(pid: i32) -> (i32, i32) {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).unwrap();
    let after_comm = stat.rsplit_once(')').unwrap().1;
    let fields: Vec<i32> = after_comm
        .split_whitespace()
        .skip(2)
        .take(2)
        .map(|f| f.parse().unwrap())
        .collect();
    (fields[0], fields[1])
}

fn is_dead(pid: i32) -> bool {
    match std::fs::read_to_string(format!("/proc/{pid}/stat")) {
        Err(_) => true,
        Ok(stat) => stat
            .rsplit_once(')')
            .is_some_and(|(_, rest)| rest.trim_start().starts_with('Z')),
    }
}

fn dies_soon(pid: i32) -> bool {
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        if is_dead(pid) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    false
}

fn escaping(dir: &Path, then: &str) -> String {
    let p = dir.join("gc.pid");
    format!(
        "setsid sh -c 'echo $$ > {p}.tmp; mv {p}.tmp {p}; exec sleep 300' & \
         while [ ! -s {p} ]; do sleep 0.02; done; {then}",
        p = p.display()
    )
}

const BOTH: [Forced; 2] = [Forced::Cgroup, Forced::Subreaper];

#[tokio::test(flavor = "multi_thread")]
async fn a_kill_reaches_a_grandchild_that_called_setsid() {
    for forced in BOTH {
        let Some(mut run) = start(forced, |d| escaping(d, "sleep 300")) else {
            continue;
        };
        let grandchild = pid_from(&run.dir.join("gc.pid"));
        assert!(!is_dead(grandchild), "{forced:?}: it should be running");
        let (pgid, sid) = group_and_session(grandchild);
        assert_eq!(pgid, grandchild, "{forced:?}: its own group");
        assert_eq!(sid, grandchild, "{forced:?}: its own session");
        run.killer.kill();
        let exit = run.child.wait().await.unwrap();
        assert_eq!(exit, ExitOutcome::Signaled { signal: 9 }, "{forced:?}");
        assert!(
            dies_soon(grandchild),
            "{forced:?}: the setsid grandchild survived"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_setsid_grandchild_does_not_outlive_the_leader() {
    for forced in BOTH {
        let Some(mut run) = start(forced, |d| escaping(d, "exit 7")) else {
            continue;
        };
        let grandchild = pid_from(&run.dir.join("gc.pid"));
        let exit = run.child.wait().await.unwrap();
        assert_eq!(exit, ExitOutcome::Exited { code: 7 }, "{forced:?}");
        if forced == Forced::Subreaper {
            assert!(
                is_dead(grandchild),
                "{forced:?}: left running by the supervisor"
            );
        }
        run.killer.kill();
        assert!(
            dies_soon(grandchild),
            "{forced:?}: the setsid grandchild survived"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_polite_stop_reaches_the_program_and_spares_the_supervisor() {
    for forced in BOTH {
        let script = |d: &Path| {
            format!(
                "trap 'exit 5' TERM; : > {r}; while :; do sleep 0.02; done",
                r = d.join("ready").display()
            )
        };
        let Some(mut run) = start(forced, script) else {
            continue;
        };
        pid_free_wait(&run.dir.join("ready"));
        assert!(run.killer.terminate());
        let exit = run.child.wait().await.unwrap();
        assert_eq!(exit, ExitOutcome::Exited { code: 5 }, "{forced:?}");
    }
}

fn pid_free_wait(file: &Path) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !file.exists() {
        assert!(
            Instant::now() < deadline,
            "{} never appeared",
            file.display()
        );
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_double_forked_orphan_is_found_by_the_supervisor() {
    let Some(mut run) = start(Forced::Subreaper, |d| {
        let p = d.join("gc.pid");
        format!(
            "(setsid sh -c 'echo $$ > {p}.tmp; mv {p}.tmp {p}; exec sleep 300' &) ; \
             while [ ! -s {p} ]; do sleep 0.02; done; exit 0",
            p = p.display()
        )
    }) else {
        return;
    };
    let grandchild = pid_from(&run.dir.join("gc.pid"));
    let exit = run.child.wait().await.unwrap();
    assert_eq!(exit, ExitOutcome::Exited { code: 0 });
    assert!(is_dead(grandchild), "the orphan was left running");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_cgroup_is_removed_once_the_child_is_gone() {
    let Some(mut run) = start(Forced::Cgroup, |_| "exit 0".to_owned()) else {
        return;
    };
    let base = probe::get().cgroup.clone().unwrap();
    let ours = |base: &Path| {
        std::fs::read_dir(base)
            .unwrap()
            .flatten()
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with(&format!("{CGROUP_PREFIX}{}-", std::process::id()))
            })
            .count()
    };
    let before = ours(&base);
    assert!(before >= 1, "the run should have a cgroup");
    run.child.wait().await.unwrap();
    run.killer.kill();
    drop(run);
    let deadline = Instant::now() + Duration::from_secs(5);
    while ours(&base) >= before && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(ours(&base) < before, "the cgroup directory was left behind");
}

#[test]
fn with_no_mechanism_the_process_dimension_is_unavailable_unless_degraded() {
    let mut probe = probe::get().clone();
    probe.pidns = NsAccess::None;
    probe.cgroup = Err("none here".to_owned());
    probe.subreaper = Err("none here either".to_owned());
    let dir = tempfile::tempdir().unwrap();
    let work = std::fs::canonicalize(dir.path()).unwrap();
    let mut policy = policy(&work);
    let resolved = policy.resolve().unwrap();
    let err = prepare_with(&probe, &resolved).err().unwrap();
    assert!(
        matches!(
            err,
            Error::Unavailable {
                dimension: Dimension::Process,
                ..
            }
        ),
        "{err}"
    );
    policy.degraded.process = true;
    let prepared = prepare_with(&probe, &policy.resolve().unwrap()).unwrap();
    let report = &prepared.enforcement().process;
    assert_eq!(report.status, Status::Degraded);
    assert!(
        !report
            .mechanisms
            .iter()
            .any(|m| ["pid-namespace", "cgroup-kill", "subreaper"].contains(&m.as_str())),
        "{report:?}"
    );
    assert!(
        report.detail.as_deref().unwrap().contains("NOT ENFORCED"),
        "{report:?}"
    );
    assert_eq!(prepared.tree, TreeMethod::GroupOnly);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_kill_reaches_the_tree_of_a_stopped_supervisor() {
    let Some(mut run) = start(Forced::Subreaper, |d| escaping(d, "sleep 300")) else {
        return;
    };
    let grandchild = pid_from(&run.dir.join("gc.pid"));
    let supervisor = libc::pid_t::try_from(run.child.pid()).unwrap();
    assert!(unix_sys::kill_pid(supervisor, libc::SIGSTOP));
    run.killer.kill();
    assert!(dies_soon(grandchild), "the stopped supervisor never saw it");
    run.child.wait().await.unwrap();
}

#[test]
fn a_sweep_ends_only_the_cgroups_whose_creator_is_gone() {
    let base = tempfile::tempdir().unwrap();
    let alive = base
        .path()
        .join(format!("{CGROUP_PREFIX}{}-a", std::process::id()));
    let gone = base.path().join(format!("{CGROUP_PREFIX}{}-b", i32::MAX));
    let foreign = base.path().join(format!("other-{}-c", i32::MAX));
    for dir in [&alive, &gone, &foreign] {
        std::fs::create_dir(dir).unwrap();
    }
    sweep_stale(base.path());
    assert!(gone.join("cgroup.kill").exists());
    assert!(!alive.join("cgroup.kill").exists());
    assert!(!foreign.join("cgroup.kill").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_loopback_report_names_seccomp_only_when_the_child_runs_under_it() {
    let host = probe::get();
    if host.netns == NsAccess::None || !host.seccomp_enforces {
        eprintln!("SKIPPED: no network namespace or no seccomp here");
        return;
    }
    for seccomp in [true, false] {
        let probe = Probe {
            seccomp_enforces: seccomp,
            ..host.clone()
        };
        let tmp = tempfile::tempdir().unwrap();
        let dir = std::fs::canonicalize(tmp.path()).unwrap();
        let mut policy = policy(&dir).with_ro([PathBuf::from("/usr"), PathBuf::from("/proc")]);
        policy.network = NetworkPolicy::Loopback;
        let prepared = prepare_with(&probe, &policy.resolve().unwrap()).unwrap();
        let network = prepared.enforcement().network.clone();
        let out = dir.join("status");
        let args = [
            "-c".to_owned(),
            format!("cat /proc/self/status > {}", out.display()),
        ];
        let launch = prepared
            .spawn(LaunchSpec {
                program: Path::new("/bin/sh"),
                args: &args,
                stdin: StdinMode::Null,
                inherit: None,
            })
            .unwrap();
        let Launch::Started(mut child) = launch else {
            panic!("the shell did not start: {launch:?}");
        };
        assert_eq!(child.wait().await.unwrap(), ExitOutcome::Exited { code: 0 });
        let status = std::fs::read_to_string(&out).unwrap();
        let filtered = status
            .lines()
            .any(|l| l.split_whitespace().eq(["Seccomp:", "2"]));
        assert_eq!(filtered, seccomp, "{status}");
        assert_eq!(
            network.mechanisms.contains(&"seccomp".to_owned()),
            filtered,
            "{network:?}"
        );
    }
}
