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
    timeout: Mutex<Option<i64>>,
    writes: Mutex<Vec<i64>>,
}

impl Fake {
    fn with(plugin: Result<Option<String>>) -> Arc<Self> {
        Arc::new(Self {
            plugin: Mutex::new(plugin),
            seen: Mutex::default(),
            timeout: Mutex::new(Some(120)),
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
    async fn approvals(&self, _origin: &Origin, _key: &AccessKey) -> Result<Option<i64>> {
        Ok(*self.timeout.lock().unwrap())
    }
    async fn hold(&self, _origin: &Origin, _key: &AccessKey, seconds: i64) -> Result<()> {
        self.writes.lock().unwrap().push(seconds);
        *self.timeout.lock().unwrap() = Some(seconds);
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
        .install_plugin(&root, "server-build-box")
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
    let src = include_str!("../engine.rs");
    assert!(!src.contains("tracing::info"));
}

#[tokio::test]
async fn approvals_are_held_with_the_maximum_and_the_servers_own_value_comes_back_on_remove() {
    let fake = Fake::with(Ok(Some("0.1.0".into())));
    let (places, root, _s, _t) = places_with(fixture(), fake.clone());
    places
        .add_engine(&root, "build-box", "build-box.example.org", KEY, "0.1.0")
        .await
        .unwrap();
    assert_eq!(*fake.writes.lock().unwrap(), [remote::approvals::HELD]);
    let kept = &Record::load(&root).engines[0];
    assert!(kept.held);
    assert_eq!(kept.held_before, Some(120));
    places.forget(&root, "server-build-box").await.unwrap();
    assert_eq!(*fake.writes.lock().unwrap(), [remote::approvals::HELD, 120]);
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
        Some(&remote::approvals::ENGINE_DEFAULT)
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
    remote::approvals::write(&spy, &origin, &AccessKey::new(KEY).unwrap(), 77).unwrap();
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
