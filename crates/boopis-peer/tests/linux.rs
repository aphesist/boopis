#![cfg(target_os = "linux")]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "a test fails loudly"
)]

use std::io::Read as _;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use boopis_peer::{ENGINE_LAUNCH_ENV, Os, Pinned, Rule, Table, Verdict, judge};

struct Killed(Child);

impl Drop for Killed {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

static BETWEEN_FORK_AND_EXEC: Mutex<()> = Mutex::new(());

fn no_child_is_starting() -> MutexGuard<'static, ()> {
    BETWEEN_FORK_AND_EXEC
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
}

fn started(command: &mut Command, name: &[u8]) -> Killed {
    let _alone = no_child_is_starting();
    let child = Killed(command.spawn().unwrap());
    let pid = child.0.id();
    eprintln!("started {pid}");
    let shown = [b"(", name, b") "].concat();
    let has_name = || {
        std::fs::read(format!("/proc/{pid}/stat"))
            .is_ok_and(|stat| stat.windows(shown.len()).any(|w| w == shown))
    };
    let has_environment = || {
        std::fs::File::open(format!("/proc/{pid}/environ"))
            .and_then(|mut f| f.read(&mut [0]))
            .is_ok_and(|n| n > 0)
    };
    let deadline = Instant::now() + Duration::from_secs(30);
    while !(has_name() && has_environment()) {
        assert!(
            Instant::now() < deadline,
            "child {pid} never took its name {name:?} and its environment"
        );
        std::thread::sleep(Duration::from_millis(1));
    }
    child
}

fn listener() -> (TcpListener, SocketAddr) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = l.local_addr().unwrap();
    (l, addr)
}

fn gateway_with_client(
    l: &TcpListener,
    server: SocketAddr,
    env: &[(&str, &str)],
) -> (Killed, SocketAddr) {
    let script = format!(
        "bash -c 'exec 3<>/dev/tcp/127.0.0.1/{}; read -r _ <&3'; true",
        server.port()
    );
    let mut cmd = Command::new("bash");
    cmd.arg("-c")
        .arg(script)
        .stdin(Stdio::null())
        .env_remove(ENGINE_LAUNCH_ENV);
    for (k, v) in env {
        cmd.env(k, v);
    }
    let child = started(&mut cmd, b"bash");
    let (stream, client) = l.accept().unwrap();
    std::mem::forget(stream);
    (child, client)
}

fn pinned(pid: u32) -> Pinned {
    Pinned {
        pid,
        start: Os.start(pid),
    }
}

#[test]
fn a_client_the_gateway_started_is_a_bot_and_the_owner_s_own_is_not() {
    let (l, server) = listener();
    let (gw, client) = gateway_with_client(&l, server, &[]);
    let gateway = pinned(gw.0.id());
    assert!(gateway.start.is_some());
    let holders = Os.holders(client, server).unwrap();
    assert!(
        !holders.is_empty() && !holders.contains(&std::process::id()),
        "{holders:?}"
    );
    assert_eq!(
        judge(&Os, &[gateway], std::process::id(), client, server),
        Verdict::Bot(Rule::Ancestry)
    );

    let _alone = no_child_is_starting();
    let mine = TcpStream::connect(server).unwrap();
    let (_peer, seen) = l.accept().unwrap();
    assert_eq!(seen, mine.local_addr().unwrap());
    assert_eq!(Os.holders(seen, server).unwrap(), vec![std::process::id()]);
    assert_eq!(
        judge(&Os, &[gateway], std::process::id(), seen, server),
        Verdict::Owner
    );
}

#[test]
fn a_client_started_with_the_engine_s_marker_is_a_bot_whoever_its_parent_is() {
    let (l, server) = listener();
    let (_unrelated, _) = gateway_with_client(&l, server, &[]);
    let sleeper = started(Command::new("sleep").arg("20"), b"sleep");
    let (_gw, client) = gateway_with_client(&l, server, &[(ENGINE_LAUNCH_ENV, "n0nce")]);
    assert_eq!(
        judge(
            &Os,
            &[pinned(sleeper.0.id())],
            std::process::id(),
            client,
            server
        ),
        Verdict::Bot(Rule::Environment)
    );
}

#[test]
fn a_connection_that_is_not_there_is_not_found() {
    let (_l, server) = listener();
    let nobody = SocketAddr::from(([127, 0, 0, 1], 1));
    assert!(Os.holders(nobody, server).is_err());
    let me = pinned(std::process::id());
    assert!(!judge(&Os, &[me], std::process::id(), nobody, server).is_owner());
}

#[test]
fn this_process_reads_as_itself() {
    let me = std::process::id();
    assert!(Os.start(me).is_some());
    assert!(Os.parent(me).is_some());
    assert_eq!(
        Os.has_var(me, "BOOPIS_SURELY_NOT_SET_ANYWHERE"),
        Some(false)
    );
    let mut text = String::new();
    std::fs::File::open("/proc/self/cgroup")
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    assert_eq!(Os.cgroup(me).is_some(), !text.trim().is_empty());
}

#[test]
fn an_environment_too_long_to_read_is_unreadable_and_not_clear() {
    let mut cmd = Command::new("sleep");
    cmd.arg("20");
    for i in 0..12 {
        cmd.env(format!("PAD{i}"), "x".repeat(100_000));
    }
    let child = started(&mut cmd, b"sleep");
    assert_eq!(Os.has_var(child.0.id(), "PAD_NOT_SET"), None);
}

#[test]
fn a_program_s_own_name_cannot_forge_its_parent_or_its_start() {
    use std::os::unix::process::CommandExt;
    let dir = std::env::temp_dir().join(format!("boopis-peer-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let plain = started(Command::new("sleep").arg("20"), b"sleep");
    let earliest = Os.start(plain.0.id()).unwrap();
    let mut seen = Vec::new();
    for name in ["a) S 1 1 1 (b", "a) S 1 1\n1 (b", "a b\nc"] {
        let program = dir.join(name);
        std::os::unix::fs::symlink("/bin/sleep", &program).unwrap();
        let child = started(
            Command::new(&program).arg0("sleep").arg("20"),
            name.as_bytes(),
        );
        let pid = child.0.id();
        let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).unwrap();
        seen.push((name, stat, Os.parent(pid), Os.start(pid)));
    }
    std::fs::remove_dir_all(&dir).unwrap();
    for (name, stat, parent, start) in seen {
        assert!(stat.contains(&format!("({name})")), "{name:?}");
        assert_eq!(parent, Some(std::process::id()), "{name:?}");
        let start = start.unwrap();
        assert!((earliest..earliest + 6_000).contains(&start), "{name:?}");
    }
}

fn named(name: &[u8], program: &str) -> (tempdir::Dir, std::path::PathBuf) {
    use std::os::unix::ffi::OsStrExt;
    let dir = tempdir::Dir::new();
    let path = dir.0.join(std::ffi::OsStr::from_bytes(name));
    std::os::unix::fs::symlink(program, &path).unwrap();
    (dir, path)
}

mod tempdir {
    use std::sync::atomic::{AtomicU32, Ordering};

    pub struct Dir(pub std::path::PathBuf);

    static NEXT: AtomicU32 = AtomicU32::new(0);

    impl Dir {
        pub fn new() -> Self {
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!("boopis-peer-{}-{n}", std::process::id()));
            std::fs::create_dir(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
}

#[test]
fn a_client_whose_name_is_not_text_is_judged_by_its_parents() {
    let (l, server) = listener();
    let (_dir, shell) = named(b"\xff)\xff", "/bin/bash");
    let script = format!(
        "exec 3<>/dev/tcp/127.0.0.1/{}; read -r _ <&3; exit 0",
        server.port()
    );
    let mut cmd = Command::new(&shell);
    cmd.args(["-c", &script]).env_remove(ENGINE_LAUNCH_ENV);
    let child = started(&mut cmd, b"\xff)\xff");
    let (_stream, client) = l.accept().unwrap();
    assert_eq!(Os.parent(child.0.id()), Some(std::process::id()));
    assert!(Os.start(child.0.id()).is_some());
    let me = pinned(std::process::id());
    assert_eq!(
        judge(&Os, &[me], std::process::id(), client, server),
        Verdict::Bot(Rule::Ancestry)
    );
    let other = started(Command::new("sleep").arg("20"), b"sleep");
    assert_eq!(
        judge(
            &Os,
            &[pinned(other.0.id())],
            std::process::id(),
            client,
            server
        ),
        Verdict::Owner
    );
}

#[test]
fn an_owner_only_command_sees_the_marker_above_a_program_whose_name_is_not_text() {
    let (_dir, shell) = named(b"\xff", "/bin/bash");
    let mut cmd = Command::new("bash");
    cmd.args([
        "-c",
        "\"$0\" -c 'env -u \"$1\" sleep 20 & echo $$ $!; wait' x \"$1\"; true",
    ])
    .arg(&shell)
    .arg(ENGINE_LAUNCH_ENV)
    .env(ENGINE_LAUNCH_ENV, "n0nce")
    .stdout(Stdio::piped());
    let mut top = started(&mut cmd, b"bash");
    let mut line = String::new();
    std::io::BufRead::read_line(
        &mut std::io::BufReader::new(top.0.stdout.take().unwrap()),
        &mut line,
    )
    .unwrap();
    let pids: Vec<u32> = line.split(' ').map(|p| p.trim().parse().unwrap()).collect();
    let (middle, leaf) = (pids[0], pids[1]);
    eprintln!("started {} {middle} {leaf}", top.0.id());
    let above = Os.parent(middle);
    let found = boopis_peer::bot_caller(&Os, false, middle);
    let _alone = no_child_is_starting();
    for pid in [leaf, middle] {
        assert!(pid > 1 && pid != std::process::id());
        Command::new("kill").arg(pid.to_string()).status().unwrap();
    }
    assert_eq!(above, Some(top.0.id()));
    assert_eq!(found, Some(Rule::Ancestry));
}
