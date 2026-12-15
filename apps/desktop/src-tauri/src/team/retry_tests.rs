//! A bot whose making fails after its profile exists (its preparation refused) is half-made: a retry finishes it, never
//! makes it twice, and its report replaces the failure. Over an engine whose preparation fails a set number of times.

use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

use async_trait::async_trait;
use serde_json::Value;

use super::apply::Backend;
use super::held::{Silent, apply_held, propose, retry};
use super::plan::{BotNow, Current, Op};
use super::tests::base;
use crate::error::{Error, Result};

const NOW: u64 = 1_795_689_000_000;
const ADD_KAI: &str = "bots:\n  kai:\n    role: writes the code\n";

/// Profiles made, preparations tried, and how many preparations fail before one goes through.
struct HalfMade {
    now: Mutex<Current>,
    made: AtomicU32,
    prepared: AtomicU32,
    fail: AtomicU32,
}

impl HalfMade {
    fn failing(times: u32) -> Self {
        Self {
            now: Mutex::new(base()),
            made: AtomicU32::new(0),
            prepared: AtomicU32::new(0),
            fail: AtomicU32::new(times),
        }
    }
}

#[async_trait]
impl Backend for HalfMade {
    async fn read(&self) -> Result<Current> {
        Ok(self.now.lock().unwrap().clone())
    }
    async fn run(&self, op: &Op) -> Result<()> {
        let Op::CreateBot { name, bot } = op else {
            return Ok(());
        };
        let mut now = self.now.lock().unwrap();
        // the live backend's rule: a half-made bot is finished, any other is made
        if !now.bots.get(name).is_some_and(|b| b.unfinished) {
            assert!(!now.bots.contains_key(name), "{name} was made twice");
            self.made.fetch_add(1, Ordering::SeqCst);
            now.bots.insert(
                name.clone(),
                BotNow {
                    role: bot.role.clone().unwrap_or_default(),
                    look: bot.look.clone(),
                    unfinished: true,
                    ..BotNow::default()
                },
            );
        }
        self.prepared.fetch_add(1, Ordering::SeqCst);
        if self.fail.load(Ordering::SeqCst) > 0 {
            self.fail.fetch_sub(1, Ordering::SeqCst);
            return Err(Error::Bots(
                "hx.bots.prepare_failed",
                "enabling boopis: boopis's engine could not change that bot.".into(),
            ));
        }
        if let Some(b) = now.bots.get_mut(name) {
            b.unfinished = false;
        }
        Ok(())
    }
    async fn missing_skills(&self, _: &str, _: &[String]) -> Result<Vec<String>> {
        Ok(Vec::new())
    }
}

async fn failed_once(engine: &HalfMade, house: &std::path::Path) -> String {
    let plan = propose(engine, house, ADD_KAI, "kai", None, NOW)
        .await
        .unwrap();
    let hash = plan["plan_hash"].as_str().unwrap().to_owned();
    let done = apply_held(engine, house, &hash, "gui", NOW).await.unwrap();
    assert_eq!(done["state"], "failed", "{done}");
    hash
}

fn bot_state(plan: &Value) -> String {
    plan["report"]["done"][0]["state"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

#[tokio::test]
async fn a_bot_whose_enable_failed_once_is_finished_by_the_retry_and_made_once() {
    let dir = tempfile::tempdir().unwrap();
    let engine = HalfMade::failing(1);
    let hash = failed_once(&engine, dir.path()).await;
    assert!(engine.read().await.unwrap().bots["kai"].unfinished);
    let next = retry(&engine, dir.path(), &hash, "gui", NOW + 10, &Silent)
        .await
        .unwrap();
    assert_eq!(next["state"], "applied", "{next}");
    assert_eq!(
        bot_state(&next),
        "made",
        "the retry's report replaces the failure: {next}"
    );
    assert_eq!(next["retry_of"], hash.as_str());
    assert_eq!(
        (
            engine.made.load(Ordering::SeqCst),
            engine.prepared.load(Ordering::SeqCst)
        ),
        (1, 2)
    );
    assert!(!engine.read().await.unwrap().bots["kai"].unfinished);
}

#[tokio::test]
async fn a_bot_whose_enable_failed_twice_is_finished_by_the_second_retry() {
    let dir = tempfile::tempdir().unwrap();
    let engine = HalfMade::failing(2);
    let hash = failed_once(&engine, dir.path()).await;
    // the first retry tries (it never answers with the stored failure without trying) and fails again
    let again = retry(&engine, dir.path(), &hash, "gui", NOW + 10, &Silent)
        .await
        .unwrap();
    assert_eq!(again["state"], "failed", "{again}");
    assert_eq!(
        engine.prepared.load(Ordering::SeqCst),
        2,
        "the first retry did not try"
    );
    let ok = retry(
        &engine,
        dir.path(),
        again["plan_hash"].as_str().unwrap(),
        "gui",
        NOW + 20,
        &Silent,
    )
    .await
    .unwrap();
    assert_eq!(ok["state"], "applied", "{ok}");
    assert_eq!(bot_state(&ok), "made");
    assert_eq!(
        (
            engine.made.load(Ordering::SeqCst),
            engine.prepared.load(Ordering::SeqCst)
        ),
        (1, 3)
    );
}

mod codes {
    use super::*;

    /// An engine whose making fails with `error`.
    struct Fails(fn() -> Error);

    #[async_trait]
    impl Backend for Fails {
        async fn read(&self) -> Result<Current> {
            Ok(base())
        }
        async fn run(&self, _: &Op) -> Result<()> {
            Err((self.0)())
        }
        async fn missing_skills(&self, _: &str, _: &[String]) -> Result<Vec<String>> {
            Ok(Vec::new())
        }
    }

    async fn applied(engine: &dyn Backend, house: &std::path::Path) -> (String, Value) {
        let plan = propose(engine, house, ADD_KAI, "kai", None, NOW)
            .await
            .unwrap();
        let hash = plan["plan_hash"].as_str().unwrap().to_owned();
        let done = apply_held(engine, house, &hash, "gui", NOW).await.unwrap();
        (hash, done)
    }

    #[tokio::test]
    async fn a_failed_create_bot_carries_its_catalog_code_in_the_report_the_plan_and_the_event() {
        let dir = tempfile::tempdir().unwrap();
        let engine = HalfMade::failing(1);
        let (hash, done) = applied(&engine, dir.path()).await;
        // the apply's result
        assert_eq!(
            done["report"]["done"][0]["code"], "hx.bots.prepare_failed",
            "{done}"
        );
        // the plan's file, as team_plan_get shows it
        let public = boopis_hostops::plans::PlanStore::under(dir.path())
            .public(&hash, NOW)
            .unwrap();
        assert_eq!(public["actions"][0]["code"], "hx.bots.prepare_failed");
        assert!(
            public["actions"][0]["reason"].is_string(),
            "the reason is kept as it was"
        );
        // the window's event reads the code the plan's file keeps
        let line = serde_json::json!({"type": "progress", "plan_hash": hash, "id": "a0", "action": 0, "state": "failed"});
        assert_eq!(
            crate::house::progress_code(dir.path(), &line).as_deref(),
            Some("hx.bots.prepare_failed")
        );
        // the retry's result says it again when it fails again, and not once it is made
        let next = retry(&engine, dir.path(), &hash, "gui", NOW + 10, &Silent)
            .await
            .unwrap();
        assert_eq!(next["report"]["done"][0].get("code"), None, "{next}");
    }

    #[tokio::test]
    async fn an_action_that_failed_for_a_reason_with_no_code_has_none() {
        let dir = tempfile::tempdir().unwrap();
        let engine = Fails(|| Error::Bots("hx.bots.not_a_catalog_code", "something".into()));
        let (hash, done) = applied(&engine, dir.path()).await;
        assert_eq!(done["report"]["done"][0]["state"], "failed");
        assert_eq!(done["report"]["done"][0].get("code"), None, "{done}");
        let public = boopis_hostops::plans::PlanStore::under(dir.path())
            .public(&hash, NOW)
            .unwrap();
        assert_eq!(public["actions"][0].get("code"), None);
    }
}

mod proposed_again {
    use super::*;
    use crate::team::held::reject;

    #[tokio::test]
    async fn a_plan_said_no_to_and_proposed_again_can_be_held_and_keeps_the_earlier_no() {
        let dir = tempfile::tempdir().unwrap();
        let engine = HalfMade::failing(0);
        let first = propose(&engine, dir.path(), ADD_KAI, "kai", Some("onboarding"), NOW)
            .await
            .unwrap();
        let hash = first["plan_hash"].as_str().unwrap().to_owned();
        reject(
            dir.path(),
            &hash,
            Some("make kai a reviewer instead"),
            "gui",
            NOW + 1,
        )
        .unwrap();
        // the bot proposes the very same plan: it is the same hash, open again
        let again = propose(
            &engine,
            dir.path(),
            ADD_KAI,
            "kai, again",
            Some("onboarding"),
            NOW + 2,
        )
        .await
        .unwrap();
        assert_eq!(again["plan_hash"], hash.as_str());
        assert_eq!(again["state"], "proposed", "{again}");
        let public = boopis_hostops::plans::PlanStore::under(dir.path())
            .public(&hash, NOW + 3)
            .unwrap();
        assert_eq!(public["state"], "proposed");
        assert_eq!(
            public["words"],
            Value::Null,
            "the card is not shown as answered"
        );
        assert_eq!(public["history"][0]["state"], "rejected");
        assert_eq!(public["history"][0]["words"], "make kai a reviewer instead");
        // and the hold applies it
        let done = apply_held(&engine, dir.path(), &hash, "gui", NOW + 4)
            .await
            .unwrap();
        assert_eq!(done["state"], "applied", "{done}");
    }

    #[tokio::test]
    async fn a_plan_that_lapsed_unanswered_is_open_again_when_proposed_again() {
        let dir = tempfile::tempdir().unwrap();
        let engine = HalfMade::failing(0);
        let first = propose(&engine, dir.path(), ADD_KAI, "kai", None, NOW)
            .await
            .unwrap();
        let hash = first["plan_hash"].as_str().unwrap().to_owned();
        let later = NOW + boopis_hostops::plans::TTL_MS + 1;
        let again = propose(&engine, dir.path(), ADD_KAI, "kai", None, later)
            .await
            .unwrap();
        assert_eq!(
            (again["plan_hash"].as_str(), again["state"].as_str()),
            (Some(hash.as_str()), Some("proposed"))
        );
        let public = boopis_hostops::plans::PlanStore::under(dir.path())
            .public(&hash, later)
            .unwrap();
        assert_eq!(public["history"][0]["state"], "expired");
        assert_eq!(
            apply_held(&engine, dir.path(), &hash, "gui", later + 1)
                .await
                .unwrap()["state"],
            "applied"
        );
    }
}
