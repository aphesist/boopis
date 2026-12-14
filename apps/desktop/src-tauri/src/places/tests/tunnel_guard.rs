//! The tunnel's guard and its refusals: the approvals mode on every connect, a listener that is not the forward's, and no ticket
//! in a log or an error.

use std::sync::atomic::{AtomicU32, Ordering};

use super::setup::{FakeRemote, bare, in_own_process, logged};
use super::tunnel::{Forward, Serving, TICKET, rig};
use super::*;
use crate::places::tunnel::{Forwarder, Tunnels};

#[tokio::test]
async fn only_the_two_asking_modes_pass_and_anything_else_is_refused() {
    let r = rig().await;
    for ok in ["\"manual\"", "\"smart\""] {
        *r.ssh.mode.lock().unwrap() = (ok.to_owned(), 0);
        r.places.engine_guard(&r.b.root, r.id).await.unwrap();
    }
    for (out, code) in [
        ("\"off\"", 0),
        ("false", 0),
        ("true", 0),
        ("null", 0),
        ("3", 0),
        ("{\"mode\":\"manual\"}", 0),
        ("[\"manual\"]", 0),
        ("\"auto\"", 0),
        ("\"\"", 0),
        ("", 1),
        ("\"manual\"", 1),
        ("not json", 0),
    ] {
        *r.ssh.mode.lock().unwrap() = (out.to_owned(), code);
        let e = r.places.engine_guard(&r.b.root, r.id).await.err().unwrap();
        assert_eq!(e.code(), "hx.places.unreachable", "{out}");
    }
    // a login that prints a value of its own before the command cannot give one
    *r.ssh.mode.lock().unwrap() = ("\"off\"".to_owned(), 0);
    *r.ssh.banner.lock().unwrap() = "\"manual\"".to_owned();
    assert!(r.places.engine_guard(&r.b.root, r.id).await.is_err());
}

#[tokio::test]
async fn every_connect_of_a_server_asks_the_guard_first_whatever_key_it_was_made_for() {
    let r = rig().await;
    let root = r.b.root.clone();
    let supervisor = Arc::new(crate::hermes::Supervisor::new(
        crate::hermes::Environment {
            hermes_home: Some(root.to_string_lossy().into_owned()),
            ..Default::default()
        },
        crate::config::Limits::default(),
    ));
    let of =
        crate::places::engine::resolver(&r.places, &supervisor, &crate::config::Limits::default());
    let endpoint = of(r.id).unwrap();
    endpoint.connect().await.unwrap();
    // the mode turns off on the server, and the next connect (a redial) is refused before any ticket is minted
    *r.ssh.mode.lock().unwrap() = ("\"off\"".to_owned(), 0);
    let minted = r.ssh.count("gateway tickets --serve");
    assert!(endpoint.connect().await.is_err());
    assert_eq!(r.ssh.count("gateway tickets --serve"), minted);
}

#[tokio::test]
async fn a_listener_that_is_not_the_forwards_ssh_is_sent_nothing() {
    let b = bare(FakeRemote::under_way(&[])).await;
    let r = rig().await;
    drop(b);
    // the forward says its ssh is another process than the one that listens
    let fwd = Arc::new(Serving {
        seen: r.gw.clone(),
        opened: AtomicU32::new(0),
        closed: Arc::default(),
        forwards: Mutex::default(),
        order: r.order.clone(),
        pid: std::process::id() + 1,
    });
    let places = Arc::new(
        Places::new(
            Arc::new(MemoryStore::default()),
            r.b.ssh.clone(),
            FakeContainers::new(Detected::None),
        )
        .with_remote(r.ssh.clone())
        .with_tunnels(Arc::new(Tunnels::new(
            Arc::new(Forward(fwd)),
            crate::config::Limits::default(),
        ))),
    );
    assert!(places.tunnel_dial(&r.b.root, r.id).await.is_err());
    assert!(
        r.gw.shakes.lock().unwrap().is_empty() && r.gw.sockets.load(Ordering::SeqCst) == 0,
        "the listener was spoken to"
    );
}

#[tokio::test]
async fn a_socket_that_is_there_before_the_forward_opens_is_not_taken_for_it() {
    let dir = tempfile::tempdir().unwrap();
    let sock = dir.path().join("gw.sock");
    let foreign = std::os::unix::net::UnixListener::bind(&sock).unwrap();
    foreign.set_nonblocking(true).unwrap();
    let got = crate::places::tunnel::OpenSshForward.open(&[], &sock).await;
    assert!(got.is_err());
    assert!(
        foreign.accept().is_err(),
        "nothing connected to the foreign listener"
    );
}

#[test]
fn no_ticket_reaches_a_log_or_an_error() {
    if !in_own_process("places::tests::tunnel_guard::no_ticket_reaches_a_log_or_an_error") {
        return;
    }
    let (text, log) = logged(async {
        let r = rig().await;
        let mut said = Vec::<String>::new();
        r.places.tunnel_dial(&r.b.root, r.id).await.unwrap();
        r.places.tunnel_roster(&r.b.root, r.id).await.unwrap();
        // a gateway that does not take the handshake: the error and what is kept for Diagnostics
        *r.ssh.mode.lock().unwrap() = ("\"off\"".to_owned(), 0);
        said.push(format!(
            "{:?}",
            r.places.engine_guard(&r.b.root, r.id).await
        ));
        r.gw.refuse.store(true, Ordering::SeqCst);
        let e = r.places.tunnel_dial(&r.b.root, r.id).await.err().unwrap();
        said.push(format!("{e} {e:?}"));
        said.push(format!(
            "{:?}{:?}",
            r.b.events.lock().unwrap(),
            r.ssh.calls.lock().unwrap()
        ));
        said.join("\n")
    });
    assert!(!text.contains(TICKET), "{text}");
    assert!(!log.contains(TICKET), "a log line holds a ticket: {log}");
    assert!(log.contains("approvals.mode"), "the capture works: {log}");
}

/// Run by `tests/e2e/test_tunnel_e2e.py` against its own sshd, with the argv and socket it names in `BOOPIS_E2E_FORWARD`.
#[tokio::test]
#[ignore = "needs the e2e's sshd: tests/e2e/test_tunnel_e2e.py runs it"]
async fn the_real_forward_comes_up_against_an_sshd_and_reaches_what_it_forwards_to() {
    use tokio::io::AsyncReadExt;
    let Ok(path) = std::env::var("BOOPIS_E2E_FORWARD") else {
        return;
    };
    let spec: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let args: Vec<String> = serde_json::from_value(spec["args"].clone()).unwrap();
    let sock = std::path::PathBuf::from(spec["sock"].as_str().unwrap());
    let open = crate::places::tunnel::OpenSshForward
        .open(&args, &sock)
        .await;
    if spec["foreign"] == true {
        assert!(open.is_err(), "a socket that was there is not the forward");
        return;
    }
    let mut open = open.unwrap();
    assert!(open.alive() && open.pid().is_some());
    let mut stream = tokio::net::UnixStream::connect(&sock).await.unwrap();
    let mut said = String::new();
    stream.read_to_string(&mut said).await.unwrap();
    assert_eq!(said, spec["says"].as_str().unwrap());
    open.close(std::time::Duration::from_secs(3)).await;
}

#[tokio::test]
async fn the_places_say_what_the_plugin_there_needs_and_install_puts_the_apps_own() {
    let r = rig().await;
    let place = |v: Vec<Value>| v.into_iter().find(|p| p["id"] == r.id).unwrap();
    let v = place(r.places.list(&r.b.root).await);
    assert_eq!(
        (v["engine"].clone(), v["needs"].clone(), v["plugin"].clone()),
        (json!(true), json!("update"), json!("0.8.0"))
    );
    assert_eq!(v["hint"], "Always on");
    // the app carries 0.9.0 in this fixture
    let put = r
        .places
        .install_plugin(&r.b.root, r.id, Some(&r.b.plugin))
        .await
        .unwrap();
    assert_eq!(put["needs"], "current");
    assert_eq!(
        Record::load(&r.b.root).servers[0]
            .set_up
            .as_ref()
            .unwrap()
            .plugin
            .as_deref(),
        Some("0.9.0")
    );
    assert_eq!(r.ssh.count("plugins enable boopis"), 1);
    let calls = r.ssh.calls.lock().unwrap().clone();
    assert!(
        calls.iter().all(|a| !a.last().unwrap().contains("sudo")),
        "nothing runs as an administrator"
    );
    assert!(
        r.places
            .install_plugin(&r.b.root, r.id, None)
            .await
            .is_err(),
        "no bundled plugin, nothing put"
    );
}

#[tokio::test]
async fn a_server_that_is_not_set_up_shows_no_engine_and_takes_no_plugin() {
    let r = rig().await;
    Record::update(&r.b.root, |rec| {
        rec.servers[0].set_up = None;
        Ok(())
    })
    .unwrap();
    let v = r
        .places
        .list(&r.b.root)
        .await
        .into_iter()
        .find(|p| p["id"] == r.id)
        .unwrap();
    assert!(v.get("engine").is_none() && v.get("needs").is_none());
    assert!(
        r.places
            .install_plugin(&r.b.root, r.id, Some(&r.b.plugin))
            .await
            .is_err()
    );
    let _ = &r.places;
    let _ = &r.b.dir;
}
