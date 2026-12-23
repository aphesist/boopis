use super::*;
use crate::hermes::GatewayOwner;

const CLAUDE: &str = super::super::providers::CLAUDE_SUBSCRIPTION;

fn ahead(config: Value) -> Rig {
    let r = rig(config);
    r.fake
        .ahead
        .store(true, std::sync::atomic::Ordering::SeqCst);
    *r.fake.owner.lock().unwrap() = GatewayOwner::Nobody;
    r.claude.signed_in("2.1.300");
    r.fake.bundled_claude();
    r
}

fn starts(r: &Rig) -> usize {
    let log = r.fake.gateway.lock().unwrap();
    log.iter().filter(|l| l.starts_with("start:")).count()
}

async fn asked(r: &Rig) -> super::super::Status {
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    tokio::task::yield_now().await;
    s
}

async fn choose(r: &Rig) -> super::super::Status {
    r.setup()
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": CLAUDE}),
            json!({}),
        )))
        .await
        .unwrap()
}

#[tokio::test]
async fn the_engine_starts_once_while_the_model_is_asked_and_the_settings_are_in_before_setup_is_done()
 {
    let r = ahead(json!({}));
    let s = asked(&r).await;
    assert_eq!(
        state_of(&s, "config"),
        StepState::Pending,
        "not in yet, and not said to be"
    );
    assert_eq!(state_of(&s, "hx"), StepState::Pending);
    assert!(r.fake.sets.lock().unwrap().is_empty());

    let s = choose(&r).await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(state_of(&s, "config"), StepState::Done);
    assert_eq!(state_of(&s, "hx"), StepState::Done);
    for (key, want) in [
        ("tools.tool_search.enabled", json!("off")),
        ("delegation.backend", json!("boopis")),
        (
            "plugins.entries.boopis.allow_gateway_injection",
            json!(true),
        ),
    ] {
        assert_eq!(r.fake.config_get(key).await.unwrap(), Some(want), "{key}");
    }
    assert!(r.fake.config_get("model.default").await.unwrap().is_some());
    assert_eq!((starts(&r), *r.fake.restarts.lock().unwrap()), (1, 0));
}

#[tokio::test]
async fn a_setting_the_engine_refuses_blocks_setup_and_is_never_said_to_be_in() {
    let r = ahead(json!({}));
    asked(&r).await;
    *r.fake.refuses.lock().unwrap() = Some("delegation.backend");
    let s = choose(&r).await;
    assert!(!s.done);
    assert_eq!(state_of(&s, "config"), StepState::Blocked);
    assert!(s.receipt.is_none());
}

#[tokio::test]
async fn an_engine_that_did_not_start_ahead_or_is_gone_is_started_by_setup() {
    let r = ahead(json!({}));
    *r.fake.starts_fail.lock().unwrap() = true;
    asked(&r).await;
    assert!(choose(&r).await.done);
    assert_eq!(*r.fake.restarts.lock().unwrap(), 1);

    let r = ahead(json!({}));
    asked(&r).await;
    r.setup().early_start_is_over().await;
    *r.fake.owner.lock().unwrap() = GatewayOwner::Nobody;
    assert!(choose(&r).await.done);
    assert_eq!(*r.fake.restarts.lock().unwrap(), 1);
}

#[tokio::test]
async fn a_key_given_after_the_early_start_still_restarts_the_engine() {
    let mut config = main_provider();
    config["model"] = json!({});
    let r = ahead(config);
    asked(&r).await;
    let pick = answer("setup.ladder", json!({"choice": "main/fake-a"}), json!({}));
    let s = r.setup().advance(Some(pick)).await.unwrap();
    assert_eq!(s.form.unwrap().form_id, "setup.credential.main");
    let key = answer("setup.credential.main", json!({}), json!({"value": KEY}));
    assert!(r.setup().advance(Some(key)).await.unwrap().done);
    assert_eq!(*r.fake.restarts.lock().unwrap(), 1);
}
