//! The user's own programs in setup: the xAI ways that are not a key, with the grok program (ADR-0039), and the agy program
//! (ADR-0071). A child of the setup tests, for their rig.

use super::*;

/// Look at the user's `grok` through `grok` (the field is the setup engine's own; only its tests set it).
fn with_grok(mut setup: Setup, grok: Arc<FakeGrok>) -> Setup {
    setup.grok = grok;
    setup
}

/// Look at the user's `agy` through `agy`.
fn with_agy(mut setup: Setup, agy: Arc<FakeAgy>) -> Setup {
    setup.agy = agy;
    setup
}

/// What the plugin's `agy models` might list: effort in the slug, other labs' models beside Gemini's.
fn agy_catalogue(r: &Rig) {
    *r.fake.gemini_models.lock().unwrap() = models(&[
        "gemini-3.8-flash-low",
        "gemini-4-neon-high",
        "gemini-4-hydrogen-low",
        "gemini-4-carbon-high",
        "claude-opus-4-6-thinking",
    ]);
}

// ---- ADR-0039: the xAI ways that are not a key (the SuperGrok sign-in, the user's own grok program)

use crate::xai::cli::{GrokCli, Probe as GrokProbe, State as GrokState};

struct FakeGrok(Mutex<GrokProbe>);

#[async_trait]
impl GrokCli for FakeGrok {
    async fn probe(&self) -> GrokProbe {
        self.0.lock().unwrap().clone()
    }
}

fn grok(state: GrokState) -> Arc<FakeGrok> {
    Arc::new(FakeGrok(Mutex::new(crate::xai::cli::assess(
        state != GrokState::NotInstalled,
        Some("grok 1.0.41"),
        (state == GrokState::SignedIn).then_some("You are logged in with SuperGrok"),
    ))))
}

fn xai_rig_with(r: &Rig, signed_in: bool, program: &Arc<FakeGrok>) -> Setup {
    let xai = crate::xai::Xai::new(
        r.store.clone(),
        Arc::new(NoNetwork),
        crate::xai::Timing::app(),
    );
    if signed_in {
        r.store.set("boopis.xai", "access_token", "at").unwrap();
        r.store.set("boopis.xai", "refresh_token", "rt").unwrap();
    }
    with_grok(r.setup().with_xai(Arc::new(xai)), program.clone())
}

/// "Change models" with a Setup that knows the xAI sign-in and the grok program, then the pick.
async fn choose_with(r: &Rig, setup: Setup, choice: &str) -> crate::setup::Status {
    r.setup().reopen_models().unwrap();
    let s = setup.advance(None).await.unwrap();
    assert_eq!(s.form.as_ref().unwrap().form_id, "setup.ladder");
    let a = answer("setup.ladder", json!({"choice": choice}), json!({}));
    setup.advance(Some(a)).await.unwrap()
}

#[tokio::test]
async fn the_models_question_offers_the_program_only_while_the_supergrok_sign_in_is_not_in_use() {
    // signed out: both are offered
    let r = rig(json!({}));
    let program = grok(GrokState::SignedIn);
    let form = {
        let setup = xai_rig_with(&r, false, &program);
        setup.advance(None).await.unwrap();
        setup.advance(None).await.unwrap().form.unwrap()
    };
    let ids = enum_of(&form, "choice");
    assert!(
        ids.contains(&"xai-subscription".to_owned()) && ids.contains(&"grok-cli".to_owned()),
        "{ids:?}"
    );
    assert!(ids.contains(&"xai".to_owned()), "the key way stays");

    // signed in: the program is not offered
    let r = rig(json!({}));
    let form = {
        let setup = xai_rig_with(&r, true, &program);
        setup.advance(None).await.unwrap();
        setup.advance(None).await.unwrap().form.unwrap()
    };
    let ids = enum_of(&form, "choice");
    assert!(ids.contains(&"xai-subscription".to_owned()));
    assert!(!ids.contains(&"grok-cli".to_owned()), "{ids:?}");
}

#[tokio::test]
async fn the_supergrok_choice_asks_for_the_sign_in_then_writes_its_own_route_once_grok_is_on() {
    let r = rig(json!({}));
    let program = grok(GrokState::SignedOut);
    at_models(&r).await;
    // not signed in: the card's form, with the sign-in named (never a command)
    let s = choose_with(&r, xai_rig_with(&r, false, &program), "xai-subscription").await;
    let form = s.form.unwrap();
    assert_eq!(form.form_id, "setup.xai");
    assert_eq!(form.signin.as_ref().unwrap().provider, "xai");
    assert!(
        form.body.contains("API key"),
        "the way out of a refusal is named"
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // signed in, Grok off: nothing is written, and the line says why
    let s = choose_with(&r, xai_rig_with(&r, true, &program), "xai-subscription").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(s.receipt.unwrap().lines.join("\n").contains("turn on Grok"));

    // Grok on: the ladder and the default model are the sign-in's provider, and nothing names the key's
    let mut st = crate::setup::state::load(&r.fake.home).unwrap();
    st.set_heavy("grok", true);
    crate::setup::state::save(&r.fake.home, &st).unwrap();
    let s = choose_with(&r, xai_rig_with(&r, true, &program), "xai-subscription").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "xai-oauth/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("xai-oauth"))
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("grok-4.7"))
    );
    // no key or token in the configuration
    let cfg = r.fake.config.lock().unwrap().to_string();
    assert!(!cfg.contains("\"at\"") && !cfg.contains("\"rt\""), "{cfg}");

    // switching to the key way rewrites the route whole: no tier is left naming the sign-in
    r.store.set("boopis.provider.xai", "api_key", KEY).unwrap();
    assert!(choose_again(&r, "xai").await.done);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "xai/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("xai"))
    );
}

#[tokio::test]
async fn the_program_choice_looks_at_grok_says_how_to_install_it_and_writes_its_own_route() {
    let r = rig(json!({}));
    at_models(&r).await;
    // not installed: the install command, no sign-in button (grok does its own login)
    let missing = grok(GrokState::NotInstalled);
    let form = choose_with(&r, xai_rig_with(&r, false, &missing), "grok-cli")
        .await
        .form
        .unwrap();
    assert_eq!(form.form_id, "setup.grok");
    assert!(form.title.contains("Install"));
    assert!(form.body.contains("grok login") && form.body.contains("x.ai/cli/install"));
    assert!(form.signin.is_none());
    // installed, signed out
    let out = grok(GrokState::SignedOut);
    let form = choose_with(&r, xai_rig_with(&r, false, &out), "grok-cli")
        .await
        .form
        .unwrap();
    assert!(
        form.title.contains("Sign in") && form.contents.iter().any(|c| c.1.contains("grok login"))
    );

    // ready, but the engine lacks the plugin: said plainly
    let ready = grok(GrokState::SignedIn);
    r.setup().reopen_models().unwrap();
    let setup = xai_rig_with(&r, false, &ready);
    setup.advance(None).await.unwrap();
    let e = setup
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "grok-cli"}),
            json!({}),
        )))
        .await;
    assert!(
        format!("{e:?}").contains("subscription_unavailable") || e.is_err(),
        "{e:?}"
    );
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "grok-acp".into(),
        enabled: false,
    });
    // ready, plugin present but off: it is enabled (the user chose it just now), Grok off writes no ladder
    let s = choose_with(&r, xai_rig_with(&r, false, &ready), "grok-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(
        r.fake
            .plugins
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.name == "grok-acp" && p.enabled)
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // Grok on: the ladder is grok-acp's
    let mut st = crate::setup::state::load(&r.fake.home).unwrap();
    st.set_heavy("grok", true);
    crate::setup::state::save(&r.fake.home, &st).unwrap();
    let s = choose_with(&r, xai_rig_with(&r, false, &ready), "grok-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [{"name": "grok", "model": "grok-acp/grok-4.7"}]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("grok-acp"))
    );
}

// ---- ADR-0071: the user's own agy, Google's Antigravity program

struct FakeAgy(Mutex<crate::providers::agy::Probe>, Option<Vec<String>>);

#[async_trait]
impl crate::providers::agy::AgyCli for FakeAgy {
    async fn probe(&self) -> crate::providers::agy::Probe {
        self.0.lock().unwrap().clone()
    }
    async fn models(&self) -> Option<Vec<String>> {
        self.1.clone()
    }
}

fn agy(state: crate::providers::agy::State) -> Arc<FakeAgy> {
    use crate::providers::agy::State;
    Arc::new(FakeAgy(
        Mutex::new(crate::providers::agy::assess(
            state != State::NotInstalled,
            Some(if state == State::OldVersion {
                "1.2.9"
            } else {
                "agy 1.2.11"
            }),
            Some(state == State::SignedIn),
        )),
        None,
    ))
}

#[tokio::test]
async fn with_the_owner_s_real_agy_list_the_ladder_is_hydrogen_then_neon_at_medium_effort_and_never_claude()
 {
    let r = rig(json!({}));
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "antigravity-agy".into(),
        enabled: true,
    });
    *r.fake.gemini_models.lock().unwrap() = models(&["gemini-3.8-flash-low"]);
    at_models(&r).await;
    let listed = crate::providers::agy::parse_models(crate::providers::agy::OWNER_S_MODELS);
    let signed_in = || {
        let probe = crate::providers::agy::assess(true, Some("1.5.31"), Some(true));
        Arc::new(FakeAgy(Mutex::new(probe), Some(listed.clone())))
    };
    let s = choose_with(&r, with_agy(r.setup(), signed_in()), "antigravity-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "hydrogen", "model": "antigravity-agy/gemini-4-hydrogen-medium"},
            {"name": "neon", "model": "antigravity-agy/gemini-4-neon-medium"}
        ]}),
        "the program's own list, not the engine's; Claude and the orchestrators stay pickable by name only"
    );
    let mut st = crate::setup::state::load(&r.fake.home).unwrap();
    st.set_heavy("carbon", true);
    crate::setup::state::save(&r.fake.home, &st).unwrap();
    assert!(
        choose_with(&r, with_agy(r.setup(), signed_in()), "antigravity-cli")
            .await
            .done
    );
    let tiers = r.fake.config_get(LADDER).await.unwrap().unwrap();
    assert_eq!(
        tiers["tiers"][2],
        json!({"name": "carbon", "model": "antigravity-agy/gemini-4-carbon-medium"})
    );
    assert_eq!(tiers["tiers"].as_array().unwrap().len(), 3);
}

#[tokio::test]
async fn the_agy_choice_looks_at_the_program_places_the_launcher_and_writes_a_gemini_ladder_on_it()
{
    use crate::providers::agy::State;
    let r = rig(json!({}));
    agy_catalogue(&r);
    let form = at_models(&r).await.form.unwrap();
    let ids = enum_of(&form, "choice");
    assert_eq!(
        ids.contains(&"antigravity-cli".to_owned()),
        !cfg!(windows),
        "offered on Linux and macOS: {ids:?}"
    );
    assert!(ids.contains(&"gemini".to_owned()), "the key way stays");

    // not installed: Google's install command and agy's own sign-in, never a sign-in button
    let form = choose_with(
        &r,
        with_agy(r.setup(), agy(State::NotInstalled)),
        "antigravity-cli",
    )
    .await
    .form
    .unwrap();
    assert_eq!(form.form_id, "setup.agy");
    assert!(form.title.contains("Install"));
    assert!(
        form.body.contains("agy login")
            && form
                .contents
                .iter()
                .any(|c| c.1.contains("https://antigravity.google/cli/install.sh"))
    );
    assert!(form.signin.is_none());
    // signed out, and too old
    let form = choose_with(
        &r,
        with_agy(r.setup(), agy(State::SignedOut)),
        "antigravity-cli",
    )
    .await
    .form
    .unwrap();
    assert!(form.title.contains("Sign in") && form.contents.iter().any(|c| c.1 == "`agy login`"));
    let form = choose_with(
        &r,
        with_agy(r.setup(), agy(State::OldVersion)),
        "antigravity-cli",
    )
    .await
    .form
    .unwrap();
    assert!(form.title.contains("Update") && form.body.contains("1.2.10"));
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // signed in, but the engine does not carry the plugin: said plainly, nothing written
    let ready = agy(State::SignedIn);
    r.setup().reopen_models().unwrap();
    let setup = with_agy(r.setup(), ready.clone());
    setup.advance(None).await.unwrap();
    let e = setup
        .advance(Some(answer(
            "setup.ladder",
            json!({"choice": "antigravity-cli"}),
            json!({}),
        )))
        .await;
    assert!(
        format!("{e:?}").contains("subscription_unavailable") || e.is_err(),
        "{e:?}"
    );
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());

    // carried and off: enabled, the launcher placed, the ladder Hydrogen then Neon on antigravity-agy (Carbon is heavy)
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "antigravity-agy".into(),
        enabled: false,
    });
    let s = choose_with(&r, with_agy(r.setup(), ready.clone()), "antigravity-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(
        r.fake
            .plugins
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.name == "antigravity-agy" && p.enabled)
    );
    if cfg!(unix) {
        let launcher = crate::providers::agy::launcher_path(&r.fake.home);
        assert_eq!(
            std::fs::read_to_string(launcher).unwrap(),
            crate::providers::agy::launcher_script()
        );
    }
    assert_eq!(
        r.fake.config_get(LADDER).await.unwrap().unwrap(),
        json!({"tiers": [
            {"name": "hydrogen", "model": "antigravity-agy/gemini-4-hydrogen-low"},
            {"name": "neon", "model": "antigravity-agy/gemini-4-neon-high"}
        ]})
    );
    assert_eq!(
        r.fake.config_get("model.provider").await.unwrap(),
        Some(json!("antigravity-agy"))
    );
    assert_eq!(
        r.fake.config_get("model.default").await.unwrap(),
        Some(json!("gemini-4-hydrogen-low"))
    );

    // Carbon on: it joins after Neon, from what agy lists
    let mut st = crate::setup::state::load(&r.fake.home).unwrap();
    st.set_heavy("carbon", true);
    crate::setup::state::save(&r.fake.home, &st).unwrap();
    assert!(
        choose_with(&r, with_agy(r.setup(), ready.clone()), "antigravity-cli")
            .await
            .done
    );
    let tiers = r.fake.config_get(LADDER).await.unwrap().unwrap();
    assert_eq!(
        tiers["tiers"][2],
        json!({"name": "carbon", "model": "antigravity-agy/gemini-4-carbon-high"})
    );

    // a program that lists no frontier Gemini: nothing is written, and the line says governed mode is unavailable on it
    let r = rig(json!({}));
    r.fake.plugins.lock().unwrap().push(PluginEntry {
        name: "antigravity-agy".into(),
        enabled: true,
    });
    *r.fake.gemini_models.lock().unwrap() = models(&["gemini-3.8-flash-low", "claude-sonnet-4-6"]);
    at_models(&r).await;
    let s = choose_with(&r, with_agy(r.setup(), ready), "antigravity-cli").await;
    assert!(s.done, "{:?}", s.steps);
    assert!(r.fake.config_get(LADDER).await.unwrap().is_none());
    assert!(
        s.receipt
            .unwrap()
            .lines
            .join("\n")
            .contains("governed mode is unavailable on it")
    );
}

#[tokio::test]
async fn a_supergrok_sign_in_is_in_the_engine_before_its_models_are_asked_for() {
    let r = rig(json!({}));
    r.fake
        .ahead
        .store(true, std::sync::atomic::Ordering::SeqCst);
    let mut state = super::super::state::load(&r.fake.home).unwrap();
    state.set_heavy("grok", true);
    super::super::state::save(&r.fake.home, &state).unwrap();
    r.fake.another_engine();
    *r.fake.until_it_looks.lock().unwrap() = Some(vec!["grok-4.6".into()]);
    let setup = xai_rig_with(&r, true, &grok(GrokState::NotInstalled));
    let s = choose_with(&r, setup, "xai-subscription").await;
    let receipt = s.receipt.unwrap().lines.join("\n");
    assert!(!receipt.contains("lists no"), "{receipt}");
    assert_eq!(*r.fake.restarts.lock().unwrap(), 1);
}

#[tokio::test]
async fn the_models_question_offers_chatgpt_and_gemini_after_the_free_choices() {
    let r = rig(json!({}));
    let form = at_models(&r).await.form.unwrap();
    let ids = enum_of(&form, "choice");
    assert_eq!(
        &ids[..7],
        [
            "free",
            "openrouter-free",
            "anthropic",
            "claude-subscription",
            "chatgpt-subscription",
            "openai-key",
            "gemini"
        ]
    );
    let names = &form.schema.0["properties"]["choice"]["enumNames"];
    assert_eq!(
        names[4],
        "ChatGPT subscription (sign in with your ChatGPT account)"
    );
    assert_eq!(names[5], "OpenAI (an API key from the OpenAI platform)");
    assert_eq!(names[6], "Gemini (a free API key from Google AI Studio)");
    assert_eq!(
        form.schema.0["properties"]["choice"]["default"], "free",
        "free stays the default"
    );
    assert!(!form.body.contains("Hermes"), "{}", form.body);
    assert!(
        !form
            .body
            .to_ascii_lowercase()
            .contains("sign in with google"),
        "Gemini is a key, not a sign-in"
    );
}
