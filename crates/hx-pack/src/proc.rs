use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use crate::error::{Error, Result};

#[derive(Debug)]
pub(crate) struct Output {
    pub success: bool,
    pub stdout: Vec<u8>,
    pub stderr: String,
    pub capped: bool,
}

const PASS_THROUGH: &[&str] = &[
    "PATH",
    "SYSTEMROOT",
    "TMPDIR",
    "TEMP",
    "TMP",
    "HOME",
    "USERPROFILE",
];

pub(crate) fn command(program: &str, args: &[&str], extra_env: &[(&str, &str)]) -> Command {
    let mut c = Command::new(program);
    c.args(args).env_clear();
    for k in PASS_THROUGH {
        if let Some(v) = std::env::var_os(k) {
            c.env(k, v);
        }
    }
    for (k, v) in extra_env {
        c.env(k, v);
    }
    c
}

pub(crate) fn run(mut cmd: Command, timeout: Duration, cap: usize) -> Result<Output> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| Error::GitFailed(format!("cannot start git: {e}")))?;
    let (Some(mut out), Some(mut err)) = (child.stdout.take(), child.stderr.take()) else {
        return Err(Error::GitFailed("no pipes".into()));
    };
    let over_cap = Arc::new(AtomicBool::new(false));
    let flag = Arc::clone(&over_cap);
    let reader = thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = (&mut out).take(cap as u64 + 1).read_to_end(&mut buf);
        if buf.len() > cap {
            flag.store(true, Ordering::Relaxed);
        }
        buf
    });
    let err_reader = thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = (&mut err).take(16 * 1024).read_to_end(&mut buf);
        buf
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) => {}
            Err(e) => return Err(Error::GitFailed(e.to_string())),
        }
        if Instant::now() >= deadline || over_cap.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        thread::sleep(Duration::from_millis(2));
    };
    let stdout = reader.join().unwrap_or_default();
    let stderr = String::from_utf8_lossy(&err_reader.join().unwrap_or_default()).into_owned();
    let capped = stdout.len() > cap;
    match status {
        Some(st) => Ok(Output {
            success: st.success(),
            stdout: truncated(stdout, cap),
            stderr,
            capped,
        }),
        None if capped => Ok(Output {
            success: true,
            stdout: truncated(stdout, cap),
            stderr,
            capped,
        }),
        None => Err(Error::Timeout),
    }
}

fn truncated(mut v: Vec<u8>, cap: usize) -> Vec<u8> {
    v.truncate(cap);
    v
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn a_child_sees_only_the_allowlist_and_what_the_caller_adds() {
        assert!(std::env::var_os("CARGO_MANIFEST_DIR").is_some());
        let out = run(
            command("env", &[], &[("ADDED", "1")]),
            Duration::from_secs(10),
            1 << 20,
        )
        .unwrap();
        let text = String::from_utf8(out.stdout).unwrap();
        let mut names: Vec<&str> = text
            .lines()
            .filter_map(|l| l.split_once('='))
            .map(|(name, _)| name)
            .collect();
        names.retain(|n| !PASS_THROUGH.contains(n));
        assert_eq!(names, ["ADDED"]);
    }

    #[test]
    fn a_child_past_its_time_is_killed_and_reported() {
        let started = Instant::now();
        let err = run(
            command("sleep", &["30"], &[]),
            Duration::from_millis(100),
            10,
        )
        .unwrap_err();
        assert!(matches!(err, Error::Timeout));
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn a_child_that_prints_past_the_cap_is_stopped_and_cut() {
        let out = run(command("yes", &[], &[]), Duration::from_secs(20), 1000).unwrap();
        assert!(out.capped);
        assert_eq!(out.stdout.len(), 1000);
    }
}
