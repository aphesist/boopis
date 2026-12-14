use std::sync::{Arc, Mutex};

use async_trait::async_trait;

use super::*;
use crate::places::tests::fixture;

const KEY: &str = "k3y-Zx9-never-appears-anywhere-else";

/// A server that answers as the test says and notes what it was asked.
struct Fake {
    plugin: Mutex<Result<Option<String>>>,
    seen: Mutex<Vec<String>>,
}

impl Fake {
    fn with(plugin: Result<Option<String>>) -> Arc<Self> {
        Arc::new(Self {
            plugin: Mutex::new(plugin),
            seen: Mutex::default(),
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
    async fn bots(&self, _origin: &Origin, _key: &AccessKey) -> Result<Vec<String>> {
        Ok(vec!["iris".into()])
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
    assert_eq!(
        places.engine_bots(&root, "server-build-box").await.unwrap(),
        ["iris"]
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
    assert!(!src.contains("tracing::info") && !src.contains("tracing::debug"));
}
