//! One command of a user's own program (Claude Code, `grok`, `agy`), run with a built environment, a timeout and an output cap.

use std::collections::HashMap;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;

use super::NoStart;

/// One command's output, `None` when it did not run, failed to start or took too long: no input, exactly `env`, the temporary
/// folder as its working directory (never a project's); the exit code does not decide, and `stderr` follows standard output.
pub(crate) async fn ask_cli(
    env: &HashMap<String, String>,
    timeout: Duration,
    exe: &Path,
    args: &[&str],
    stderr: bool,
) -> Option<String> {
    run_cli(env, timeout, exe, args, stderr).await.ok()
}

/// [`ask_cli`], saying why a command did not run.
pub(crate) async fn run_cli(
    env: &HashMap<String, String>,
    timeout: Duration,
    exe: &Path,
    args: &[&str],
    stderr: bool,
) -> Result<String, NoStart> {
    run_cli_exit(env, timeout, exe, args, stderr)
        .await
        .map(|(_, text)| text)
}

/// [`run_cli`] with whether the command exited with success: for a CLI whose exit code is its answer (`agy login --status`
/// exits 0 when signed in and 1 when not).
pub(crate) async fn run_cli_exit(
    env: &HashMap<String, String>,
    timeout: Duration,
    exe: &Path,
    args: &[&str],
    stderr: bool,
) -> Result<(bool, String), NoStart> {
    let mut cmd = Command::new(exe);
    cmd.args(args)
        .env_clear()
        .envs(env)
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(if stderr {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .kill_on_drop(true);
    crate::hermes::children::person_cleared_async(&mut cmd);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: tokio's own method, as in `hermes::cli`
    let out = match tokio::time::timeout(timeout, cmd.output()).await {
        Err(_) => {
            tracing::warn!(program = %exe.display(), ?args, "a CLI did not answer in time");
            return Err(NoStart::TimedOut);
        }
        Ok(Err(e)) => {
            tracing::warn!(program = %exe.display(), ?args, error = %e, "a CLI could not be started");
            return Err(NoStart::Refused);
        }
        Ok(Ok(out)) => out,
    };
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    if stderr {
        text.push('\n');
        text.push_str(&String::from_utf8_lossy(&out.stderr));
    }
    Ok((out.status.success(), text.chars().take(64 * 1024).collect()))
}
