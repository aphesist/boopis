//! The container runtime a container place needs: `docker`, else `podman`, on this computer and answering (the order the
//! engine's own `find_docker` uses), and the one image fetch the setup watch counts.

use std::time::Duration;

use async_trait::async_trait;
use serde_json::{Value, json};
use tokio::io::AsyncBufReadExt;

const ANSWER_WAIT: Duration = Duration::from_secs(8);
const PULL_WAIT: Duration = Duration::from_mins(30);

/// A container runtime that answered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Runtime {
    /// `Docker` or `Podman`.
    pub name: String,
    /// Its program.
    pub program: String,
}

/// What is being fetched, for the setup watch: `{label, done, total}`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Watch {
    /// Layers fetched.
    pub done: u64,
    /// Layers in all, once the runtime said.
    pub total: Option<u64>,
    /// It ended well.
    pub finished: bool,
    /// It stopped, in one short line.
    pub failed: Option<String>,
}

impl Watch {
    /// A fetch that just started.
    #[must_use]
    pub fn start() -> Self {
        Self::default()
    }

    /// `{label, done, total}`.
    #[must_use]
    pub fn view(&self) -> Value {
        let label = self
            .failed
            .clone()
            .unwrap_or_else(|| "Downloading the bots' container".to_owned());
        json!({"label": label, "done": self.done, "total": self.total})
    }
}

/// What a container place asks of the runtime.
#[async_trait]
pub trait Containers: Send + Sync {
    /// The runtime, when one is installed and answers.
    async fn runtime(&self) -> Option<Runtime>;
    /// Whether `image` is here.
    async fn has_image(&self, rt: &Runtime, image: &str) -> bool;
    /// Fetch `image`, telling `progress` the layers done and in all.
    async fn pull(
        &self,
        rt: &Runtime,
        image: &str,
        progress: &(dyn Fn(u64, Option<u64>) + Send + Sync),
    ) -> Result<(), String>;
}

/// Count a pull's layers from its lines: Docker prints `<layer>: Pulling fs layer` for each one, then `Pull complete` or
/// `Already exists`; Podman prints `Copying blob <digest>` and says nothing per layer after.
#[derive(Debug, Default)]
pub struct Layers {
    seen: std::collections::BTreeSet<String>,
    done: std::collections::BTreeSet<String>,
}

impl Layers {
    /// Read one line; `(done, total)` after it.
    pub fn line(&mut self, line: &str) -> (u64, Option<u64>) {
        let line = line.trim();
        if let Some((id, what)) = line.split_once(": ") {
            let id = id.trim().to_owned();
            if what.starts_with("Pulling fs layer") || what.starts_with("Waiting") {
                self.seen.insert(id);
            } else if what.starts_with("Pull complete") || what.starts_with("Already exists") {
                self.seen.insert(id.clone());
                self.done.insert(id);
            }
        } else if let Some(blob) = line.strip_prefix("Copying blob ") {
            let id = blob
                .split_whitespace()
                .next()
                .unwrap_or_default()
                .to_owned();
            self.seen.insert(id);
        }
        let total = u64::try_from(self.seen.len()).unwrap_or(u64::MAX);
        let done = u64::try_from(self.done.len()).unwrap_or(u64::MAX);
        (done, (total > 0).then_some(total))
    }
}

/// `docker` or `podman` on this computer.
#[derive(Debug, Default, Clone, Copy)]
pub struct System;

async fn status(program: &str, args: &[&str]) -> bool {
    let mut cmd = tokio::process::Command::new(program);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    matches!(tokio::time::timeout(ANSWER_WAIT, cmd.status()).await, Ok(Ok(s)) if s.success())
}

fn on_path(program: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|paths| {
        std::env::split_paths(&paths).any(|d| {
            let p = d.join(program);
            p.is_file() || p.with_extension("exe").is_file()
        })
    })
}

#[async_trait]
impl Containers for System {
    async fn runtime(&self) -> Option<Runtime> {
        for (program, name) in [("docker", "Docker"), ("podman", "Podman")] {
            if on_path(program) {
                // the engine takes the first one on PATH, so a docker that does not answer is not passed over for podman
                return status(program, &["version"]).await.then(|| Runtime {
                    name: name.to_owned(),
                    program: program.to_owned(),
                });
            }
        }
        None
    }

    async fn has_image(&self, rt: &Runtime, image: &str) -> bool {
        status(&rt.program, &["image", "inspect", image]).await
    }

    async fn pull(
        &self,
        rt: &Runtime,
        image: &str,
        progress: &(dyn Fn(u64, Option<u64>) + Send + Sync),
    ) -> Result<(), String> {
        let mut child = tokio::process::Command::new(&rt.program)
            .args(["pull", image])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| e.to_string())?;
        let mut layers = Layers::default();
        let read = async {
            let (Some(out), Some(err)) = (child.stdout.take(), child.stderr.take()) else {
                return;
            };
            let mut out = tokio::io::BufReader::new(out).lines();
            let mut err = tokio::io::BufReader::new(err).lines();
            loop {
                let line = tokio::select! {
                    l = out.next_line() => l,
                    l = err.next_line() => l,
                };
                match line {
                    Ok(Some(l)) => {
                        let (done, total) = layers.line(&l);
                        progress(done, total);
                    }
                    _ => break,
                }
            }
        };
        if tokio::time::timeout(PULL_WAIT, read).await.is_err() {
            return Err("the pull timed out".to_owned());
        }
        let status = child.wait().await.map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("{} pull exited with {status}", rt.program))
        }
    }
}
