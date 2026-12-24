use super::{finished, main_provider, quick, rig, with_runtime};
use crate::endpoint::Gate;
use crate::setup::first_look::FirstLook;
use crate::setup::state;
use crate::setup::update::{ENGINE_DONE_LINE, ENGINE_FAILED_LINE, Notice};

#[tokio::test]
async fn an_install_set_up_before_gets_this_apps_engine_with_no_screen() {
    let r = rig(main_provider());
    finished(&r).await;
    let done_at = state::load(&r.fake.home).unwrap().done_at;
    assert!(done_at.is_some());
    let (setup, plan) = with_runtime(&r, "0.23.2", None);
    let (check, update) = setup.assess().await.unwrap();
    assert!(!check.needed && update, "{}", check.reason);
    let gate = Gate::default();
    let notice = setup.update(gate.close(), quick(), &|_| {}).await;
    assert_eq!(notice, Some(Notice::Done(ENGINE_DONE_LINE.to_owned())));
    assert!(plan.runtime.is_installed(&plan.runtimes_dir()));
    assert!(gate.is_open());
    assert_eq!(state::load(&r.fake.home).unwrap().done_at, done_at);
    let (check, update) = setup.assess().await.unwrap();
    assert!(!check.needed && !update, "{}", check.reason);
}

#[tokio::test]
async fn a_computer_never_set_up_still_gets_the_screen_for_its_engine() {
    let r = rig(main_provider());
    let (setup, plan) = with_runtime(&r, "0.23.2", None);
    let (check, update) = setup.assess().await.unwrap();
    assert!(check.needed && !update, "{}", check.reason);
    let gate = Gate::default();
    assert_eq!(setup.update(gate.close(), quick(), &|_| {}).await, None);
    assert!(gate.is_open());
    assert!(!plan.runtime.is_installed(&plan.runtimes_dir()));
}

#[tokio::test]
async fn an_engine_that_cannot_be_unpacked_is_the_screens_to_show_next() {
    let r = rig(main_provider());
    finished(&r).await;
    let (setup, plan) = with_runtime(&r, "0.23.2", Some(&"f".repeat(64)));
    let (check, update) = setup.assess().await.unwrap();
    assert!(!check.needed && update, "{}", check.reason);
    let gate = Gate::default();
    let notice = setup.update(gate.close(), quick(), &|_| {}).await;
    assert_eq!(notice, Some(Notice::Failed(ENGINE_FAILED_LINE.to_owned())));
    assert!(gate.is_open());
    assert!(!plan.runtime.is_installed(&plan.runtimes_dir()));
    assert!(state::load(&r.fake.home).unwrap().update_failed);
    let (check, update) = setup.assess().await.unwrap();
    assert!(check.needed && !update, "{}", check.reason);
}

#[tokio::test]
async fn no_link_dials_before_this_apps_engine_is_unpacked() {
    let r = rig(main_provider());
    finished(&r).await;
    let (setup, plan) = with_runtime(&r, "0.23.2", None);
    let gate = Gate::default();
    let first = FirstLook::at(&gate);
    first.look(&setup).await;
    assert!(!gate.is_open());
    let dialled = tokio::spawn({
        let (gate, plan) = (gate.clone(), plan.clone());
        async move {
            gate.wait().await;
            plan.runtime.is_installed(&plan.runtimes_dir())
        }
    });
    let closed = gate.close();
    drop(first.take());
    let notice = setup.update(closed, quick(), &|_| {}).await;
    assert!(matches!(notice, Some(Notice::Done(_))), "{notice:?}");
    assert!(dialled.await.unwrap());
}
