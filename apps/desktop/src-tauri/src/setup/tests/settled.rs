//! An answer moments after a full pass does not ask the engine again what that pass settled (steps 0 to 4), unless a file those
//! steps depend on changed; the restart step's own check still asks the engine before setup is called done.

use super::*;

fn disable_boopis(r: &Rig) {
    let mut list = r.fake.plugins.lock().unwrap();
    list.retain(|p| p.name != "boopis");
    list.push(PluginEntry {
        name: "boopis".into(),
        enabled: false,
    });
}

fn boopis_enabled(r: &Rig) -> bool {
    r.fake
        .plugins
        .lock()
        .unwrap()
        .iter()
        .any(|p| p.name == "boopis" && p.enabled)
}

#[tokio::test]
async fn an_answer_moments_later_reuses_what_the_first_pass_settled() {
    let r = rig(main_provider());
    std::fs::write(r.fake.home.join("config.yaml"), "model: {}\n").unwrap();
    let setup = r.setup();
    let first = setup.advance(None).await.unwrap();
    assert_eq!(
        first.form.as_ref().map(|f| f.form_id.as_str()),
        Some("setup.ladder")
    );
    // the engine changes behind setup's back, its file untouched: the settled lines come back without asking it
    disable_boopis(&r);
    let second = setup.advance(None).await.unwrap();
    assert_eq!(second.steps.len(), first.steps.len());
    assert!(!boopis_enabled(&r), "the plugin step ran again");
    // the restart step's check asks the engine before setup is done, so what changed behind its back is still caught
    assert!(setup.verify().await.is_err());
}

#[tokio::test]
async fn a_changed_settings_file_runs_the_whole_pass_again() {
    let r = rig(main_provider());
    std::fs::write(r.fake.home.join("config.yaml"), "model: {}\n").unwrap();
    let setup = r.setup();
    setup.advance(None).await.unwrap();
    disable_boopis(&r);
    std::fs::write(r.fake.home.join("config.yaml"), "model: {}\nplugins: {}\n").unwrap();
    setup.advance(None).await.unwrap();
    assert!(
        boopis_enabled(&r),
        "the plugin step ran and enabled boopis again"
    );
}

#[tokio::test]
async fn each_remaining_step_tells_the_window_it_starts() {
    let r = rig(main_provider());
    let (sink, seen) = collecting();
    let setup = r.setup().with_progress(sink);
    setup.advance(None).await.unwrap();
    let told = seen.lock().unwrap().clone();
    assert!(told.iter().any(|p| p.step == "models"), "{told:?}");
    assert!(
        told.iter()
            .filter(|p| p.step != "runtime")
            .all(|p| p.read == 0 && p.total == 0)
    );
}

#[tokio::test]
async fn an_old_decline_is_read_as_not_yet_applied_and_the_settings_are_applied() {
    let r = rig(json!({"providers": {}}));
    let file = super::super::state::path(&r.fake.home);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(
        &file,
        json!({"schema_version": super::super::state::VERSION, "consent": "declined"}).to_string(),
    )
    .unwrap();
    assert_eq!(
        super::super::state::load(&r.fake.home).unwrap().consent,
        super::super::state::Consent::Declined,
        "the old file reads"
    );
    let s = r.setup().advance(None).await.unwrap();
    assert_eq!(state_of(&s, "config"), StepState::Done);
    assert_ne!(
        s.form.as_ref().map(|f| f.form_id.as_str()),
        Some("setup.config")
    );
    assert_eq!(
        r.fake
            .config_get("tools.tool_search.enabled")
            .await
            .unwrap()
            .unwrap(),
        json!("off")
    );
    assert_eq!(
        super::super::state::load(&r.fake.home).unwrap().consent,
        super::super::state::Consent::Granted
    );
    // the three settings were written by the step
    let keys: Vec<String> = r.fake.sets.lock().unwrap().clone();
    for key in [
        "tools.tool_search.enabled",
        "delegation.backend",
        "plugins.entries.boopis.allow_gateway_injection",
    ] {
        assert!(keys.iter().any(|k| k == key), "{key} in {keys:?}");
    }
}
