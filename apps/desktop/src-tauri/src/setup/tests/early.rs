use super::*;
use crate::hermes::GatewayOwner;

const CLAUDE: &str = super::super::providers::CLAUDE_SUBSCRIPTION;

impl Fake {
    pub(super) async fn slow_early(&self, what: &str) {
        let slow = *self.early_slow.lock().unwrap() == what;
        let under_way = super::super::early::slot(self.home.clone())
            .try_lock()
            .is_err();
        if slow && under_way {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        }
    }

    pub(super) fn note_links(&self) {
        let mut links = self.links.lock().unwrap();
        if let Some(open) = links.0.as_ref().map(crate::endpoint::Gate::is_open) {
            links.1.push(open);
            if open {
                self.config.lock().unwrap()["hosted_rooms"] = json!({"profiles": {"boopis": "/b"}});
            }
        }
    }
}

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

async fn started(r: &Rig) {
    drop(super::super::early::slot(r.fake.home.clone()).lock().await);
}

fn restarts(r: &Rig) -> u32 {
    *r.fake.restarts.lock().unwrap()
}

async fn pick(r: &Rig, choice: &str) -> super::super::Status {
    let picked = answer("setup.ladder", json!({"choice": choice}), json!({}));
    r.setup().advance(Some(picked)).await.unwrap()
}

async fn asked(r: &Rig) -> super::super::Status {
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    tokio::task::yield_now().await;
    s
}

fn settings_line(s: &super::super::Status) -> &str {
    &s.steps.iter().find(|x| x.id == "config").unwrap().detail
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
    assert_eq!(settings_line(&s), "3 settings to change");
    started(&r).await;
    assert_eq!(
        *r.fake.sets.lock().unwrap(),
        ["plugins.entries.boopis.settings.hx_path"],
        "the engine asks for hx as it starts, so that is in before it"
    );

    let s = choose(&r).await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(state_of(&s, "config"), StepState::Done);
    assert_eq!(settings_line(&s), "3 settings changed");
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
async fn an_answer_given_before_the_early_start_has_written_does_not_restart_the_engine() {
    let r = ahead(json!({}));
    *r.fake.early_slow.lock().unwrap() = "writes";
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    assert_eq!(starts(&r), 0, "the start is on its way");
    pick(&r, super::super::providers::LATER).await;
    assert_eq!((starts(&r), restarts(&r)), (1, 0));
}

#[tokio::test]
async fn the_early_start_does_not_wait_for_the_engines_list_of_plugins() {
    let r = ahead(json!({}));
    *r.fake.early_slow.lock().unwrap() = "list";
    asked(&r).await;
    tokio::time::timeout(std::time::Duration::from_millis(700), started(&r))
        .await
        .expect("the engine started while its list was still being read");
    assert_eq!(starts(&r), 1);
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
    started(&r).await;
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

#[tokio::test]
async fn an_engine_that_could_not_be_told_where_hx_is_does_not_start_ahead() {
    let r = ahead(json!({}));
    *r.fake.refuses.lock().unwrap() = Some("plugins.entries.boopis.settings.hx_path");
    asked(&r).await;
    started(&r).await;
    assert_eq!(starts(&r), 0);
    *r.fake.refuses.lock().unwrap() = None;
    assert!(choose(&r).await.done);
    assert_eq!(restarts(&r), 1);
}

#[tokio::test]
async fn a_chatgpt_sign_in_is_in_the_engine_before_its_models_are_asked_for() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.until_it_looks.lock().unwrap() = Some(vec!["gpt-6-sol".into(), "gpt-5.5".into()]);
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into()];
    let s = pick(&r, "chatgpt-subscription").await;
    assert_eq!(s.form.unwrap().form_id, "setup.chatgpt");
    sign_in_to_chatgpt(&r);
    let again = answer("setup.chatgpt", json!({}), json!({}));
    let s = r.setup().advance(Some(again)).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(!receipt.contains("lists no"), "{receipt}");
    assert!(r.fake.config_get("model.default").await.unwrap().is_some());
    assert_eq!(restarts(&r), 1, "once, before the models were asked for");
}

#[tokio::test]
async fn a_chatgpt_sign_in_restarts_an_engine_whose_start_was_not_noted() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.launched.lock().unwrap() = None;
    *r.fake.until_it_looks.lock().unwrap() = Some(vec!["gpt-6-sol".into(), "gpt-5.5".into()]);
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into()];
    pick(&r, "chatgpt-subscription").await;
    sign_in_to_chatgpt(&r);
    let again = answer("setup.chatgpt", json!({}), json!({}));
    let s = r.setup().advance(Some(again)).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert!(!s.receipt.unwrap().lines.join("\n").contains("lists no"));
    assert_eq!(restarts(&r), 1);
}

#[tokio::test]
async fn a_key_whose_wiring_was_already_there_restarts_the_engine() {
    let env = crate::secrets::refs::SecretRef::provider_key("main").env_name();
    let mut config = main_provider();
    config["providers"]["main"]["key_env"] = json!(env);
    config["secrets"] =
        json!({"boopis_host": {"enabled": true, "env": {env: "secret://provider.main/api_key"}}});
    let r = ahead(config);
    asked(&r).await;
    started(&r).await;
    pick(&r, "main/fake-a").await;
    let before = r.fake.sets.lock().unwrap().len();
    let key = answer("setup.credential.main", json!({}), json!({"value": KEY}));
    assert!(r.setup().advance(Some(key)).await.unwrap().done);
    let wrote = r.fake.sets.lock().unwrap()[before..].to_vec();
    assert!(
        wrote
            .iter()
            .all(|k| !k.contains("secrets") && !k.contains("providers.")),
        "{wrote:?}"
    );
    assert_eq!(restarts(&r), 1);
}

#[tokio::test]
async fn a_program_the_engine_is_only_told_of_as_it_starts_restarts_it() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.child.lock().unwrap() = "/home/u/.nvm/bin/claude".into();
    assert!(choose(&r).await.done);
    assert_eq!(restarts(&r), 1);
}

#[tokio::test]
async fn a_restart_someone_else_asked_for_meanwhile_is_not_forgotten() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    let mut kept = super::super::state::load(&r.fake.home).unwrap();
    assert!(
        !kept.restart_pending,
        "the early start is what it waited for"
    );
    kept.restart_pending = true;
    super::super::state::save(&r.fake.home, &kept).unwrap();
    assert!(choose(&r).await.done);
    assert_eq!(restarts(&r), 1);
}

#[tokio::test]
async fn an_early_start_vouches_for_no_engine_that_came_after_it() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    r.fake.another_engine();
    assert!(choose(&r).await.done);
    assert_eq!(restarts(&r), 1);
}

#[tokio::test]
async fn an_openai_key_is_in_the_engine_before_its_models_are_asked_for() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.until_it_looks.lock().unwrap() = Some(vec!["gpt-5.5".into()]);
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into()];
    let form = pick(&r, "openai-key").await.form.unwrap();
    let key = answer(&form.form_id, json!({}), json!({"value": KEY}));
    let s = r.setup().advance(Some(key)).await.unwrap();
    assert!(s.done, "{:?}", s.steps);
    assert!(!s.receipt.unwrap().lines.join("\n").contains("lists no"));
    assert_eq!(restarts(&r), 1);
}

async fn with_nothing_left_to_write(provider: &str) -> Rig {
    let var = crate::secrets::refs::builtin_provider_env(provider).unwrap();
    let r = ahead(json!({}));
    let hx = super::super::install::hx_target(&r.fake.home);
    *r.fake.config.lock().unwrap() = json!({
        "tools": {"tool_search": {"enabled": "off"}},
        "delegation": {"backend": "boopis"},
        "plugins": {"entries": {"boopis": {
            "allow_gateway_injection": true, "settings": {"hx_path": hx.display().to_string()}
        }}},
        "secrets": {"boopis_host": {
            "enabled": true, "env": {var: format!("secret://provider.{provider}/api_key")}
        }},
    });
    asked(&r).await;
    started(&r).await;
    assert_eq!((starts(&r), restarts(&r)), (1, 0));
    r
}

#[tokio::test]
async fn a_key_with_nothing_else_to_write_is_not_said_to_be_ready_on_an_engine_without_it() {
    for choice in ["anthropic", "xai"] {
        let r = with_nothing_left_to_write(choice).await;
        let form = pick(&r, choice).await.form.unwrap();
        let key = answer(&form.form_id, json!({}), json!({"value": KEY}));
        let s = r.setup().advance(Some(key)).await.unwrap();
        assert!(s.done, "{:?}", s.steps);
        assert!(r.fake.sets.lock().unwrap().is_empty(), "{choice}");
        assert_eq!(restarts(&r), 1, "{choice}");
    }
}

#[tokio::test]
async fn a_provider_chosen_again_ends_no_work_when_the_engine_has_its_key() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into()];
    let form = pick(&r, "openai-key").await.form.unwrap();
    let key = answer(&form.form_id, json!({}), json!({"value": KEY}));
    assert!(r.setup().advance(Some(key)).await.unwrap().done);
    let (once, sets) = (restarts(&r), r.fake.sets.lock().unwrap().len());

    let again = async |token: &str| {
        *r.fake.vouched.lock().unwrap() = None;
        r.store
            .set("boopis.connector.github", "token", token)
            .unwrap();
        r.setup().reopen_models().unwrap();
        r.setup().advance(None).await.unwrap();
        assert!(pick(&r, "openai-key").await.done);
    };
    again("a").await;
    assert_eq!(
        restarts(&r),
        once,
        "another secret changed; this provider's did not"
    );
    assert_eq!(r.fake.sets.lock().unwrap().len(), sets);

    *r.fake.launched.lock().unwrap() = None;
    r.store
        .set("boopis.provider.openai-api", "api_key", "another")
        .unwrap();
    again("b").await;
    assert_eq!(
        restarts(&r),
        once + 1,
        "when the engine started is not known, so it may lack the new key"
    );
}

#[tokio::test]
async fn another_secret_and_a_bots_room_end_no_work_when_the_same_provider_is_chosen_again() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into()];
    let form = pick(&r, "openai-key").await.form.unwrap();
    let key = answer(&form.form_id, json!({}), json!({"value": KEY}));
    assert!(r.setup().advance(Some(key)).await.unwrap().done);
    let (once, sets) = (restarts(&r), r.fake.sets.lock().unwrap().len());

    r.store
        .set("boopis.connector.github", "token", "a")
        .unwrap();
    r.fake.config.lock().unwrap()["hosted_rooms"] = json!({"profiles": {"scout": "/bots/scout"}});
    r.setup().reopen_models().unwrap();
    r.setup().advance(None).await.unwrap();
    assert!(pick(&r, "openai-key").await.done);
    assert!(r.fake.vouched.lock().unwrap().is_some());
    assert_eq!(r.fake.sets.lock().unwrap().len(), sets);
    assert_eq!(restarts(&r), once);
}

#[tokio::test]
async fn a_provider_whose_key_changed_since_the_engine_started_is_given_a_new_engine() {
    let r = ahead(json!({}));
    asked(&r).await;
    started(&r).await;
    *r.fake.chatgpt_models.lock().unwrap() = vec!["gpt-6.2-astra".into()];
    let form = pick(&r, "openai-key").await.form.unwrap();
    let key = answer(&form.form_id, json!({}), json!({"value": KEY}));
    assert!(r.setup().advance(Some(key)).await.unwrap().done);
    let once = restarts(&r);
    *r.fake.vouched.lock().unwrap() = None;
    r.store
        .set("boopis.provider.openai-api", "api_key", "another")
        .unwrap();
    r.setup().reopen_models().unwrap();
    r.setup().advance(None).await.unwrap();
    assert!(pick(&r, "openai-key").await.done);
    assert_eq!(restarts(&r), once + 1);
}

#[tokio::test]
async fn skipping_the_model_lets_the_app_in_once_and_ends_nothing_it_starts() {
    for (another, restarted) in [(false, 0), (true, 1)] {
        let r = ahead(json!({}));
        asked(&r).await;
        started(&r).await;
        if another {
            r.fake.another_engine();
        }
        let gate = crate::endpoint::Gate::default();
        r.fake.links.lock().unwrap().0 = Some(gate.clone());
        let picked = answer("setup.ladder", json!({"choice": "later"}), json!({}));
        let setup = r.setup().with_links(gate.clone());
        let s = setup.advance(Some(picked)).await.unwrap();
        assert!(s.done, "{:?}", s.steps);
        assert!(r.fake.config.lock().unwrap()["hosted_rooms"].is_object());
        assert_eq!(restarts(&r), restarted);
        let links = r.fake.links.lock().unwrap().1.clone();
        let (restart, free) = links.split_at(restarted as usize);
        assert!(restart.iter().all(|open| !open), "{links:?}");
        assert!(
            !free.is_empty() && free.iter().all(|open| *open),
            "{links:?}"
        );
        assert!(gate.is_open());
    }
}
