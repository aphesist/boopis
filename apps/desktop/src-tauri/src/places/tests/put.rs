//! The plugin's put, run for real in a shell on this computer (a home folder of its own, a launcher that logs): what the
//! swap leaves when the checksum is wrong, the engine refuses, the session drops, or a run was cut short before.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::places::setup::args;
use crate::places::{Key, Server};

fn server() -> Server {
    Server {
        id: "server-b".into(),
        name: "b".into(),
        host: "h".into(),
        port: 22,
        user: "boopis".into(),
        key: Key::File { path: "/k".into() },
        folder: "~".into(),
        trusted: vec![],
        seen: vec![],
        tested: None,
        set_up: None,
        paired: None,
        unfinished: false,
    }
}

struct Home {
    dir: tempfile::TempDir,
}

impl Home {
    /// A home with the plugin `old` in place and a launcher that does `enable` (a shell line) when told to enable it.
    fn new(old: Option<&str>, enable: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join(".local/bin");
        std::fs::create_dir_all(&bin).unwrap();
        let script = format!(
            "#!/bin/sh\necho \"$*\" >> \"$HOME/calls.log\"\ncase \"$*\" in\n  'plugins enable boopis') {enable} ;;\nesac\n"
        );
        let hermes = bin.join("hermes");
        std::fs::write(&hermes, script).unwrap();
        std::fs::set_permissions(&hermes, std::os::unix::fs::PermissionsExt::from_mode(0o755))
            .unwrap();
        if let Some(old) = old {
            Self::plugin(&dir.path().join(".hermes/plugins/boopis"), old);
        }
        Self { dir }
    }

    fn plugin(at: &Path, marker: &str) {
        std::fs::create_dir_all(at).unwrap();
        std::fs::write(at.join("plugin.yaml"), "name: boopis\n").unwrap();
        std::fs::write(at.join("marker"), marker).unwrap();
    }

    fn plugins(&self) -> PathBuf {
        self.dir.path().join(".hermes/plugins")
    }

    fn marker(&self) -> Option<String> {
        std::fs::read_to_string(self.plugins().join("boopis/marker")).ok()
    }

    fn names(&self) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(self.plugins())
            .map(|d| {
                d.flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default();
        v.sort();
        v
    }

    fn calls(&self) -> String {
        std::fs::read_to_string(self.dir.path().join("calls.log")).unwrap_or_default()
    }

    /// Run the put of `tar` (checked against `sha`) as the server's shell would.
    fn put(&self, tar: &[u8], sha: &str) -> std::process::ExitStatus {
        let cmd = args::put_args(&server(), Path::new("/kh"), sha)
            .pop()
            .unwrap();
        let mut child = Command::new("sh")
            .args(["-c", &cmd])
            .env("HOME", self.dir.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut input = child.stdin.take().unwrap();
        let bytes = tar.to_vec();
        let writer = std::thread::spawn(move || {
            let _ = std::io::Write::write_all(&mut input, &bytes);
        });
        let status = child.wait().unwrap();
        let _ = writer.join();
        status
    }
}

/// A tar holding a plugin whose marker is `marker`.
fn tar_of(marker: &str) -> (Vec<u8>, String) {
    let src = tempfile::tempdir().unwrap();
    Home::plugin(src.path(), marker);
    let out = Command::new("tar")
        .args(["-cf", "-", "-C"])
        .arg(src.path())
        .args(["plugin.yaml", "marker"])
        .output()
        .unwrap();
    let sha = args::sha256(&out.stdout);
    (out.stdout, sha)
}

#[test]
fn a_good_put_swaps_the_plugin_enables_it_sets_the_wait_and_leaves_nothing_else() {
    let h = Home::new(Some("old"), ":");
    let (tar, sha) = tar_of("new");
    assert!(h.put(&tar, &sha).success());
    assert_eq!(h.marker().as_deref(), Some("new"));
    assert_eq!(h.names(), ["boopis"], "no old copy, no half-made one");
    let calls = h.calls();
    assert!(calls.contains("plugins enable boopis"), "{calls}");
    assert!(
        calls.contains("config set approvals.timeout 31536000"),
        "{calls}"
    );
    // and with no plugin there yet
    let first = Home::new(None, ":");
    assert!(first.put(&tar, &sha).success());
    assert_eq!(first.marker().as_deref(), Some("new"));
}

#[test]
fn the_old_plugin_survives_a_checksum_that_does_not_match() {
    let h = Home::new(Some("old"), ":");
    let (tar, _) = tar_of("new");
    assert!(!h.put(&tar, &"0".repeat(64)).success());
    assert_eq!(h.marker().as_deref(), Some("old"), "by content");
    assert_eq!(h.names(), ["boopis"]);
    assert!(h.calls().is_empty(), "the engine was not asked anything");
    // a tar that is no plugin passes its checksum and is still not put
    let none = Command::new("tar")
        .args(["-cf", "-", "-C", "/", "etc/hostname"])
        .output()
        .unwrap();
    assert!(!h.put(&none.stdout, &args::sha256(&none.stdout)).success());
    assert_eq!(h.marker().as_deref(), Some("old"));
    assert_eq!(h.names(), ["boopis"]);
}

#[test]
fn the_old_plugin_is_put_back_when_the_engine_refuses_the_new_one() {
    let h = Home::new(Some("old"), "exit 1");
    let (tar, sha) = tar_of("new");
    assert!(!h.put(&tar, &sha).success());
    assert_eq!(h.marker().as_deref(), Some("old"), "by content");
    assert_eq!(h.names(), ["boopis"], "{:?}", h.names());
}

#[test]
fn the_old_plugin_is_put_back_when_the_session_drops_in_the_middle() {
    // the launcher ends its own shell, as a dropped connection does (hang-up), and then waits to be ended too
    let h = Home::new(Some("old"), "kill -HUP $PPID; sleep 1");
    let (tar, sha) = tar_of("new");
    assert!(!h.put(&tar, &sha).success());
    assert_eq!(h.marker().as_deref(), Some("old"), "by content");
    assert_eq!(h.names(), ["boopis"], "{:?}", h.names());
}

#[test]
fn a_run_cut_short_for_good_is_put_right_by_the_next_one_before_anything_else() {
    // killed between the two moves, with no chance to clean up: the old copy is set aside and none is in place
    let h = Home::new(None, ":");
    Home::plugin(&h.plugins().join("boopis.old"), "old");
    assert_eq!(h.marker(), None);
    let (tar, _) = tar_of("new");
    // the next run, which fails at its checksum, still puts the old copy back
    assert!(!h.put(&tar, &"0".repeat(64)).success());
    assert_eq!(h.marker().as_deref(), Some("old"), "by content");
    assert!(!h.plugins().join("boopis.old").exists());
    // and one that is cut short for good after the swap leaves the new copy whole, to be enabled by the next
    let h = Home::new(Some("old"), "kill -9 $PPID; sleep 1");
    let (tar, sha) = tar_of("new");
    assert!(!h.put(&tar, &sha).success());
    assert_eq!(h.marker().as_deref(), Some("new"));
}
