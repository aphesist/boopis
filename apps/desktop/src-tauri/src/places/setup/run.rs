//! The `ssh` of a setup, behind a trait so the tests run without a server. The real one writes the session's input, reads the
//! standard output line by line, and keeps the end of the standard error.

use std::time::Duration;

use async_trait::async_trait;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

/// The longest standard-output line read (a longer one is dropped whole) and the most standard output read in all: what
/// a server prints is bounded here, since the server is not trusted.
pub const MAX_LINE: usize = 8 * 1024;
/// The most standard output taken from one run.
pub const MAX_TOTAL: usize = 1024 * 1024;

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

    /// Run `ssh` with `args` and give back its whole standard output (at most `max` bytes; more is an error): a file's bytes.
    async fn fetch(
        &self,
        _args: &[String],
        _wait: Duration,
        _max: usize,
    ) -> Result<Vec<u8>, String> {
        Err("This computer cannot fetch files.".to_owned())
    }
}

/// The end of standard error kept (the rest is dropped as it is read).
const KEEP: usize = 2048;

/// OpenSSH on this computer.
#[derive(Debug, Default, Clone, Copy)]
pub struct OpenSsh;

#[async_trait]
impl Remote for OpenSsh {
    async fn fetch(&self, args: &[String], wait: Duration, max: usize) -> Result<Vec<u8>, String> {
        fetch_ssh(args, wait, max).await
    }

    async fn run(
        &self,
        args: &[String],
        input: &[u8],
        wait: Duration,
        on_line: OnLine<'_>,
    ) -> Result<Exit, String> {
        let mut child =
            crate::hermes::children::person_async(&mut tokio::process::Command::new("ssh"))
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
                bounded_lines(BufReader::new(stdout), MAX_LINE, MAX_TOTAL, on_line).await;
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

async fn fetch_ssh(args: &[String], wait: Duration, max: usize) -> Result<Vec<u8>, String> {
    let mut child = crate::hermes::children::person_async(&mut tokio::process::Command::new("ssh"))
        .args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "This computer has no ssh.".to_owned())?;
    let mut out = child.stdout.take().ok_or("no output")?;
    let read = async {
        let mut bytes = Vec::new();
        let mut chunk = vec![0u8; 64 * 1024];
        loop {
            let n = out.read(&mut chunk).await.map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            if bytes.len() + n > max {
                return Err("The file is too big to bring.".to_owned());
            }
            bytes.extend_from_slice(&chunk[..n]);
        }
        let status = child.wait().await.map_err(|e| e.to_string())?;
        if status.success() {
            Ok(bytes)
        } else {
            Err("The server could not give the file.".to_owned())
        }
    };
    tokio::time::timeout(wait, read)
        .await
        .map_err(|_| "The server did not answer.".to_owned())?
}

/// Give `on_line` each line of `input` of at most `max_line` bytes; a longer line is dropped whole, and nothing is read
/// past `max_total` bytes (the rest of the stream is drained unread so the program is never blocked on it).
pub async fn bounded_lines<R: tokio::io::AsyncBufRead + Unpin>(
    mut input: R,
    max_line: usize,
    max_total: usize,
    on_line: OnLine<'_>,
) {
    let (mut line, mut total, mut dropping) = (Vec::new(), 0usize, false);
    loop {
        let Ok(chunk) = input.fill_buf().await else {
            return;
        };
        if chunk.is_empty() {
            break;
        }
        let n = chunk.len();
        let mut used = 0;
        while used < n {
            if total >= max_total {
                input.consume(n);
                drain(&mut input).await;
                return;
            }
            let rest = &chunk[used..];
            let end = rest.iter().position(|b| *b == b'\n');
            let take = end.map_or(rest.len(), |e| e + 1).min(max_total - total);
            let piece = &rest[..take];
            total += take;
            used += take;
            if !dropping {
                let body = piece.strip_suffix(b"\n").unwrap_or(piece);
                if line.len() + body.len() > max_line {
                    dropping = true;
                    line.clear();
                } else {
                    line.extend_from_slice(body);
                }
            }
            if piece.ends_with(b"\n") {
                if !dropping {
                    on_line(&String::from_utf8_lossy(&line));
                }
                line.clear();
                dropping = false;
            }
        }
        input.consume(n);
    }
    if !dropping && !line.is_empty() {
        on_line(&String::from_utf8_lossy(&line));
    }
}

async fn drain<R: tokio::io::AsyncBufRead + Unpin>(input: &mut R) {
    while let Ok(chunk) = input.fill_buf().await {
        let n = chunk.len();
        if n == 0 {
            return;
        }
        input.consume(n);
    }
}
