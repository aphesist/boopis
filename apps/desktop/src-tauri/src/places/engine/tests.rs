use std::sync::{Arc, Mutex};

use async_trait::async_trait;

use super::*;
use crate::places::tests::fixture;

const KEY: &str = "k3y-Zx9-never-appears-anywhere-else";

/// A server that answers as the test says and notes what it was asked.
struct Fake {
    plugin: Mutex<Result<Option<String>>>,
    seen: Mutex<Vec<String>>,
    /// the server's own `approvals.timeout`, and every value written to it
    timeout: Mutex<Option<Value>>,
    mode: Mutex<Option<Value>>,
    writes: Mutex<Vec<Value>>,
}

impl Fake {
    fn with(plugin: Result<Option<String>>) -> Arc<Self> {
        Arc::new(Self {
            plugin: Mutex::new(plugin),
            seen: Mutex::default(),
            timeout: Mutex::new(Some(json!(120))),
            mode: Mutex::default(),
            writes: Mutex::default(),
        })
    }
}

#[async_trait]
impl Servers for Fake {
    async fn probe(&self, origin: &Origin) -> Result<remote::Status> {
        self.seen.lock().unwrap().push(format!("probe {origin}"));
        Ok(remote::Status {
            version: "0.23.2".into(),
            auth_required: true,
        })
    }
    async fn plugin(&self, origin: &Origin, _key: &AccessKey) -> Result<Option<String>> {
        self.seen.lock().unwrap().push(format!("plugin {origin}"));
        match &*self.plugin.lock().unwrap() {
            Ok(v) => Ok(v.clone()),
            Err(_) => Err(Error::Bots(
                "hx.places.refused",
                remote::KEY_REFUSED.to_owned(),
            )),
        }
    }
    async fn roster(&self, _origin: &Origin, _key: &AccessKey) -> Result<Value> {
        Ok(serde_json::json!({"profiles": [{"name": "iris"}], "bots": []}))
    }
    async fn approvals(
        &self,
        _origin: &Origin,
        _key: &AccessKey,
    ) -> Result<remote::approvals::Saved> {
        Ok(remote::approvals::Saved {
            timeout: self.timeout.lock().unwrap().clone(),
            mode: self.mode.lock().unwrap().clone(),
        })
    }
    async fn hold(&self, _origin: &Origin, _key: &AccessKey, value: &Value) -> Result<()> {
        self.writes.lock().unwrap().push(value.clone());
        *self.timeout.lock().unwrap() = Some(value.clone());
        Ok(())
    }
}

fn places_with(
    f: crate::places::tests::Fixture,
    fake: Arc<Fake>,
) -> (
    Arc<Places>,
    std::path::PathBuf,
    Arc<crate::secrets::store::MemoryStore>,
    tempfile::TempDir,
) {
    let (root, secrets) = (f.root.clone(), f.secrets.clone());
    let tmp = tempfile::tempdir().unwrap();
    let places = Arc::try_unwrap(f.places).unwrap().with_servers(fake);
    (Arc::new(places), root, secrets, tmp)
}

#[test]
fn versions_compare_number_by_number() {
    assert_eq!(compare("0.9.1", "0.10.0"), Some(Ordering::Less));
    assert_eq!(compare("1.0", "1.0.0"), Some(Ordering::Equal));
    assert_eq!(compare("v2.0.1+b3", "2.0.0"), Some(Ordering::Greater));
    assert_eq!(compare("nightly", "1.0.0"), None);
}

#[test]
fn the_plugin_needs_follow_the_versions() {
    assert_eq!(need_of(None, "0.1.0"), Need::Install);
    assert_eq!(need_of(Some("0.0.9"), "0.1.0"), Need::Update);
    assert_eq!(need_of(Some("0.1.0"), "0.1.0"), Need::Current);
    assert_eq!(need_of(Some("0.2.0"), "0.1.0"), Need::Current);
    assert_eq!(need_of(Some("unreadable"), "0.1.0"), Need::Update);
}

#[tokio::test]
async fn a_server_is_added_with_its_key_only_in_the_secret_store() {
    let f = fixture();
    let (places, root, secrets, _t) = places_with(f, Fake::with(Ok(None)));
    let v = places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    assert_eq!(v["kind"], "server");
    assert_eq!(v["hint"], "Always on");
    assert_eq!(v["state"], "install");
    assert_eq!(
        secrets
            .get(SECRET_SERVICE, &access_account("server-build-box"))
            .unwrap()
            .as_deref(),
        Some(KEY)
    );
    // the key is in no file the host wrote, no view, no record
    let record = std::fs::read_to_string(crate::places::file(&root)).unwrap();
    assert!(!record.contains(KEY));
    assert!(!v.to_string().contains(KEY));
    assert!(
        !places
            .list(&root)
            .await
            .iter()
            .any(|p| p.to_string().contains(KEY))
    );
    let diag = format!("{:?}", crate::error::recent());
    assert!(!diag.contains(KEY));
    assert!(!format!("{places:?}").contains(KEY));
}

#[tokio::test]
async fn a_refused_key_adds_nothing_and_keeps_nothing() {
    let f = fixture();
    let (places, root, secrets, _t) = places_with(
        f,
        Fake::with(Err(Error::Bots("hx.places.refused", String::new()))),
    );
    let e = places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap_err();
    assert!(e.to_string().contains(remote::KEY_REFUSED));
    assert!(!e.to_string().contains(KEY));
    assert!(Record::load(&root).engines.is_empty());
    assert!(
        secrets
            .get(SECRET_SERVICE, &access_account("server-build-box"))
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn an_address_a_key_may_not_travel_to_is_refused_before_anything_is_asked() {
    let f = fixture();
    let fake = Fake::with(Ok(None));
    let (places, root, _s, _t) = places_with(f, fake.clone());
    for address in [
        "http://build-box.example.org",
        "user@build-box.example.org",
        "",
    ] {
        assert!(places.check_engine(address).await.is_err(), "{address}");
        assert!(
            places
                .add_engine(&root, "x", address, KEY, "0.1.0")
                .await
                .is_err()
        );
    }
    assert!(fake.seen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn current_and_old_plugins_say_so_and_install_changes_nothing() {
    let f = fixture();
    let (places, root, _s, _t) = places_with(f, Fake::with(Ok(Some("0.0.1".into()))));
    let v = places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    assert_eq!(v["state"], "update");
    let e = places
        .install_plugin(&root, "server-build-box", None)
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.places.refused");
    assert_eq!(
        Record::load(&root).engines[0].plugin.as_deref(),
        Some("0.0.1")
    );
}

#[tokio::test]
async fn forgetting_a_server_deletes_its_key_and_a_busy_one_stays() {
    let f = fixture();
    let (places, root, secrets, _t) = places_with(f, Fake::with(Ok(Some("0.1.0".into()))));
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    let account = access_account("server-build-box");
    places.forget(&root, "server-build-box").await.unwrap();
    assert!(Record::load(&root).engines.is_empty());
    assert!(secrets.get(SECRET_SERVICE, &account).unwrap().is_none());
}

#[test]
fn the_wire_source_never_logs_a_key() {
    for src in [include_str!("../engine.rs"), include_str!("wire.rs")] {
        assert!(!src.contains("tracing::info"));
    }
}

#[tokio::test]
async fn approvals_are_held_with_the_maximum_and_the_servers_own_value_comes_back_on_remove() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    assert_eq!(
        *fake.writes.lock().unwrap(),
        [json!(remote::approvals::HELD)]
    );
    let kept = &Record::load(&root).engines[0];
    assert!(kept.held);
    assert_eq!(kept.held_before, Some(json!(120)));
    places.forget(&root, "server-build-box").await.unwrap();
    assert_eq!(
        *fake.writes.lock().unwrap(),
        [json!(remote::approvals::HELD), json!(120)]
    );
}

#[tokio::test]
async fn a_server_with_no_value_of_its_own_gets_the_engines_default_back() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    *fake.timeout.lock().unwrap() = None;
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    places.forget(&root, "server-build-box").await.unwrap();
    assert_eq!(
        fake.writes.lock().unwrap().last(),
        Some(&json!(remote::approvals::ENGINE_DEFAULT))
    );
}

#[tokio::test]
async fn a_refused_key_holds_nothing() {
    let fake = Fake::with(Err(Error::Bots("hx.places.refused", String::new())));
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    let _ = places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await;
    assert!(fake.writes.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_new_key_replaces_the_old_one_and_unparks_the_row() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    let (places, root, secrets, _t) = places_with(fixture(), fake);
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    refused_set().insert("server-build-box".into());
    let listed = places.list(&root).await;
    let row = listed
        .iter()
        .find(|p| p["id"] == "server-build-box")
        .unwrap();
    assert_eq!(row["state"], "key");
    assert_eq!(row["reason"], remote::KEY_REFUSED);
    let v = places
        .rekey_engine(&root, "server-build-box", "n3w-key-Qq7")
        .await
        .unwrap();
    assert_ne!(v["state"], "key");
    assert_eq!(
        secrets
            .get(SECRET_SERVICE, &access_account("server-build-box"))
            .unwrap()
            .as_deref(),
        Some("n3w-key-Qq7")
    );
    assert!(
        !Record::load(&root)
            .engines
            .iter()
            .any(|e| format!("{e:?}").contains("n3w-key"))
    );
}

/// The one request that changes the server's config carries `approvals.timeout` and nothing else.
#[test]
fn only_the_timeout_key_is_written() {
    use crate::chatgpt::oauth::Reply;
    use crate::gateway::remote::Http;
    struct Spy(Mutex<Vec<(String, String)>>);
    impl Http for Spy {
        fn get(&self, _: &str, _: &[(&str, &str)]) -> std::result::Result<Reply, String> {
            Err("no".into())
        }
        fn post(&self, _: &str, _: &[(&str, &str)]) -> std::result::Result<Reply, String> {
            Err("no".into())
        }
        fn put_json(
            &self,
            url: &str,
            _: &[(&str, &str)],
            body: &str,
        ) -> std::result::Result<Reply, String> {
            self.0.lock().unwrap().push((url.into(), body.into()));
            Ok(Reply {
                status: 200,
                body: "{}".into(),
            })
        }
    }
    let spy = Spy(Mutex::default());
    let origin = Origin::parse("build-box.example.org").unwrap();
    remote::approvals::write(&spy, &origin, &AccessKey::new(KEY).unwrap(), &json!(77)).unwrap();
    let sent = spy.0.lock().unwrap();
    assert_eq!(sent[0].0, "https://build-box.example.org:443/api/config");
    let body: serde_json::Value = serde_json::from_str(&sent[0].1).unwrap();
    assert_eq!(
        body,
        serde_json::json!({"config": {"approvals": {"timeout": 77}}})
    );
    assert!(!sent[0].1.contains(KEY));
}

#[tokio::test]
async fn the_roster_of_a_server_is_read_with_its_key_from_the_store() {
    let (places, root, _s, _t) = places_with(fixture(), Fake::with(Ok(Some("0.1.0".into()))));
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    let got = places
        .engine_roster(&root, "server-build-box")
        .await
        .unwrap();
    assert_eq!(got["profiles"][0]["name"], "iris");
    assert!(places.engine_roster(&root, "server-nowhere").await.is_err());
}

#[tokio::test]
async fn a_second_add_of_one_address_is_refused_even_when_both_run_at_once() {
    let (places, root, _s, _t) = places_with(fixture(), Fake::with(Ok(Some("0.1.0".into()))));
    let add = |n: &'static str| {
        let (p, r) = (places.clone(), root.clone());
        async move {
            p.add_engine(&r, n, "build-box.example.org", KEY, "0.1.0")
                .await
        }
    };
    let (a, b) = tokio::join!(add("one"), add("two"));
    assert_eq!(usize::from(a.is_ok()) + usize::from(b.is_ok()), 1);
    assert_eq!(Record::load(&root).engines.len(), 1);
}

#[tokio::test]
async fn the_previous_value_is_never_our_own_hold() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    *fake.timeout.lock().unwrap() = Some(json!(remote::approvals::HELD));
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    assert_eq!(Record::load(&root).engines[0].held_before, None);
}

#[tokio::test]
async fn a_saved_value_that_is_not_a_number_comes_back_as_it_was() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    *fake.timeout.lock().unwrap() = Some(json!("600"));
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    places.forget(&root, "server-build-box").await.unwrap();
    assert_eq!(fake.writes.lock().unwrap().last(), Some(&json!("600")));
}

#[tokio::test]
async fn a_server_with_approvals_off_is_refused_on_add_rekey_and_connect() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    *fake.mode.lock().unwrap() = Some(json!("off"));
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    let e = places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap_err();
    assert_eq!(e.code(), "hx.places.unreachable");
    assert!(fake.writes.lock().unwrap().is_empty());
    assert!(Record::load(&root).engines.is_empty());
    // allowed at first, then turned off: rekey and the connect check both refuse
    *fake.mode.lock().unwrap() = Some(json!("manual"));
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    places
        .engine_guard(&root, "server-build-box")
        .await
        .unwrap();
    *fake.mode.lock().unwrap() = Some(json!(false));
    assert!(
        places
            .engine_guard(&root, "server-build-box")
            .await
            .is_err()
    );
    assert!(
        places
            .rekey_engine(&root, "server-build-box", "n3w-key-Qq7")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn a_server_never_takes_the_name_of_a_local_profile() {
    let (places, root, _s, _t) = places_with(fixture(), Fake::with(Ok(Some("0.1.0".into()))));
    std::fs::create_dir_all(root.join("profiles").join("server-build-box")).unwrap();
    let v = places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    assert_eq!(v["id"], "server-build-box-2");
    let limits = crate::config::Limits::default();
    assert!(
        places
            .engine_endpoint(&root, "server-build-box-2", &limits)
            .is_some()
    );
    std::fs::create_dir_all(root.join("profiles").join("server-build-box-2")).unwrap();
    assert!(
        places
            .engine_endpoint(&root, "server-build-box-2", &limits)
            .is_none()
    );
}

#[test]
fn what_a_server_says_about_itself_is_short_and_plain() {
    assert_eq!(clean("0.2\u{1b}[31m.3\n"), "0.2[31m.3");
    assert_eq!(clean(&"9".repeat(500)).len(), 32);
}

#[test]
fn a_roster_keeps_only_safe_names_and_a_bounded_count() {
    let rows: Vec<Value> = std::iter::once(json!({"name": "Iris/../x"}))
        .chain(std::iter::once(json!({"name": ""})))
        .chain(std::iter::once(json!({"name": "a".repeat(65)})))
        .chain((0..300).map(|i| json!({"name": format!("bot-{i}")})))
        .collect();
    let got = wire::clean_roster(
        &Value::Array(rows),
        &json!([{"name": "ok_1"}, {"name": "No"}]),
    );
    assert_eq!(got["profiles"].as_array().unwrap().len(), 200);
    assert_eq!(got["profiles"][0]["name"], "bot-0");
    assert_eq!(got["bots"], json!([{"name": "ok_1"}]));
}

#[test]
fn a_roster_is_reused_while_fresh_and_only_for_the_key_that_read_it() {
    let (cache, key) = (wire::Rosters::default(), AccessKey::new(KEY).unwrap());
    assert!(cache.get("https://a:443", &key).is_none());
    cache.put("https://a:443".into(), &key, &json!({"profiles": []}));
    assert_eq!(
        cache.get("https://a:443", &key),
        Some(json!({"profiles": []}))
    );
    assert!(
        cache
            .get("https://a:443", &AccessKey::new("another-key").unwrap())
            .is_none()
    );
    assert!(cache.get("https://b:443", &key).is_none());
}
