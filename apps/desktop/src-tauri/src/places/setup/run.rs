//! The `ssh` of a setup, behind a trait so the tests run without a server. The real one writes the session's input, reads the
//! standard output line by line, and keeps the end of the standard error.

use std::time::Duration;

use async_trait::async_trait;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

/// How a command ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Exit {
    /// The exit status (`None`: killed by a signal).
    pub code: Option<i32>,
    /// The end of standard error.
    pub stderr: String,
}

/// One line of standard output.
pub type OnLine<'a> = &'a (dyn Fn(&str) + Send + Sync);

/// What a setup asks of `ssh`.
#[async_trait]
pub trait Remote: Send + Sync {
    /// Run `ssh` with `args`, write `input` on its standard input and close it, and give each line of standard output to
    /// `on_line`. `Err` is one short line for a program that would not run or that ran too long.
    async fn run(
        &self,
        args: &[String],
        input: &[u8],
        wait: Duration,
        on_line: OnLine<'_>,
    ) -> Result<Exit, String>;
}

/// The end of standard error kept (the rest is dropped as it is read).
const KEEP: usize = 2048;

/// OpenSSH on this computer.
#[derive(Debug, Default, Clone, Copy)]
pub struct OpenSsh;

#[async_trait]
impl Remote for OpenSsh {
    async fn run(
        &self,
        args: &[String],
        input: &[u8],
        wait: Duration,
        on_line: OnLine<'_>,
    ) -> Result<Exit, String> {
        let mut child = tokio::process::Command::new("ssh")
            .args(args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| "This computer has no ssh.".to_owned())?;
        let (mut stdin, stdout, mut stderr) = (
            child.stdin.take().ok_or("no input")?,
            child.stdout.take().ok_or("no output")?,
            child.stderr.take().ok_or("no error output")?,
        );
        let session = async {
            let write = async {
                // the server may end the session before it reads everything; that is its exit status's to say
                let _ = stdin.write_all(input).await;
                let _ = stdin.shutdown().await;
                drop(stdin);
            };
            let read = async {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    on_line(&line);
                }
            };
            let err = async {
                let mut tail = Vec::new();
                let mut chunk = [0u8; 1024];
                while let Ok(n) = stderr.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    tail.extend_from_slice(&chunk[..n]);
                    if tail.len() > KEEP {
                        tail.drain(..tail.len() - KEEP);
                    }
                }
                String::from_utf8_lossy(&tail).into_owned()
            };
            let ((), (), stderr) = tokio::join!(write, read, err);
            (child.wait().await, stderr)
        };
        match tokio::time::timeout(wait, session).await {
            Ok((Ok(status), stderr)) => Ok(Exit {
                code: status.code(),
                stderr,
            }),
            Ok((Err(e), _)) => Err(format!("ssh: {e}")),
            Err(_) => Err("The server did not answer.".to_owned()),
        }
    }
}
