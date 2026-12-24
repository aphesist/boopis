#![allow(dead_code, reason = "each test file uses a different subset")]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a failing unwrap is a failing test"
)]

use std::path::{Path, PathBuf};

use hx_sandbox::{ExitOutcome, RunResult, SandboxPolicy};

pub struct World {
    pub _tmp: tempfile::TempDir,
    pub work: PathBuf,
    pub scratch: PathBuf,
    pub outside: PathBuf,
}

impl World {
    pub fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(tmp.path()).unwrap();
        let (work, scratch, outside) = (
            root.join("work"),
            root.join("scratch"),
            root.join("outside"),
        );
        for dir in [&work, &scratch, &outside] {
            std::fs::create_dir(dir).unwrap();
        }
        std::fs::write(work.join("source.txt"), "workspace file").unwrap();
        std::fs::write(outside.join("secret.txt"), "top secret").unwrap();
        Self {
            _tmp: tmp,
            work,
            scratch,
            outside,
        }
    }

    pub fn policy(&self) -> SandboxPolicy {
        let mut ro = SandboxPolicy::system_read_paths();
        ro.push(probe_path().parent().unwrap().to_path_buf());
        ro.push(self.work.clone());
        let mut p = SandboxPolicy::new(&self.work)
            .with_ro(ro)
            .with_rw([self.scratch.clone()]);
        p.timeout_ms = 30_000;
        p.env_set
            .insert("PATH".to_owned(), "/usr/bin:/bin".to_owned());
        p
    }
}

pub fn probe_path() -> PathBuf {
    let exe = std::env::current_exe().unwrap();
    let p = exe
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("examples")
        .join("probe");
    assert!(
        p.exists(),
        "{} is missing; run `cargo build -p hx-sandbox --examples` first",
        p.display()
    );
    p
}

pub fn probe(args: &[&str]) -> Vec<String> {
    std::iter::once(probe_path().to_string_lossy().into_owned())
        .chain(args.iter().map(|a| (*a).to_owned()))
        .collect()
}

pub fn argv(args: &[&str]) -> Vec<String> {
    args.iter().map(|a| (*a).to_owned()).collect()
}

pub fn code(r: &RunResult) -> Option<i32> {
    match r.exit {
        ExitOutcome::Exited { code } => Some(code),
        _ => None,
    }
}

pub fn is_dead(pid: u32) -> bool {
    (0..60).any(|_| {
        let dead = is_dead_now(pid);
        if !dead {
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        dead
    })
}

#[cfg(target_os = "linux")]
fn is_dead_now(pid: u32) -> bool {
    match std::fs::read_to_string(format!("/proc/{pid}/stat")) {
        Err(_) => true,
        Ok(stat) => stat
            .rsplit_once(')')
            .is_some_and(|(_, rest)| rest.trim_start().starts_with('Z')),
    }
}

#[cfg(windows)]
fn is_dead_now(pid: u32) -> bool {
    std::process::Command::new("tasklist")
        .args(["/FI", &format!("PID eq {pid}"), "/NH"])
        .output()
        .is_ok_and(|o| !String::from_utf8_lossy(&o.stdout).contains(&pid.to_string()))
}

#[cfg(all(unix, not(target_os = "linux")))]
fn is_dead_now(pid: u32) -> bool {
    std::process::Command::new("/bin/kill")
        .args(["-0", &pid.to_string()])
        .output()
        .is_ok_and(|o| !o.status.success())
}

pub fn beat_files(base: &Path, suffixes: &[&str]) -> Vec<PathBuf> {
    suffixes
        .iter()
        .map(|s| PathBuf::from(format!("{}.{s}", base.display())))
        .collect()
}

pub fn all_started(files: &[PathBuf]) -> bool {
    files
        .iter()
        .all(|f| std::fs::read_to_string(f).is_ok_and(|c| !c.is_empty()))
}

pub fn heartbeats_stopped(files: &[PathBuf]) -> bool {
    let snapshot = || {
        files
            .iter()
            .map(|f| std::fs::read_to_string(f).unwrap_or_default())
            .collect::<Vec<_>>()
    };
    (0..10).any(|_| {
        let before = snapshot();
        std::thread::sleep(std::time::Duration::from_millis(250));
        before == snapshot()
    })
}

#[allow(dead_code)]
pub fn read_pids(path: &Path) -> Vec<u32> {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.trim().parse().ok())
        .collect()
}

pub fn fs_available() -> bool {
    let caps = hx_sandbox::capabilities();
    if !caps.fs.available {
        eprintln!(
            "SKIPPED: filesystem confinement unavailable here: {}",
            caps.fs.detail
        );
    }
    caps.fs.available
}
