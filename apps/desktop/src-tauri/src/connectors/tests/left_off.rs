use super::*;

fn failed(why: &str) -> TestReport {
    TestReport {
        error: Some(why.into()),
        ..TestReport::default()
    }
    .why()
}

#[tokio::test]
async fn one_that_does_not_connect_is_never_left_on_by_an_install_or_the_switch() {
    let r = rig();
    r.hermes.st().test = Some(failed("Connection closed"));
    let request = req(
        SourceKind::Command,
        &[("name", "mine"), ("command", "tool"), ("args", "serve")],
    );
    let on = || r.hermes.st().servers["mine"]["enabled"] != json!(false);
    let report = r
        .engine
        .install(&request, &hash(&request), &BTreeMap::new(), None)
        .await
        .unwrap();
    let test = report.test.unwrap();
    assert!(!on() && test.switched_off, "an install: {test:?}");
    assert_eq!(test.code.as_deref(), Some("hx.connectors.stopped"));

    let test = r.engine.set_enabled("mine", true).await.unwrap().unwrap();
    assert!(!on() && !test.ok, "the switch: {test:?}");

    r.hermes.st().servers.get_mut("mine").unwrap()["enabled"] = json!(true);
    let test = r.engine.test("mine").await.unwrap();
    assert!(
        !test.ok && !test.switched_off && on(),
        "a test asks: {test:?}"
    );

    r.engine.set_enabled("mine", false).await.unwrap();
    r.hermes.st().test = None;
    assert!(r.engine.test("mine").await.unwrap().ok);
    assert!(!on(), "a test alone never switches one on");
    assert!(
        r.engine
            .set_enabled("mine", true)
            .await
            .unwrap()
            .unwrap()
            .ok
            && on()
    );
}

#[tokio::test]
async fn one_that_only_owes_its_sign_in_stays_on() {
    let r = rig();
    r.hermes.st().test = Some(TestReport {
        signin_needed: true,
        ..failed("OAuth authentication required")
    });
    oauth_server(&r).await;
    assert!(!r.engine.test("linear").await.unwrap().switched_off);
    assert!(
        r.engine
            .set_enabled("linear", true)
            .await
            .unwrap()
            .is_some()
    );
    assert!(r.engine.list().await.unwrap()[0].enabled);
}

#[test]
fn a_form_numbers_its_fields_in_the_order_they_are_filled_in() {
    let order = |source| {
        let form = crate::connectors::inputs::inputs_form(source, None).unwrap();
        let mut all: Vec<(u64, String)> = form.schema.0["properties"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(k, f)| (f["x-order"].as_u64().unwrap(), k.clone()))
            .collect();
        all.sort();
        all.into_iter().map(|(_, k)| k).collect::<Vec<_>>()
    };
    assert_eq!(
        order(SourceKind::Command),
        ["name", "command", "args", "env", "key_env"]
    );
    assert_eq!(
        order(SourceKind::Url),
        ["name", "url", "auth", "key_header", "headers", "client_id"]
    );
}
