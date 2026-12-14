//! Cancelling a setup: the run stops on the server before another may start, the files are taken away, and a Cancel that
//! comes early is never lost.

use std::time::Duration;

use super::setup::{Bare, FakeRemote, bare, password};
use crate::places::setup::Remote;

async fn start(b: &Bare) {
    b.places
        .set_up_server(
            &b.root,
            "server-build-box",
            crate::places::connect::Plan::Own,
            Some(password()),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap();
}

fn state(b: &Bare) -> String {
    b.places.setup_progress("server-build-box")["state"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

async fn until_sudo_runs(b: &Bare) {
    for _ in 0..500 {
        if b.remote
            .calls()
            .iter()
            .any(|c| c.args.join(" ").contains("sudo -S"))
        {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("the script never started");
}

#[tokio::test(start_paused = true)]
async fn a_cancel_waits_for_the_script_to_stop_and_takes_the_files_away() {
    // the script is still going for the first two asks
    let b = bare(FakeRemote::under_way(&[1, 1, 0])).await;
    start(&b).await;
    until_sudo_runs(&b).await;
    assert_eq!(state(&b), "running");
    b.places.cancel_setup("server-build-box");
    tokio::time::sleep(Duration::from_secs(1)).await;
    // not stopped yet: still running, so a second run cannot start
    assert_eq!(state(&b), "running");
    let again = b
        .places
        .set_up_server(
            &b.root,
            "server-build-box",
            crate::places::connect::Plan::Own,
            Some(password()),
            Some(b.plugin.clone()),
        )
        .await
        .unwrap_err();
    assert!(
        again.to_string().contains("being set up already"),
        "{again}"
    );
    tokio::time::sleep(Duration::from_secs(10)).await;
    assert_eq!(state(&b), "idle");
    let calls: Vec<String> = b.remote.calls().iter().map(|c| c.args.join(" ")).collect();
    assert_eq!(
        calls
            .iter()
            .filter(|c| c.contains("boopis-setup.pid"))
            .count(),
        3,
        "{calls:?}"
    );
    assert!(
        calls.last().unwrap().contains("rm -rf"),
        "the files stay: {calls:?}"
    );
    assert!(
        b.events
            .lock()
            .unwrap()
            .iter()
            .all(|e| !e.contains("setup_failed"))
    );
}

#[tokio::test(start_paused = true)]
async fn a_cancel_that_comes_at_once_is_not_lost() {
    let b = bare(FakeRemote::under_way(&[])).await;
    start(&b).await;
    // before the task has run at all
    b.places.cancel_setup("server-build-box");
    tokio::time::sleep(Duration::from_secs(5)).await;
    assert_eq!(state(&b), "idle");
    assert!(
        b.remote
            .calls()
            .last()
            .unwrap()
            .args
            .join(" ")
            .contains("rm -rf")
    );
}

#[tokio::test(start_paused = true)]
async fn a_script_that_does_not_stop_is_a_failure_not_a_pass() {
    let b = bare(FakeRemote::under_way(&[1; 60])).await;
    start(&b).await;
    until_sudo_runs(&b).await;
    b.places.cancel_setup("server-build-box");
    tokio::time::sleep(Duration::from_secs(200)).await;
    assert_eq!(state(&b), "failed");
    assert!(
        b.events
            .lock()
            .unwrap()
            .iter()
            .any(|e| e.ends_with("setup_failed"))
    );
}

#[tokio::test(flavor = "current_thread")]
async fn two_starts_at_once_are_one_run() {
    let b = bare(FakeRemote::under_way(&[])).await;
    let (a, c) = tokio::join!(
        b.places.set_up_server(
            &b.root,
            "server-build-box",
            crate::places::connect::Plan::Own,
            Some(password()),
            Some(b.plugin.clone())
        ),
        b.places.set_up_server(
            &b.root,
            "server-build-box",
            crate::places::connect::Plan::Own,
            Some(password()),
            Some(b.plugin.clone())
        )
    );
    assert_eq!([a.is_ok(), c.is_ok()].iter().filter(|x| **x).count(), 1);
    b.places.cancel_setup("server-build-box");
}

#[allow(dead_code)]
fn _remote_is_a_trait_object(_: &dyn Remote) {}
