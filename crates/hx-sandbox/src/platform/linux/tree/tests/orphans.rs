use std::io::{Read, Write};
use std::os::unix::net::UnixStream;

use super::*;
use crate::channel;
use crate::wire::ChannelRequest;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tree {
    PidNamespace,
    Cgroup,
    Subreaper,
    GroupOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Peer {
    Child,
    OwnGroup,
    Orphan,
    OrphanInItsOwnSession,
}

#[derive(Debug, PartialEq, Eq)]
struct Outcome {
    connected: bool,
    served: bool,
}

fn host_with(tree: Tree, seccomp: bool) -> Option<Probe> {
    let mut p = probe::get().clone();
    let missing = match tree {
        Tree::PidNamespace => p.pidns == NsAccess::None,
        Tree::Cgroup => p.cgroup.is_err(),
        Tree::Subreaper => p.subreaper.is_err(),
        Tree::GroupOnly => false,
    };
    if missing || !p.seccomp_enforces || p.usable_landlock_abi().is_none() {
        eprintln!("SKIPPED: {tree:?}, seccomp or Landlock is not available here");
        return None;
    }
    p.seccomp_enforces = seccomp;
    if tree != Tree::PidNamespace {
        p.pidns = NsAccess::None;
    }
    if tree != Tree::Cgroup {
        p.cgroup = Err("hidden by the test".to_owned());
    }
    if tree == Tree::GroupOnly {
        p.subreaper = Err("hidden by the test".to_owned());
    }
    Some(p)
}

async fn connect_as(
    probe: &Probe,
    tree: Tree,
    network: NetworkPolicy,
    peer: Peer,
) -> Option<Outcome> {
    let tmp = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(tmp.path()).unwrap();
    let exe = std::env::current_exe().unwrap();
    let mut channel = channel::open(&ChannelRequest {
        env: "HX_CHANNEL_FD".to_owned(),
        dir: Some(dir.join("chan")),
        accept_timeout_ms: Some(20_000),
    })
    .unwrap();
    let mut end = UnixStream::from(channel.take_child_end());
    end.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
    let answers = std::thread::spawn(move || {
        let mut got = [0u8; 4];
        let served = end.read_exact(&mut got).is_ok();
        if served {
            let _ = end.write_all(b"pong");
        }
        served
    });

    let mut policy = policy(&dir).with_ro([exe.parent().unwrap().to_path_buf(), "/proc".into()]);
    policy.network = network;
    policy.degraded.process = true;
    for (name, value) in [
        ("HX_TEST_CHANNEL_SOCKET", channel.info.path.clone()),
        (
            "HX_TEST_CONNECTED",
            dir.join("connected").display().to_string(),
        ),
        ("EXE", exe.display().to_string()),
        ("DIR", dir.display().to_string()),
    ] {
        policy.env_set.insert(name.to_owned(), value);
    }
    let run = "\"$EXE\" --exact channel::unix::tests::a_peer_that_connects_when_another_test_starts_it >\"$DIR/out\" 2>&1";
    let note = "echo $! >\"$DIR/peer.tmp\"; mv \"$DIR/peer.tmp\" \"$DIR/peer.pid\"";
    let script = match peer {
        Peer::Child => format!("{run} & {note}; wait $!"),
        Peer::OwnGroup => format!("set -m; {run} & {note}; wait $!"),
        Peer::Orphan => format!("sh -c 'HX_TEST_PARENT_GONE=$$ {run} & {note}'; sleep 60"),
        Peer::OrphanInItsOwnSession => {
            format!("sh -c 'HX_TEST_PARENT_GONE=$$ setsid {run} & {note}'; sleep 60")
        }
    };
    let script = format!("while [ ! -e \"$DIR/go\" ]; do sleep 0.01; done; {script}");
    let prepared = prepare_with(probe, &policy.resolve().unwrap()).unwrap();
    if let Err(refused) = prepared.allow_channel() {
        let text = refused.to_string();
        assert!(
            text.contains("a private channel is not opened here"),
            "{text}"
        );
        drop(channel);
        assert!(!answers.join().unwrap());
        return None;
    }
    let launch = prepared
        .spawn(LaunchSpec {
            program: Path::new("/bin/bash"),
            args: &["-c".to_owned(), script],
            stdin: StdinMode::Null,
            inherit: None,
        })
        .unwrap();
    let Launch::Started(mut child) = launch else {
        panic!("the shell did not start: {launch:?}");
    };
    channel.set_child_pid(child.pid());
    std::fs::write(dir.join("go"), "").unwrap();
    let inside = pid_from(&dir.join("peer.pid"));
    eprintln!(
        "started {} and, as the program sees it, {inside}",
        child.pid()
    );
    let deadline = Instant::now() + Duration::from_secs(15);
    let out = || std::fs::read_to_string(dir.join("out")).unwrap_or_default();
    while !out().contains("test result") && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    child.killer().kill();
    child.wait().await.unwrap();
    if tree != Tree::PidNamespace {
        assert!(
            dies_soon(inside),
            "{tree:?} {peer:?}: {inside} is still running"
        );
    }
    let connected = dir.join("connected").exists();
    drop(channel);
    let served = answers.join().unwrap();
    assert_eq!(out().contains("test result: ok"), served, "{}", out());
    Some(Outcome { connected, served })
}

const PEERS: [Peer; 4] = [
    Peer::Child,
    Peer::OwnGroup,
    Peer::Orphan,
    Peer::OrphanInItsOwnSession,
];

fn opens(host: &Probe, tree: Tree) -> bool {
    let supervised = tree == Tree::Subreaper && host.usable_landlock_abi() >= Some(6);
    host.seccomp_enforces || !host.own_no_new_privs || tree == Tree::PidNamespace || supervised
}

async fn nothing_the_program_starts_is_served(tree: Tree) {
    for seccomp in [true, false] {
        let Some(host) = host_with(tree, seccomp) else {
            return;
        };
        for network in [
            NetworkPolicy::Off,
            NetworkPolicy::Loopback,
            NetworkPolicy::On,
        ] {
            for peer in PEERS {
                let expected = opens(&host, tree).then_some(Outcome {
                    connected: network != NetworkPolicy::Off || !seccomp,
                    served: false,
                });
                assert_eq!(
                    connect_as(&host, tree, network.clone(), peer).await,
                    expected,
                    "seccomp {seccomp}, {tree:?}, {network:?}, {peer:?}"
                );
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_pid_namespace_s_processes_are_not_served() {
    nothing_the_program_starts_is_served(Tree::PidNamespace).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cgroup_s_processes_are_not_served() {
    nothing_the_program_starts_is_served(Tree::Cgroup).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_supervisor_s_processes_are_not_served() {
    nothing_the_program_starts_is_served(Tree::Subreaper).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_process_group_s_processes_are_not_served() {
    nothing_the_program_starts_is_served(Tree::GroupOnly).await;
}
