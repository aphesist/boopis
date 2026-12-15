//! One writer of the bots' engine settings at a time across every boopis process (the app and its `team apply`), held on
//! `<root>/boopis/bots.lock`: `plugins enable` refuses when any live profile's `config.yaml` changed meanwhile.

use std::fs::{File, OpenOptions, TryLockError};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use crate::error::{Error, Result};

/// How long a caller waits for another process's work on the bots before it is refused as busy.
pub const WAIT: Duration = Duration::from_mins(5);

/// How often a waiting caller tries again.
const POLL: Duration = Duration::from_millis(100);

/// The lock file of the engine root `root`.
#[must_use]
pub(crate) fn path(root: &Path) -> PathBuf {
    root.join("boopis").join("bots.lock")
}

/// The house's lock, held until it is dropped.
#[derive(Debug)]
pub(crate) struct Held {
    _file: File,
}

/// Take the house's lock of `root`, waiting up to `wait`; `hx.bots.busy` when another process held it all that time.
pub(crate) async fn take(root: &Path, wait: Duration) -> Result<Held> {
    let at = path(root);
    let io = |e: std::io::Error| Error::Io(format!("{}: {e}", at.display()));
    if let Some(dir) = at.parent() {
        std::fs::create_dir_all(dir).map_err(io)?;
    }
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(&at)
        .map_err(io)?;
    let began = Instant::now();
    let mut said = false;
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(Held { _file: file }),
            Err(TryLockError::Error(e)) => return Err(io(e)),
            Err(TryLockError::WouldBlock) if began.elapsed() >= wait => {
                tracing::warn!(
                    waited_ms = began.elapsed().as_millis(),
                    "another boopis process kept the bots busy"
                );
                return Err(Error::Bots(
                    "hx.bots.busy",
                    "another boopis process is setting up bots".to_owned(),
                ));
            }
            Err(TryLockError::WouldBlock) => {
                if !said {
                    said = true;
                    tracing::info!("waiting for another boopis process to finish setting up bots");
                }
                tokio::time::sleep(POLL).await;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_second_holder_waits_and_is_refused_as_busy_after_the_wait() {
        let tmp = tempfile::tempdir().unwrap();
        let first = take(tmp.path(), WAIT).await.unwrap();
        let busy = take(tmp.path(), Duration::from_millis(250))
            .await
            .unwrap_err();
        assert_eq!(busy.code(), "hx.bots.busy");
        drop(first);
        take(tmp.path(), Duration::ZERO).await.unwrap();
    }

    #[tokio::test]
    async fn a_waiting_holder_gets_the_lock_when_the_first_lets_go() {
        let tmp = tempfile::tempdir().unwrap();
        let first = take(tmp.path(), WAIT).await.unwrap();
        let root = tmp.path().to_path_buf();
        let second = tokio::spawn(async move { take(&root, WAIT).await.map(|_| Instant::now()) });
        tokio::time::sleep(Duration::from_millis(300)).await;
        let freed = Instant::now();
        drop(first);
        let got = second.await.unwrap().unwrap();
        assert!(
            got >= freed,
            "the second took the lock before the first let go"
        );
    }
}
