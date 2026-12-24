#[cfg(unix)]
pub(crate) use unix::{Channel, open};

#[cfg(not(unix))]
pub(crate) use other::{Channel, open};

#[cfg(unix)]
mod unix {
    use std::fs::File;
    use std::os::fd::{AsRawFd, OwnedFd};
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
    use std::path::{Path, PathBuf};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::Duration;

    use tokio::net::UnixStream;
    use tokio::task::JoinHandle;
    use tokio::time::Instant;

    use crate::error::{Error, Result};
    use crate::wire::{ChannelInfo, ChannelRequest, DEFAULT_CHANNEL_ACCEPT_MS};

    pub(crate) struct Channel {
        pub info: ChannelInfo,
        child_end: Option<OwnedFd>,
        dir: PathBuf,
        owns_dir: bool,
        child_pid: Arc<AtomicU32>,
        bridge: JoinHandle<()>,
    }

    impl Drop for Channel {
        fn drop(&mut self) {
            self.bridge.abort();
            let _ = std::fs::remove_file(&self.info.path);
            if self.owns_dir {
                let _ = std::fs::remove_dir(&self.dir);
            }
        }
    }

    impl Channel {
        #[allow(
            clippy::expect_used,
            reason = "called exactly once by the handler, right after open"
        )]
        pub(crate) fn take_child_end(&mut self) -> OwnedFd {
            self.child_end
                .take()
                .expect("the child's end is taken once")
        }

        pub(crate) fn set_child_pid(&self, pid: u32) {
            self.child_pid.store(pid, Ordering::SeqCst);
        }
    }

    #[cfg(any(target_os = "linux", test))]
    const MAX_PARENTS: usize = 64;

    struct CheckedDir {
        _handle: File,
        identity: (u64, u64),
    }

    fn check_dir(dir: &Path) -> Result<CheckedDir> {
        match std::fs::symlink_metadata(dir) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err(Error::invalid(format!(
                    "channel directory {} is a symbolic link; give the real directory",
                    dir.display()
                )));
            }
            Ok(meta) if !meta.is_dir() => {
                return Err(Error::invalid(format!(
                    "channel path {} is not a directory",
                    dir.display()
                )));
            }
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                std::fs::DirBuilder::new()
                    .mode(0o700)
                    .recursive(true)
                    .create(dir)?;
                std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
            }
            Err(e) => return Err(e.into()),
        }
        let handle = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC)
            .open(dir)
            .map_err(|e| {
                Error::invalid(format!(
                    "channel directory {} cannot be opened as a plain directory: {e}",
                    dir.display()
                ))
            })?;
        let meta = handle.metadata()?;
        if meta.uid() != crate::platform::current_uid() {
            return Err(Error::invalid(format!(
                "channel directory {} is owned by uid {}, not by the current user; a directory \
                 someone else owns lets them replace the socket",
                dir.display(),
                meta.uid()
            )));
        }
        let mode = meta.permissions().mode();
        if mode & 0o077 != 0 || mode & 0o700 != 0o700 {
            return Err(Error::invalid(format!(
                "channel directory {} must have mode 0700 (it is {:04o})",
                dir.display(),
                mode & 0o7777
            )));
        }
        Ok(CheckedDir {
            identity: (meta.dev(), meta.ino()),
            _handle: handle,
        })
    }

    fn vet(stream: &UnixStream, child_pid: &AtomicU32) -> std::result::Result<(), String> {
        let cred = stream
            .peer_cred()
            .map_err(|e| format!("no credentials: {e}"))?;
        if cred.uid() != crate::platform::current_uid() {
            return Err(format!("a different user (uid {}) connected", cred.uid()));
        }
        #[cfg(target_os = "linux")]
        {
            let child = child_pid.load(Ordering::SeqCst);
            let peer = cred.pid().filter(|p| *p > 0);
            match (peer, child) {
                (_, 0) => return Err("it connected before the child was started".to_owned()),
                (None, _) => return Err("its process id is not readable".to_owned()),
                (Some(peer), child) => {
                    outside_tree(peer, child, proc_relations)?;
                    let status = |of: String| {
                        std::fs::read(format!("/proc/{of}/status"))
                            .map_err(|e| format!("the status of process {of} cannot be read: {e}"))
                    };
                    no_more_confined(&status(peer.to_string())?, &status("self".to_owned())?)
                        .map_err(|why| format!("process {peer} {why}"))?;
                }
            }
        }
        #[cfg(not(target_os = "linux"))]
        let _ = child_pid;
        Ok(())
    }

    #[cfg(any(target_os = "linux", test))]
    pub(super) fn outside_tree(
        peer: i32,
        child: u32,
        relations: impl Fn(i32) -> Option<(i32, i32)>,
    ) -> std::result::Result<(), String> {
        let child = i32::try_from(child)
            .map_err(|_| format!("the program's process id {child} is not one"))?;
        let mut at = peer;
        for _ in 0..MAX_PARENTS {
            let Some((parent, session)) = relations(at) else {
                return Err(format!(
                    "the parents of process {peer} cannot be read (stopped at {at})"
                ));
            };
            if at == child || parent == child || session == child {
                return Err(format!(
                    "process {peer} belongs to the sandboxed program's tree (pid {child})"
                ));
            }
            if parent <= 1 {
                return Ok(());
            }
            at = parent;
        }
        Err(format!(
            "process {peer} has more than {MAX_PARENTS} parents"
        ))
    }

    #[cfg(any(target_os = "linux", test))]
    fn no_more_confined(peer: &[u8], own: &[u8]) -> std::result::Result<(), String> {
        let field = |status: &[u8], name: &str| -> Option<u32> {
            let line = status
                .split(|b| *b == b'\n')
                .find_map(|line| line.strip_prefix(name.as_bytes()))?;
            std::str::from_utf8(line).ok()?.trim().parse().ok()
        };
        for name in ["NoNewPrivs:", "Seccomp:", "Seccomp_filters:"] {
            match (field(peer, name), field(own, name)) {
                (None, None) => {}
                (Some(theirs), Some(ours)) if theirs <= ours => {}
                (Some(_), Some(_)) => {
                    return Err(format!(
                        "is under a confinement hx is not under ({name} is higher), as a sandboxed program is"
                    ));
                }
                _ => return Err(format!("has a status whose {name} line cannot be read")),
            }
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    fn proc_relations(pid: i32) -> Option<(i32, i32)> {
        parse_relations(&std::fs::read(format!("/proc/{pid}/stat")).ok()?)
    }

    #[cfg(any(target_os = "linux", test))]
    fn parse_relations(stat: &[u8]) -> Option<(i32, i32)> {
        let name_end = stat.iter().rposition(|b| *b == b')')?;
        let rest = std::str::from_utf8(&stat[name_end + 1..]).ok()?;
        let mut fields = rest.strip_suffix('\n')?.split_ascii_whitespace().skip(1);
        let mut number =
            |skip| -> Option<i32> { fields.nth(skip)?.parse().ok().filter(|n| *n >= 0) };
        Some((number(0)?, number(1)?))
    }

    pub(crate) fn open(request: &ChannelRequest) -> Result<Channel> {
        let (dir, owns_dir) = match &request.dir {
            Some(dir) => (dir.clone(), false),
            None => (
                std::env::temp_dir().join(format!("hx-sandbox-{}", uuid::Uuid::now_v7())),
                true,
            ),
        };
        let checked = check_dir(&dir)?;
        let (host_end, child_end) = std::os::unix::net::UnixStream::pair()?;
        host_end.set_nonblocking(true)?;
        let host_end = tokio::net::UnixStream::from_std(host_end)?;
        let socket = dir.join("channel.sock");
        let listener = tokio::net::UnixListener::bind(&socket)?;
        // HAZARD: the name can be swapped between the check and the bind, so device and inode are compared again.
        let same =
            std::fs::symlink_metadata(&dir).is_ok_and(|m| (m.dev(), m.ino()) == checked.identity);
        if !same {
            drop(listener);
            return Err(Error::invalid(format!(
                "channel directory {} was replaced while the channel was being opened",
                dir.display()
            )));
        }
        std::fs::set_permissions(&socket, std::fs::Permissions::from_mode(0o600))?;

        let accept_for = Duration::from_millis(
            request
                .accept_timeout_ms
                .unwrap_or(DEFAULT_CHANNEL_ACCEPT_MS),
        );
        let child_pid = Arc::new(AtomicU32::new(0));
        let socket_for_task = socket.clone();
        let pid_for_task = child_pid.clone();
        let bridge = tokio::spawn(async move {
            let mut host_end = host_end;
            let deadline = Instant::now() + accept_for;
            let mut plugin = loop {
                let left = deadline.saturating_duration_since(Instant::now());
                let Ok(Ok((stream, _))) = tokio::time::timeout(left, listener.accept()).await
                else {
                    drop(listener);
                    let _ = std::fs::remove_file(&socket_for_task);
                    return;
                };
                match vet(&stream, &pid_for_task) {
                    Ok(()) => break stream,
                    Err(why) => {
                        tracing::warn!("a connection to a sandbox channel was refused: {why}");
                    }
                }
            };
            drop(listener);
            let _ = std::fs::remove_file(&socket_for_task);
            let _ = tokio::io::copy_bidirectional(&mut plugin, &mut host_end).await;
        });

        let info = ChannelInfo {
            kind: "unix_socket".to_owned(),
            path: socket.to_string_lossy().into_owned(),
            env: request.env.clone(),
            fd: child_end.as_raw_fd(),
        };
        Ok(Channel {
            info,
            child_end: Some(child_end.into()),
            dir,
            owns_dir,
            child_pid,
            bridge,
        })
    }

    #[cfg(test)]
    mod tests;
}

#[cfg(not(unix))]
mod other {
    use crate::error::{Error, Result};
    use crate::platform::InheritedHandle;
    use crate::wire::{ChannelInfo, ChannelRequest};

    pub(crate) struct Channel {
        pub info: ChannelInfo,
    }

    #[allow(
        clippy::unused_self,
        reason = "keeps the signatures of the Unix channel, which the handler calls"
    )]
    impl Channel {
        pub(crate) fn take_child_end(&mut self) -> InheritedHandle {
            unreachable!("channel::open never succeeds on this platform")
        }

        pub(crate) fn set_child_pid(&self, _pid: u32) {}
    }

    pub(crate) fn open(_request: &ChannelRequest) -> Result<Channel> {
        Err(Error::invalid(
            "sandbox channels are not implemented on this platform yet (the library can still pass one handle with SpawnOptions::with_inherit)",
        ))
    }
}
