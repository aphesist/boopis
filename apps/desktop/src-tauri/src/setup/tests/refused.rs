//! The automatic update and a gateway boopis did not start: one the channels serve is left alone; one an earlier run
//! left up, which the channels refuse, is stopped so the update applies now (ADR-0061). A child of the setup tests.

use super::*;

fn outdated_plugin(r: &Rig) {
    std::fs::write(
        r.bundle.plugin_dir.as_ref().unwrap().join("__init__.py"),
        "V = 'new'\n",
    )
    .unwrap();
}

fn waits() -> crate::setup::update::Waits {
    crate::setup::update::Waits {
        every: std::time::Duration::from_millis(1),
        longest: std::time::Duration::from_millis(30),
    }
}

/// The release smoke's case, and `--engine existing`: the update never stops a gateway boopis did not start. It says so,
/// leaves the gateway and its files as they are, and keeps looking.
#[tokio::test]
async fn a_gateway_boopis_did_not_start_is_never_stopped() {
    let r = rig(main_provider());
    finished(&r).await;
    outdated_plugin(&r);
    *r.fake.owner.lock().unwrap() = crate::hermes::GatewayOwner::Other;
    let gate = crate::endpoint::Gate::default();
    let watch = gate.clone();
    let said = Mutex::new(Vec::new());
    let waits = waits();
    let notice = r
        .setup()
        .update(gate.close(), waits, &|n| {
            said.lock().unwrap().push((n, watch.is_open()));
        })
        .await;
    assert_eq!(
        *said.lock().unwrap(),
        [(
            crate::setup::update::Notice::Waiting(crate::setup::update::NOT_OURS_LINE.into()),
            true
        )],
        "said plainly, with the app's links free to use the engine that runs"
    );
    assert_eq!(
        notice,
        Some(crate::setup::update::Notice::Later(
            crate::setup::update::NOT_OURS_LATER_LINE.into()
        ))
    );
    assert!(
        r.fake.gateway.lock().unwrap().is_empty(),
        "never stopped, never started, its work never even looked at: {:?}",
        r.fake.gateway.lock().unwrap()
    );
    assert_eq!(r.fake.plugin_marks(), "", "its files are as they were");
    assert!(gate.is_open());
    assert!(
        r.setup().assess().await.unwrap().1,
        "the next start tries again"
    );
}

/// An earlier run's gateway that the channels refuse is of no use to this run: it is stopped (work and all), the code is
/// put in place, and this run starts the gateway again, now, not "the next time".
#[tokio::test]
async fn an_outdated_gateway_the_channels_refuse_is_restarted_and_the_update_applies() {
    let r = rig(main_provider());
    finished(&r).await;
    outdated_plugin(&r);
    *r.fake.owner.lock().unwrap() = crate::hermes::GatewayOwner::Other;
    *r.fake.admitted.lock().unwrap() = false;
    *r.fake.working.lock().unwrap() = vec![1, 1, 1];
    let gate = crate::endpoint::Gate::default();
    let said = Mutex::new(Vec::new());
    let notice = r
        .setup()
        .update(gate.close(), waits(), &|n| said.lock().unwrap().push(n))
        .await;
    assert!(
        matches!(notice, Some(crate::setup::update::Notice::Done(_))),
        "{notice:?}"
    );
    assert!(said.lock().unwrap().is_empty(), "no waiting line");
    assert_eq!(
        *r.fake.gateway.lock().unwrap(),
        ["stop:", "start:V = 'new'"],
        "stopped without asking about its work, swapped, started by this run"
    );
    assert_eq!(r.fake.plugin_marks(), "V = 'new'");
    assert!(gate.is_open());
    assert!(!r.setup().assess().await.unwrap().1, "nothing left to do");
}

/// A refused gateway that does not stop: a plain failure with Set up offered, no wait.
#[tokio::test]
async fn a_refused_gateway_that_does_not_stop_fails_plainly_without_waiting() {
    let r = rig(main_provider());
    finished(&r).await;
    outdated_plugin(&r);
    *r.fake.owner.lock().unwrap() = crate::hermes::GatewayOwner::Other;
    *r.fake.admitted.lock().unwrap() = false;
    *r.fake.stays_up.lock().unwrap() = true;
    let gate = crate::endpoint::Gate::default();
    let notice = r.setup().update(gate.close(), waits(), &|_| {}).await;
    assert!(
        matches!(notice, Some(crate::setup::update::Notice::Failed(_))),
        "{notice:?}"
    );
    assert_eq!(r.fake.plugin_marks(), "", "the earlier code stays");
    assert!(gate.is_open());
}
