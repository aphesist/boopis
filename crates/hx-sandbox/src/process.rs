use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tokio_util::sync::CancellationToken;

use crate::capture::{CappedReader, Collector, StreamStats, collect};
use crate::error::{Error, Result};
use crate::normalize::ResolvedPolicy;
use crate::platform::{self, BoxRead, BoxWrite, Child, Launch, LaunchSpec, StdinMode, TreeKiller};
use crate::policy::SandboxPolicy;
use crate::report::{Captured, Enforcement, ExitOutcome, RunResult};

pub use crate::platform::InheritedHandle;

pub type ChildReader = BoxRead;
pub type ChildWriter = BoxWrite;

const DRAIN_GRACE: Duration = Duration::from_millis(500);

#[derive(Debug, Default)]
pub struct SpawnOptions {
    pub piped_stdin: bool,
    pub inherit: Option<InheritedHandle>,
    pub(crate) serves_channel: bool,
}

impl SpawnOptions {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn with_piped_stdin(mut self) -> Self {
        self.piped_stdin = true;
        self
    }

    #[must_use]
    pub fn with_inherit(mut self, handle: InheritedHandle) -> Self {
        self.inherit = Some(handle);
        self
    }

    #[must_use]
    pub(crate) fn serving_channel(mut self, end: InheritedHandle) -> Self {
        self.serves_channel = true;
        self.with_inherit(end)
    }
}

#[allow(
    clippy::large_enum_variant,
    reason = "one short-lived value per spawn; boxing would add an allocation for nothing"
)]
enum Begun {
    Started(Child, Enforcement),
    Failed(String, Enforcement),
}

async fn begin(
    argv: &[String],
    policy: &SandboxPolicy,
    stdin: StdinMode,
    inherit: Option<InheritedHandle>,
    serves_channel: bool,
) -> Result<Begun> {
    let Some(argv0) = argv.first() else {
        return Err(Error::invalid("argv is empty"));
    };
    let policy = policy.clone();
    let (resolved, prepared) =
        tokio::task::spawn_blocking(move || -> Result<(ResolvedPolicy, platform::Prepared)> {
            let resolved = policy.resolve()?;
            let prepared = platform::prepare(&resolved)?;
            #[cfg(target_os = "linux")]
            if serves_channel {
                prepared.allow_channel()?;
            }
            #[cfg(not(target_os = "linux"))]
            let _ = serves_channel;
            Ok((resolved, prepared))
        })
        .await
        .map_err(|e| Error::Io(std::io::Error::other(e)))??;

    let enforcement = prepared.enforcement().clone();
    let program = match crate::program::resolve(argv0, &resolved) {
        Ok(p) => p,
        Err(reason) => return Ok(Begun::Failed(reason, enforcement)),
    };
    let launch = prepared.spawn(LaunchSpec {
        program: &program,
        args: &argv[1..],
        stdin,
        inherit,
    })?;
    Ok(match launch {
        Launch::Started(child) => Begun::Started(child, enforcement),
        Launch::Failed(reason) => {
            Begun::Failed(with_hint(reason, &program, &resolved), enforcement)
        }
    })
}

fn with_hint(reason: String, program: &std::path::Path, policy: &ResolvedPolicy) -> String {
    let real = std::fs::canonicalize(program).unwrap_or_else(|_| program.to_path_buf());
    let covered = policy
        .ro
        .iter()
        .chain(&policy.rw)
        .any(|g| real.starts_with(&g.path));
    if covered {
        reason
    } else {
        format!(
            "{reason} (note: {} is not inside ro_paths or rw_paths)",
            program.display()
        )
    }
}

struct TreeGuard(Option<TreeKiller>);

impl TreeGuard {
    fn disarm(&mut self) {
        self.0 = None;
    }
}

impl Drop for TreeGuard {
    fn drop(&mut self) {
        if let Some(killer) = self.0.take() {
            killer.kill();
        }
    }
}

fn millis(since: Instant) -> u64 {
    u64::try_from(since.elapsed().as_millis()).unwrap_or(u64::MAX)
}

pub async fn run(argv: &[String], policy: &SandboxPolicy) -> Result<RunResult> {
    let started = Instant::now();
    let (mut child, enforcement) = match begin(argv, policy, StdinMode::Null, None, false).await? {
        Begun::Failed(reason, enforcement) => {
            return Ok(RunResult {
                exit: ExitOutcome::SpawnFailed { reason },
                stdout: Captured::default(),
                stderr: Captured::default(),
                duration_ms: millis(started),
                enforcement,
            });
        }
        Begun::Started(child, enforcement) => (child, enforcement),
    };
    let killer = child.killer();
    let mut guard = TreeGuard(Some(killer.clone()));
    let (timeout, grace, cap) = (
        Duration::from_millis(policy.timeout_ms),
        Duration::from_millis(policy.kill_grace_ms),
        policy.output_cap_bytes,
    );

    let streams = child.take_streams();
    let (out, err) = (
        Arc::new(Collector::default()),
        Arc::new(Collector::default()),
    );
    let mut readers = tokio::task::JoinSet::new();
    readers.spawn(collect(streams.stdout, out.clone(), cap));
    readers.spawn(collect(streams.stderr, err.clone(), cap));
    drop(streams.stdin);

    let exit = match tokio::time::timeout(timeout, child.wait()).await {
        Ok(status) => status?,
        Err(_elapsed) => {
            let polite = killer.terminate();
            if !polite || tokio::time::timeout(grace, child.wait()).await.is_err() {
                killer.kill();
                child.wait().await?;
            }
            ExitOutcome::TimedOut
        }
    };
    killer.kill();
    guard.disarm();
    let drained = tokio::time::timeout(DRAIN_GRACE.max(grace), async {
        while readers.join_next().await.is_some() {}
    })
    .await;
    if drained.is_err() {
        readers.abort_all();
        tracing::warn!(
            "output pipes stayed open after the process tree was killed; returning partial output"
        );
    }

    Ok(RunResult {
        exit,
        stdout: out.snapshot(cap),
        stderr: err.snapshot(cap),
        duration_ms: millis(started),
        enforcement,
    })
}

#[derive(Clone)]
pub struct KillSwitch(TreeKiller);

impl std::fmt::Debug for KillSwitch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("KillSwitch")
    }
}

impl KillSwitch {
    pub fn kill(&self) {
        self.0.kill();
    }
}

pub struct Handle {
    pid: u32,
    stdin: Option<BoxWrite>,
    stdout: Option<BoxRead>,
    stderr: Option<BoxRead>,
    stdout_stats: StreamStats,
    stderr_stats: StreamStats,
    child: Child,
    killer: TreeKiller,
    enforcement: Enforcement,
    watchdog: CancellationToken,
    timed_out: Arc<AtomicBool>,
    reaped: bool,
}

impl std::fmt::Debug for Handle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Handle")
            .field("pid", &self.pid)
            .field("reaped", &self.reaped)
            .finish_non_exhaustive()
    }
}

pub async fn spawn(
    argv: &[String],
    policy: &SandboxPolicy,
    options: SpawnOptions,
) -> Result<Handle> {
    let stdin = if options.piped_stdin {
        StdinMode::Piped
    } else {
        StdinMode::Null
    };
    let begun = begin(argv, policy, stdin, options.inherit, options.serves_channel);
    let (mut child, enforcement) = match begun.await? {
        Begun::Failed(reason, _) => return Err(Error::Spawn(reason)),
        Begun::Started(child, enforcement) => (child, enforcement),
    };
    let killer = child.killer();
    let streams = child.take_streams();
    let cap = policy.output_cap_bytes;
    let (stdout, stdout_stats) = CappedReader::new(streams.stdout, cap);
    let (stderr, stderr_stats) = CappedReader::new(streams.stderr, cap);

    let watchdog = CancellationToken::new();
    let timed_out = Arc::new(AtomicBool::new(false));
    tokio::spawn(watch(
        killer.clone(),
        watchdog.clone(),
        timed_out.clone(),
        Duration::from_millis(policy.timeout_ms),
        Duration::from_millis(policy.kill_grace_ms),
    ));
    Ok(Handle {
        pid: child.pid(),
        stdin: streams.stdin,
        stdout: Some(Box::new(stdout)),
        stderr: Some(Box::new(stderr)),
        stdout_stats,
        stderr_stats,
        child,
        killer,
        enforcement,
        watchdog,
        timed_out,
        reaped: false,
    })
}

async fn watch(
    killer: TreeKiller,
    done: CancellationToken,
    timed_out: Arc<AtomicBool>,
    timeout: Duration,
    grace: Duration,
) {
    if tokio::time::timeout(timeout, done.cancelled())
        .await
        .is_ok()
    {
        return;
    }
    timed_out.store(true, Ordering::SeqCst);
    let polite = killer.terminate();
    if !polite || tokio::time::timeout(grace, done.cancelled()).await.is_err() {
        killer.kill();
    }
}

impl Handle {
    #[must_use]
    pub fn pid(&self) -> u32 {
        self.pid
    }

    #[must_use]
    pub fn enforcement(&self) -> &Enforcement {
        &self.enforcement
    }

    pub fn take_stdin(&mut self) -> Option<ChildWriter> {
        self.stdin.take()
    }

    pub fn take_stdout(&mut self) -> Option<ChildReader> {
        self.stdout.take()
    }

    pub fn take_stderr(&mut self) -> Option<ChildReader> {
        self.stderr.take()
    }

    #[must_use]
    pub fn stdout_stats(&self) -> StreamStats {
        self.stdout_stats.clone()
    }

    #[must_use]
    pub fn stderr_stats(&self) -> StreamStats {
        self.stderr_stats.clone()
    }

    #[must_use]
    pub fn kill_switch(&self) -> KillSwitch {
        KillSwitch(self.killer.clone())
    }

    pub fn kill(&self) {
        if !self.reaped {
            self.killer.kill();
        }
    }

    pub async fn wait(&mut self) -> Result<ExitOutcome> {
        let exit = self.child.wait().await?;
        if !self.reaped {
            self.killer.kill();
        }
        self.reaped = true;
        self.watchdog.cancel();
        Ok(if self.timed_out.load(Ordering::SeqCst) {
            ExitOutcome::TimedOut
        } else {
            exit
        })
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        self.kill();
        self.watchdog.cancel();
    }
}
