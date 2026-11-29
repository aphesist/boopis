//! The onboarding's host side: the ledger keeps each answer as given, the places are what exists, the names are the
//! account's, the connector is picked by its fixed rule, and `propose` resolves with the plan the main bot's turn proposed.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use boopis_hostops::Refusal;
use boopis_hostops::plans::Proposal;
use serde_json::{Value, json};

use super::names::{Names, from_gecos, from_passwd};
use super::{Asker, HERE, Item, JOB, Ledger, ask_text, connector, places, propose};
use crate::house::House;

const NOW: u64 = 1_764_400_000_000;

fn ledger() -> (tempfile::TempDir, Ledger) {
    let tmp = tempfile::tempdir().unwrap();
    let l = Ledger::under(&tmp.path().join("house"));
    (tmp, l)
}

#[test]
fn an_empty_ledger_has_no_answers_and_no_part() {
    let (_tmp, l) = ledger();
    let s = l.read();
    assert_eq!(s.bots, None, "an install that never started the bot part");
    assert_eq!(s.answers, super::Answers::default());
    assert_eq!(s.view()["capability"], "onboarding-v1");
    assert_eq!(s.view()["setup"], Value::Null, "nothing is being set up");
}

#[test]
fn each_answer_is_kept_as_it_was_given() {
    let (tmp, l) = ledger();
    l.answer(
        "goals",
        &json!(["Code and reviews", "Data and reports"]),
        NOW,
    )
    .unwrap();
    l.answer("place", &json!(HERE), NOW).unwrap();
    l.answer("name", &json!("Sam Rivera"), NOW).unwrap();
    l.answer("bots", &json!("later"), NOW).unwrap();
    // read back from the file, as the next start does
    let again = Ledger::under(&tmp.path().join("house")).read();
    assert_eq!(
        again.answers.goals.as_deref(),
        Some(&["Code and reviews".to_owned(), "Data and reports".to_owned()][..])
    );
    assert_eq!(again.answers.place.as_deref(), Some("here"));
    assert_eq!(again.answers.name.as_deref(), Some("Sam Rivera"));
    assert_eq!(again.bots.as_deref(), Some("later"));
    assert_eq!(again.version, 1);
    assert!(again.updated_at.is_some());
    l.answer("name", &json!(""), NOW).unwrap();
    assert_eq!(
        l.read().answers.name.as_deref(),
        Some(""),
        "no name is an answer too"
    );
}

#[cfg(unix)]
#[test]
fn the_ledger_is_private_and_written_whole() {
    use std::os::unix::fs::PermissionsExt;
    let (tmp, l) = ledger();
    l.answer("bots", &json!("todo"), NOW).unwrap();
    let path = tmp.path().join("house/onboarding.json");
    assert_eq!(
        std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
    let leftovers: Vec<_> = std::fs::read_dir(tmp.path().join("house"))
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
        .collect();
    assert!(leftovers.is_empty());
}

#[test]
fn what_does_not_fit_a_step_is_refused_and_changes_nothing() {
    let (_tmp, l) = ledger();
    for (step, value) in [
        ("goals", json!("Code")),
        ("goals", json!([""])),
        ("goals", json!(["a", "b", "c", "d", "e", "f", "g"])),
        ("place", json!("a-container")),
        ("place", json!(3)),
        ("name", json!(["Sam"])),
        ("name", json!("x".repeat(65))),
        ("name", json!("Sam\nRivera")),
        ("bots", json!("finished")),
        ("colour", json!("red")),
    ] {
        let e = l.answer(step, &value, NOW).unwrap_err();
        assert_eq!(e.code, "hx.invalid_params", "{step} {value}");
        assert!(e.message.split_whitespace().count() <= 10, "{}", e.message);
    }
    assert_eq!(l.read(), super::State::default());
}

#[test]
fn goals_repeated_are_kept_once() {
    let (_tmp, l) = ledger();
    l.answer(
        "goals",
        &json!(["Code and reviews", " Code and reviews "]),
        NOW,
    )
    .unwrap();
    assert_eq!(l.read().answers.goals.unwrap(), ["Code and reviews"]);
}

#[test]
fn only_this_computer_is_offered_and_recommended() {
    let p = places();
    assert_eq!(
        p.len(),
        1,
        "no container place: nothing runs bots in one yet"
    );
    assert_eq!(p[0]["id"], "here");
    assert_eq!(p[0]["label"], "This computer");
    assert_eq!(p[0]["recommended"], true);
    assert!(p[0]["hint"].as_str().unwrap().split_whitespace().count() <= 10);
}

#[test]
fn names_come_from_the_account_s_entry() {
    let passwd = "root:x:0:0:root:/root:/bin/bash\n\
                  sam:x:1000:1000:Sam Rivera,,,:/home/sam:/bin/bash\n\
                  bare:x:1001:1001::/home/bare:/bin/sh\n\
                  amp:x:1002:1002:& the Builder:/home/amp:/bin/sh\n";
    assert_eq!(
        from_passwd(passwd, 1000),
        Some(Names {
            full: Some("Sam Rivera".into()),
            login: Some("sam".into())
        })
    );
    assert_eq!(
        from_passwd(passwd, 1001),
        Some(Names {
            full: None,
            login: Some("bare".into())
        })
    );
    assert_eq!(
        from_passwd(passwd, 1002).unwrap().full.as_deref(),
        Some("Amp the Builder")
    );
    assert_eq!(from_passwd(passwd, 4242), None);
    assert_eq!(from_gecos(",,,", "sam"), None);
}

#[tokio::test]
async fn the_names_of_this_account_are_read_without_failing() {
    let n = super::names::read().await;
    for name in [&n.full, &n.login].into_iter().flatten() {
        assert!(!name.trim().is_empty() && !name.contains('\n'));
    }
}

fn catalog() -> Vec<Item> {
    let item = |id: &str, name: &str, cats: &[&str], stars: u64| Item {
        id: id.into(),
        name: name.into(),
        categories: cats.iter().map(|c| (*c).to_owned()).collect(),
        stars,
    };
    vec![
        item("context7", "Context7", &["docs", "code"], 65_246),
        item("github", "GitHub", &["code", "devops"], 34_660),
        item("exa", "Exa", &["web", "research"], 5_254),
        item("notion", "Notion", &["docs", "productivity"], 4_721),
    ]
}

fn plan(fragment: &str) -> Value {
    json!({"fragment": fragment})
}

#[test]
fn a_connector_a_bot_of_the_plan_names_comes_first() {
    let p = plan(
        "version: 1\nbots:\n  kai:\n    role: Writes code\n    connectors:\n      - name: github\n        command: npx\n",
    );
    assert_eq!(
        connector(&p, &catalog()),
        Some(json!({"id": "github", "name": "GitHub", "why": "kai uses it."}))
    );
}

#[test]
fn otherwise_the_roles_words_meet_the_collection_s_names_and_categories() {
    // a name beats a category
    let p = plan("version: 1\nbots:\n  kai:\n    role: Reviews GitHub pull requests and code\n");
    assert_eq!(connector(&p, &catalog()).unwrap()["id"], "github");
    // a category tie goes to the most stars
    let p = plan("version: 1\nbots:\n  kai:\n    role: Writes and reviews code\n");
    assert_eq!(
        connector(&p, &catalog()),
        Some(json!({"id": "context7", "name": "Context7", "why": "For kai's code work."}))
    );
    let p = plan("version: 1\nbots:\n  iris:\n    role: Does research for the posts\n");
    assert_eq!(connector(&p, &catalog()).unwrap()["id"], "exa");
}

#[test]
fn a_plan_whose_bots_say_nothing_the_collection_knows_gets_none() {
    for f in [
        "version: 1\nbots:\n  nina:\n    role: Keeps the calendar\n",
        "version: 1\n",
        "not: [yaml",
        "",
    ] {
        assert_eq!(connector(&plan(f), &catalog()), None, "{f}");
    }
    assert_eq!(connector(&json!({}), &catalog()), None);
}

#[test]
fn the_collection_is_the_store_s_own() {
    let all = super::collection();
    assert!(
        all.iter()
            .any(|i| i.id == "github" && i.categories.contains(&"code".to_owned()))
    );
    let p = plan("version: 1\nbots:\n  kai:\n    role: Writes and reviews code\n");
    let picked = connector(&p, &all).unwrap();
    assert!(
        all.iter().any(|i| i.id == picked["id"]),
        "never one outside the collection"
    );
    assert!(picked["why"].as_str().unwrap().split_whitespace().count() <= 10);
}

/// The main bot as far as `propose` reaches it: its turn calls `house_propose_team`, which reaches the host's `team.plan`,
/// which stores the plan and says so (`House::changed`), as `house::LiveOps` does.
struct Bot {
    house: Arc<House>,
    asked: Mutex<Vec<(String, String)>>,
    /// The job its plan names.
    job: Option<&'static str>,
    /// It answers without proposing anything.
    silent: bool,
}

#[async_trait]
impl Asker for Bot {
    async fn ask(&self, bot: &str, text: &str, _submission_id: &str) -> Result<(), Refusal> {
        self.asked
            .lock()
            .unwrap()
            .push((bot.to_owned(), text.to_owned()));
        if self.silent {
            return Ok(());
        }
        let (house, job) = (self.house.clone(), self.job);
        // the turn runs after the message is accepted, as the engine's does
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(20)).await;
            // first another job's plan, then this one's
            for (j, what) in [(Some("other"), "a"), (job, "b")] {
                let p = Proposal {
                    base_export_hash: "e".repeat(64),
                    actions: vec![
                        json!({"mark": "+", "target": format!("bot {what}"), "what": "make it", "op": {"create_bot": what}}),
                    ],
                    reason: "A starter team".into(),
                    fragment: "version: 1\n".into(),
                    merged: "version: 1\n".into(),
                    job_id: j.map(str::to_owned),
                    ..Proposal::default()
                };
                let made = house.plans().propose(&p, NOW).unwrap();
                house.changed(made["plan_hash"].as_str().unwrap(), "proposed");
            }
        });
        Ok(())
    }
}

fn house() -> (tempfile::TempDir, Arc<House>, Ledger) {
    let tmp = tempfile::tempdir().unwrap();
    let h = House::new(tmp.path(), None);
    let l = Ledger::under(h.dir());
    (tmp, h, l)
}

#[tokio::test]
async fn propose_is_a_turn_of_the_main_bot_and_resolves_with_its_plan_of_the_onboarding_job() {
    let (_tmp, h, l) = house();
    let bot = Bot {
        house: h.clone(),
        asked: Mutex::new(Vec::new()),
        job: Some(JOB),
        silent: false,
    };
    let goals = ["Code and reviews".to_owned()];
    let hash = propose(&l, &h, &bot, true, &goals, Duration::from_secs(5))
        .await
        .unwrap();
    let asked = bot.asked.lock().unwrap().clone();
    assert_eq!(asked, [("boopis".to_owned(), ask_text(&goals))]);
    assert!(asked[0].1.contains("starter team") && asked[0].1.contains("Job: onboarding"));
    let doc = h.plans().get(&hash).unwrap();
    assert_eq!(doc["job_id"], JOB);
    assert_eq!(doc["state"], "proposed", "applying stays the owner's hold");
    let listed = h.plans().list(true, NOW);
    assert!(
        listed.iter().any(|p| p["plan_hash"] == hash.as_str()),
        "it is in the plans list"
    );
    let kept = l.read();
    assert_eq!(kept.plan.as_deref(), Some(hash.as_str()));
    assert_eq!(kept.answers.goals.unwrap(), goals);
}

#[tokio::test]
async fn propose_waits_no_longer_than_it_is_told() {
    let (_tmp, h, l) = house();
    let bot = Bot {
        house: h.clone(),
        asked: Mutex::new(Vec::new()),
        job: None,
        silent: true,
    };
    let e = propose(
        &l,
        &h,
        &bot,
        true,
        &["Data and reports".to_owned()],
        Duration::from_millis(200),
    )
    .await
    .unwrap_err();
    assert_eq!(e.code, "hx.host.unavailable");
    assert_eq!(l.read().plan, None);
}

#[tokio::test]
async fn a_plan_of_another_job_is_never_taken_for_the_onboarding_s() {
    let (_tmp, h, l) = house();
    let bot = Bot {
        house: h.clone(),
        asked: Mutex::new(Vec::new()),
        job: Some("someone-else"),
        silent: false,
    };
    let e = propose(
        &l,
        &h,
        &bot,
        true,
        &["Code and reviews".to_owned()],
        Duration::from_millis(400),
    )
    .await
    .unwrap_err();
    assert_eq!(e.code, "hx.host.unavailable");
}

#[tokio::test]
async fn propose_asks_nothing_without_the_main_bot_or_a_goal() {
    let (_tmp, h, l) = house();
    let bot = Bot {
        house: h.clone(),
        asked: Mutex::new(Vec::new()),
        job: Some(JOB),
        silent: false,
    };
    let e = propose(
        &l,
        &h,
        &bot,
        false,
        &["Code".to_owned()],
        Duration::from_secs(1),
    )
    .await
    .unwrap_err();
    assert_eq!(e.code, "hx.bots.not_found");
    let e = propose(&l, &h, &bot, true, &[], Duration::from_secs(1))
        .await
        .unwrap_err();
    assert_eq!(e.code, "hx.invalid_params");
    assert!(bot.asked.lock().unwrap().is_empty());
}
