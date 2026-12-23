use super::*;

#[tokio::test]
async fn the_check_says_what_the_provider_said_and_only_a_refused_key_is_not_kept() {
    let cases: Vec<(
        std::result::Result<Reply, String>,
        ProviderStatus,
        Option<&str>,
    )> = vec![
        (listing(&["a"]), ProviderStatus::Connected, None),
        (
            answer(401, r#"{"error":"no"}"#),
            ProviderStatus::Error,
            Some("hx.provider.key_rejected"),
        ),
        (
            answer(403, "forbidden"),
            ProviderStatus::Error,
            Some("hx.provider.key_rejected"),
        ),
        (
            Err("timed out".into()),
            ProviderStatus::Error,
            Some("hx.provider.unreachable"),
        ),
        (answer(404, "not found"), ProviderStatus::Saved, None),
        (answer(200, "<html></html>"), ProviderStatus::Saved, None),
    ];
    for (reply, status, code) in cases {
        let r = rig(vec![reply]);
        let s = r.svc.set_key("deepseek.key", KEY).await.unwrap();
        assert_eq!(s.status, status);
        assert_eq!(s.code.as_deref(), code);
        assert!(s.is_consistent());
        let refused = code == Some("hx.provider.key_rejected");
        assert_eq!(
            kept(&r.store, "provider.deepseek").is_none(),
            refused,
            "only a refused key is not kept"
        );
        let listed = r.svc.list().await.unwrap();
        let row = listed.iter().find(|s| s.way == "deepseek.key").unwrap();
        let want = match status {
            ProviderStatus::Error if refused => ProviderStatus::NeedsKey,
            ProviderStatus::Error => ProviderStatus::Saved,
            other => other,
        };
        assert_eq!(row.status, want, "what the page reads next says the same");
        assert_eq!(row.checked_at.is_some(), !refused);
    }
}

#[tokio::test]
async fn a_refused_key_changes_nothing_and_leaves_the_engine_alone() {
    let r = rig(vec![answer(401, "{}"), answer(401, "{}")]);
    let s = r.svc.set_key("openai.key", KEY).await.unwrap();
    assert_eq!(s.code.as_deref(), Some("hx.provider.key_rejected"));
    assert!(r.fake.sets().is_empty());
    assert!(r.fake.idle_restarts.lock().unwrap().is_empty());
    assert!(kept(&r.store, "provider.openai-api").is_none());
    r.store
        .set(
            "boopis.provider.openai-api",
            "api_key",
            "the-one-that-works",
        )
        .unwrap();
    r.svc.set_key("openai.key", KEY).await.unwrap();
    assert_eq!(
        kept(&r.store, "provider.openai-api").as_deref(),
        Some("the-one-that-works")
    );
}

#[tokio::test]
async fn a_key_nobody_checked_is_not_said_to_be_connected_until_it_is() {
    let r = rig(vec![answer(401, "{}"), listing(&["m"])]);
    r.store
        .set("boopis.provider.deepseek", "api_key", KEY)
        .unwrap();
    let row = async || {
        let all = r.svc.list().await.unwrap();
        all.into_iter().find(|s| s.way == "deepseek.key").unwrap()
    };
    let before = row().await;
    assert_eq!(
        (before.status, before.checked_at),
        (ProviderStatus::Saved, None)
    );
    r.svc.check_saved_key("deepseek.key").await.unwrap();
    let refused = row().await;
    assert_eq!(refused.code.as_deref(), Some("hx.provider.key_rejected"));
    assert_eq!(kept(&r.store, "provider.deepseek").as_deref(), Some(KEY));
    r.svc.check_saved_key("deepseek.key").await.unwrap();
    assert_eq!(row().await.status, ProviderStatus::Connected);
    assert!(r.fake.idle_restarts.lock().unwrap().is_empty());
    r.svc.remove("deepseek.key").await.unwrap();
    r.store
        .set("boopis.provider.deepseek", "api_key", "another")
        .unwrap();
    assert_eq!(
        row().await.status,
        ProviderStatus::Saved,
        "what was said of the key before it says nothing of this one"
    );
    assert_eq!(
        r.svc.check_saved_key("zai.key").await.unwrap_err().code(),
        "hx.provider.not_found"
    );
}
