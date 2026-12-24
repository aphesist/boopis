use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::io::{Read, Write};
use std::os::unix::fs::symlink;

use super::*;

fn request(dir: &Path) -> ChannelRequest {
    ChannelRequest {
        env: "HX_CHANNEL_FD".to_owned(),
        dir: Some(dir.to_path_buf()),
        accept_timeout_ms: Some(10_000),
    }
}

fn mode(path: &Path) -> u32 {
    std::fs::metadata(path).unwrap().permissions().mode() & 0o7777
}

fn err_text(r: Result<impl Sized>) -> String {
    r.err().expect("should have been refused").to_string()
}

#[test]
fn a_missing_directory_is_created_private() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("a").join("chan");
    check_dir(&dir).unwrap();
    assert_eq!(mode(&dir), 0o700);
    check_dir(&dir).unwrap();
}

#[test]
fn a_directory_open_to_group_or_others_is_refused_and_left_alone() {
    let tmp = tempfile::tempdir().unwrap();
    for bad in [0o750, 0o705, 0o755, 0o770, 0o777, 0o500, 0o600] {
        let dir = tmp.path().join(format!("m{bad:o}"));
        std::fs::create_dir(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(bad)).unwrap();
        let why = err_text(check_dir(&dir));
        assert!(why.contains("mode 0700"), "{bad:o}: {why}");
        assert_eq!(mode(&dir), bad, "{bad:o} was changed");
    }
}

#[test]
fn a_symlink_is_refused_even_to_a_good_directory() {
    let tmp = tempfile::tempdir().unwrap();
    let real = tmp.path().join("real");
    std::fs::create_dir(&real).unwrap();
    std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o700)).unwrap();
    let link = tmp.path().join("link");
    symlink(&real, &link).unwrap();
    let why = err_text(check_dir(&link));
    assert!(why.contains("symbolic link"), "{why}");
    let dangling = tmp.path().join("dangling");
    symlink(tmp.path().join("nowhere"), &dangling).unwrap();
    assert!(err_text(check_dir(&dangling)).contains("symbolic link"));
    assert!(open_err(&link).contains("symbolic link"));
    assert!(!real.join("channel.sock").exists());
}

fn open_err(dir: &Path) -> String {
    err_text(open(&request(dir)))
}

#[test]
fn a_plain_file_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let file = tmp.path().join("file");
    std::fs::write(&file, "x").unwrap();
    assert!(err_text(check_dir(&file)).contains("not a directory"));
}

#[test]
fn a_directory_owned_by_someone_else_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("theirs");
    std::fs::create_dir(&dir).unwrap();
    std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).unwrap();
    if crate::platform::current_uid() != 0
        || std::os::unix::fs::chown(&dir, Some(65534), Some(65534)).is_err()
    {
        eprintln!("SKIPPED: cannot chown, so no directory of another owner can be made");
        return;
    }
    let why = err_text(check_dir(&dir));
    assert!(why.contains("not by the current user"), "{why}");
    assert!(open_err(&dir).contains("not by the current user"));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_socket_lands_in_a_checked_directory_with_private_modes() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("chan");
    let channel = open(&request(&dir)).unwrap();
    assert_eq!(mode(&dir), 0o700);
    assert_eq!(mode(&dir.join("channel.sock")), 0o600);
    assert_eq!(
        channel.info.path,
        dir.join("channel.sock").to_string_lossy()
    );
}

#[cfg(target_os = "linux")]
fn closed_by_peer(mut stream: std::os::unix::net::UnixStream) -> bool {
    stream
        .set_read_timeout(Some(std::time::Duration::from_secs(5)))
        .unwrap();
    let mut byte = [0u8; 1];
    matches!(stream.read(&mut byte), Ok(0) | Err(_))
        && stream.read(&mut byte).map_or(true, |n| n == 0)
}

#[cfg(target_os = "linux")]
#[tokio::test(flavor = "multi_thread")]
async fn a_connection_from_the_program_s_own_tree_is_refused_and_the_next_one_is_served() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("chan");
    let mut channel = open(&request(&dir)).unwrap();
    let path = dir.join("channel.sock");
    let child_end = std::os::unix::net::UnixStream::from(channel.take_child_end());

    assert!(closed_by_peer(
        std::os::unix::net::UnixStream::connect(&path).unwrap()
    ));

    channel.set_child_pid(std::process::id());
    assert!(closed_by_peer(
        std::os::unix::net::UnixStream::connect(&path).unwrap()
    ));

    channel.set_child_pid(4_000_000);
    let mut plugin = std::os::unix::net::UnixStream::connect(&path).unwrap();
    plugin.write_all(b"ping").unwrap();
    let mut child_end = child_end;
    child_end
        .set_read_timeout(Some(std::time::Duration::from_secs(5)))
        .unwrap();
    let mut got = [0u8; 4];
    child_end.read_exact(&mut got).unwrap();
    assert_eq!(&got, b"ping");
}

#[test]
fn the_tree_walk_finds_the_program_its_descendants_and_its_session() {
    let table: HashMap<i32, (i32, i32)> = HashMap::from([
        (1, (0, 1)),
        (100, (1, 100)),
        (101, (100, 100)),
        (102, (101, 100)),
        (103, (102, 103)),
        (200, (1, 100)),
        (201, (200, 201)),
        (300, (1, 300)),
        (400, (1, 400)),
        (401, (400, 400)),
        (500, (999, 500)),
        (501, (500, 500)),
    ]);
    let rel = |pid: i32| table.get(&pid).copied();
    let why = |peer| outside_tree(peer, 100, rel).unwrap_err();
    for peer in [100, 101, 102, 103, 200, 201] {
        assert!(why(peer).contains("belongs to"), "{peer}: {}", why(peer));
    }
    for peer in [300, 400, 401, 1] {
        assert_eq!(outside_tree(peer, 100, rel), Ok(()), "{peer}");
    }
    for peer in [999, 500, 501] {
        assert!(why(peer).contains("cannot be read"), "{peer}");
    }
    let endless = |pid: i32| Some((pid + 1, 7));
    let depth = |n: i32| move |pid: i32| Some((if pid < n { pid + 1 } else { 1 }, 7));
    assert!(outside_tree(1000, 100, endless).is_err());
    let limit = i32::try_from(MAX_PARENTS).unwrap();
    assert_eq!(outside_tree(1001, 100, depth(1000 + limit)), Ok(()));
    assert!(outside_tree(1000, 100, depth(1000 + limit)).is_err());
    assert!(outside_tree(400, u32::MAX, rel).is_err());
}

#[test]
fn a_stat_line_that_is_not_whole_gives_no_relations() {
    assert_eq!(parse_relations(b"7 (\xff) S 5 6 9 0 -1\n"), Some((5, 9)));
    assert_eq!(parse_relations(b"7 (a)\n\xff) S 5 6 9 0\n"), Some((5, 9)));
    for bad in [
        &b""[..],
        b"7 (a",
        b"7 (a)",
        b"7 (a) S 5 6\n",
        b"7 (a) S 5 6 9",
        b"7 (a) S x 6 9 0\n",
        b"7 (a) S 5 6 x 0\n",
        b"7 (a) S -5 6 9 0\n",
        b"7 (a) S 5 6 -9 0\n",
        b"7 (a) S 99999999999 6 9 0\n",
        b"7 (a) S 5 6 9 \xff\n",
    ] {
        assert_eq!(parse_relations(bad), None, "{bad:?}");
    }
}

#[test]
fn a_peer_is_served_only_when_it_is_no_more_confined_than_hx() {
    let status = |nnp: &str, mode: &str, filters: &str| {
        let mut text = b"Name:\t\xff\nPid:\t7\n".to_vec();
        text.extend(
            format!("NoNewPrivs:\t{nnp}\nSeccomp:\t{mode}\nSeccomp_filters:\t{filters}\n").bytes(),
        );
        text
    };
    let open = status("0", "0", "0");
    let held = status("1", "2", "3");
    for (peer, own) in [
        (&open, &open),
        (&held, &held),
        (&open, &held),
        (&status("1", "2", "2"), &held),
    ] {
        assert_eq!(no_more_confined(peer, own), Ok(()));
    }
    for (peer, own) in [
        (&status("1", "0", "0"), &open),
        (&status("0", "2", "1"), &open),
        (&status("1", "2", "4"), &held),
    ] {
        assert!(no_more_confined(peer, own).unwrap_err().contains("higher"));
    }
    for peer in [&b""[..], b"Name:\tx\nPid:\t7\n", &status("x", "0", "0")] {
        assert!(
            no_more_confined(peer, &open)
                .unwrap_err()
                .contains("cannot be read")
        );
    }
    let old_kernel = b"Name:\tx\nNoNewPrivs:\t0\n";
    assert_eq!(no_more_confined(old_kernel, old_kernel), Ok(()));
}

#[cfg(target_os = "linux")]
#[test]
fn a_peer_whose_stat_is_gone_is_refused() {
    let mut gone = Started::new(&mut std::process::Command::new("true"), b"true");
    gone.0.wait().unwrap();
    let pid = i32::try_from(gone.0.id()).unwrap();
    let why = outside_tree(pid, u32::try_from(i32::MAX).unwrap(), proc_relations).unwrap_err();
    assert!(why.contains("cannot be read"), "{why}");
}

#[cfg(target_os = "linux")]
#[test]
fn a_program_named_like_the_end_of_its_own_name_is_still_found_in_its_tree() {
    use std::os::unix::process::CommandExt;
    let tmp = tempfile::tempdir().unwrap();
    let me = std::process::id();
    let mine = proc_relations(i32::try_from(me).unwrap()).unwrap();
    for name in ["a) S 1 1 1 (b", "a) S 1 1\n1 (b", "a b\nc"] {
        let program = tmp.path().join(name);
        std::os::unix::fs::symlink("/bin/sleep", &program).unwrap();
        let child = Started::new(
            std::process::Command::new(&program).arg0("sleep").arg("30"),
            name.as_bytes(),
        );
        let found = proc_relations(i32::try_from(child.0.id()).unwrap());
        assert_eq!(
            found,
            Some((i32::try_from(me).unwrap(), mine.1)),
            "{name:?}"
        );
    }
}

#[test]
fn a_checked_directory_keeps_its_identity_from_being_reused() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("chan");
    let id = || {
        std::fs::create_dir(&dir).unwrap();
        let m = std::fs::metadata(&dir).unwrap();
        (m.dev(), m.ino())
    };
    let mut reused = false;
    for _ in 0..50 {
        let first = id();
        std::fs::remove_dir(&dir).unwrap();
        reused |= id() == first;
        std::fs::remove_dir(&dir).unwrap();
    }
    if !reused {
        eprintln!("SKIPPED: this file system does not reuse a deleted folder's number");
        return;
    }
    for _ in 0..50 {
        let checked = check_dir(&dir).unwrap();
        std::fs::remove_dir(&dir).unwrap();
        assert_ne!(id(), checked.identity);
        std::fs::remove_dir(&dir).unwrap();
    }
}

#[cfg(target_os = "linux")]
struct Started(std::process::Child);

#[cfg(target_os = "linux")]
impl Started {
    fn new(command: &mut std::process::Command, name: &[u8]) -> Self {
        let child = Self(command.spawn().unwrap());
        let pid = child.0.id();
        eprintln!("started {pid}");
        let shown = [b"(", name, b") "].concat();
        let deadline = std::time::Instant::now() + Duration::from_secs(30);
        while !std::fs::read(format!("/proc/{pid}/stat"))
            .is_ok_and(|stat| stat.windows(shown.len()).any(|w| w == shown))
        {
            assert!(
                std::time::Instant::now() < deadline,
                "child {pid} never took its name {name:?}"
            );
            std::thread::sleep(Duration::from_millis(1));
        }
        child
    }
}

#[cfg(target_os = "linux")]
impl Drop for Started {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[cfg(target_os = "linux")]
const CONNECT_TO: &str = "HX_TEST_CHANNEL_SOCKET";

#[cfg(target_os = "linux")]
#[test]
fn a_peer_that_connects_when_another_test_starts_it() {
    let Some(path) = std::env::var_os(CONNECT_TO) else {
        return;
    };
    if let Some(parent) = std::env::var_os("HX_TEST_PARENT_GONE") {
        let parent: u32 = parent.to_str().unwrap().parse().unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while std::os::unix::process::parent_id() == parent {
            assert!(std::time::Instant::now() < deadline, "still a child");
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    let mut stream = std::os::unix::net::UnixStream::connect(path).unwrap();
    if let Some(note) = std::env::var_os("HX_TEST_CONNECTED") {
        std::fs::write(note, "").unwrap();
    }
    stream
        .set_read_timeout(Some(Duration::from_secs(10)))
        .unwrap();
    stream.write_all(b"ping").unwrap();
    let mut got = [0u8; 4];
    stream.read_exact(&mut got).unwrap();
    assert_eq!(&got, b"pong");
}

#[cfg(target_os = "linux")]
fn is_served(name: &[u8], program: u32) -> bool {
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::process::CommandExt;
    let tmp = tempfile::tempdir().unwrap();
    let peer = tmp.path().join(std::ffi::OsStr::from_bytes(name));
    symlink(std::env::current_exe().unwrap(), &peer).unwrap();
    let dir = tmp.path().join("chan");
    let mut channel = open(&request(&dir)).unwrap();
    channel.set_child_pid(program);
    let mut end = std::os::unix::net::UnixStream::from(channel.take_child_end());
    end.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
    let answers = std::thread::spawn(move || {
        let mut got = [0u8; 4];
        if end.read_exact(&mut got).is_ok() {
            let _ = end.write_all(b"pong");
        }
    });
    let mut started = Started::new(
        std::process::Command::new(&peer)
            .arg0("peer")
            .args([
                "--exact",
                "channel::unix::tests::a_peer_that_connects_when_another_test_starts_it",
            ])
            .env(CONNECT_TO, dir.join("channel.sock"))
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null()),
        name,
    );
    let served = started.0.wait().unwrap().success();
    drop(channel);
    answers.join().unwrap();
    served
}

#[cfg(target_os = "linux")]
const NAMES: [&[u8]; 4] = [b"plain", b"\xff", b"a) S 1 1\n\xff(b", b")\xff)"];

#[cfg(target_os = "linux")]
#[tokio::test(flavor = "multi_thread")]
async fn a_child_of_the_program_is_refused_whatever_its_name_is() {
    for name in NAMES {
        assert!(!is_served(name, std::process::id()), "{name:?}");
    }
}

#[cfg(target_os = "linux")]
#[tokio::test(flavor = "multi_thread")]
async fn a_peer_outside_the_program_s_tree_is_served_whatever_its_name_is() {
    let program = Started::new(std::process::Command::new("sleep").arg("60"), b"sleep");
    for name in NAMES {
        assert!(is_served(name, program.0.id()), "{name:?}");
    }
}
