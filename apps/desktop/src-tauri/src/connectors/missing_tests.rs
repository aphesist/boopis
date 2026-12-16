//! A connector asked for a bot a plan has not made yet: no home, no gateway, so nothing waits for one (the first run's chat
//! reviews a bot's connector before the team is built).

use std::sync::Arc;
use std::time::{Duration, Instant};

use super::engine::{Engine, Opener};
use super::ops::{GatewayMcp, McpOps};
use super::plan::{Request, SourceKind};
use crate::error::Result;
use crate::secrets::store::MemoryStore;

struct NoBrowser;

impl Opener for NoBrowser {
    fn open(&self, _: &str) -> Result<()> {
        Ok(())
    }
}

fn missing_bot() -> (tempfile::TempDir, GatewayMcp) {
    let dir = tempfile::tempdir().unwrap();
    let env = crate::hermes::Environment {
        hermes_home: Some(dir.path().to_string_lossy().into_owned()),
        ..Default::default()
    };
    let sup = Arc::new(crate::hermes::Supervisor::new(
        env,
        crate::config::Limits::default(),
    ));
    let home = dir.path().join("profiles").join("kai");
    (dir, GatewayMcp::new(sup, home))
}

#[tokio::test]
async fn a_review_for_a_bot_not_made_yet_answers_at_once() {
    let (_dir, ops) = missing_bot();
    let engine = Engine::new(
        Arc::new(ops),
        Arc::new(MemoryStore::default()),
        Arc::new(NoBrowser),
        crate::config::Limits::default(),
    );
    // a connector that needs a key: its review asks how many turns run, which a missing profile answers with none
    let request = Request {
        source: SourceKind::Catalog,
        values: [("connector", "firecrawl"), ("variant", "package")]
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect(),
    };
    let began = Instant::now();
    let review = engine.review(&request).await.unwrap();
    assert!(
        began.elapsed() < Duration::from_secs(1),
        "{:?}",
        began.elapsed()
    );
    assert!(!review.plan_hash.is_empty());
}

#[tokio::test]
async fn every_question_to_a_bot_not_made_yet_ends_at_once() {
    let (_dir, ops) = missing_bot();
    let began = Instant::now();
    assert_eq!(
        ops.running_turns().await.unwrap(),
        0,
        "no turn can run in a profile that is not there"
    );
    let e = ops.list().await.unwrap_err();
    assert_eq!(e.code(), "hx.bots.not_found");
    let e = ops.test("context7").await.unwrap_err();
    assert_eq!(e.code(), "hx.bots.not_found");
    assert!(
        began.elapsed() < Duration::from_secs(1),
        "{:?}",
        began.elapsed()
    );
}
