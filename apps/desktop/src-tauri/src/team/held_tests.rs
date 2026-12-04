//! `team::held` over the made-up engine (`team::tests::Model`): team-ops.md acceptance tests 1 to 7.

use serde_json::Value;

use super::apply::Backend;
use std::sync::Mutex;

use super::held::{Progress, apply_held, apply_held_with, propose, reject, retry, undo};
use super::plan::{Action, Op};
use super::spec::Bot;
use super::tests::{Model, base};

const NOW: u64 = 1_795_689_000_000;

fn house() -> (tempfile::TempDir, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let house = dir.path().join("house");
    (dir, house)
}

fn plans_in(house: &std::path::Path) -> usize {
    std::fs::read_dir(house.join("plans")).map_or(0, Iterator::count)
}

const ADD_KAI: &str = "bots:\n  kai:\n    role: writes the code\n";

#[tokio::test]
async fn a_plan_adding_one_bot_is_stored_once_by_its_hash() {
    let (_d, house) = house();
    let model = Model::new(base());
    let a = propose(&model, &house, ADD_KAI, "a coder", Some("j1"), NOW)
        .await
        .unwrap();
    assert_eq!(a["state"], "proposed");
    let actions = a["plan"]["actions"].as_array().unwrap();
    assert_eq!(actions.len(), 1, "{a}");
    assert_eq!(
        (actions[0]["mark"].as_str(), actions[0]["target"].as_str()),
        (Some("+"), Some("bot kai"))
    );
    let b = propose(&model, &house, ADD_KAI, "a coder", Some("j1"), NOW + 1)
        .await
        .unwrap();
    assert_eq!(a["plan_hash"], b["plan_hash"]);
    assert_eq!(plans_in(&house), 1);
    assert!(model.ran().is_empty(), "a plan changes nothing");
}

#[tokio::test]
async fn a_fragment_that_fails_the_check_or_names_a_file_is_refused() {
    let (_d, house) = house();
    let model = Model::new(base());
    let bad = "bots:\n  kai: {}\nrooms:\n  build:\n    members: [kai]\n";
    let r = propose(&model, &house, bad, "r", None, NOW)
        .await
        .unwrap_err();
    assert_eq!(r.code, "hx.invalid_params");
    let r = propose(
        &model,
        &house,
        "bots:\n  kai:\n    soul: ../../.ssh/id_rsa\n",
        "r",
        None,
        NOW,
    )
    .await
    .unwrap_err();
    assert_eq!(r.code, "hx.invalid_params");
    assert_eq!(plans_in(&house), 0);
}

#[tokio::test]
async fn the_hold_applies_after_a_snapshot_and_keeps_the_report() {
    let (dir, house) = house();
    let model = Model::new(base());
    let a = propose(&model, &house, ADD_KAI, "a coder", None, NOW)
        .await
        .unwrap();
    let h = a["plan_hash"].as_str().unwrap();
    let done = apply_held(&model, &house, h, "gui", NOW).await.unwrap();
    assert_eq!(done["state"], "applied", "{done}");
    assert_eq!(done["answered_by"]["surface"], "gui");
    assert_eq!(model.ran(), ["CreateBot"]);
    assert_eq!(
        std::fs::read_dir(house.join("snapshots")).unwrap().count(),
        1
    );
    let answers = std::fs::read_to_string(dir.path().join("audit/client-answers.jsonl")).unwrap();
    assert!(answers.contains("\"choice\":\"apply\"") && answers.contains(h));
    // A second hold of the same plan does nothing.
    assert_eq!(
        apply_held(&model, &house, h, "gui", NOW)
            .await
            .unwrap_err()
            .code,
        "hx.team.plan_not_open"
    );
    assert_eq!(model.ran().len(), 1);
}

#[tokio::test]
async fn a_team_that_changed_after_planning_is_stale() {
    let (_d, house) = house();
    let model = Model::new(base());
    let a = propose(&model, &house, ADD_KAI, "a coder", None, NOW)
        .await
        .unwrap();
    model
        .run(&Op::CreateBot {
            name: "zed".into(),
            bot: Bot::default(),
        })
        .await
        .unwrap();
    let before = model.ran().len();
    let r = apply_held(&model, &house, a["plan_hash"].as_str().unwrap(), "gui", NOW)
        .await
        .unwrap_err();
    assert_eq!(r.code, "hx.team.plan_stale");
    assert_eq!(model.ran().len(), before, "nothing applied");
    let stored: Value = serde_json::from_slice(
        &std::fs::read(
            house
                .join("plans")
                .join(format!("{}.json", a["plan_hash"].as_str().unwrap())),
        )
        .unwrap(),
    )
    .unwrap();
    assert_eq!(stored["state"], "expired");
}

#[tokio::test]
async fn a_plan_file_edited_on_disk_is_tampered() {
    let (_d, house) = house();
    let model = Model::new(base());
    let a = propose(&model, &house, ADD_KAI, "a coder", None, NOW)
        .await
        .unwrap();
    let h = a["plan_hash"].as_str().unwrap();
    let path = house.join("plans").join(format!("{h}.json"));
    let text = std::fs::read_to_string(&path)
        .unwrap()
        .replace("\"kai\"", "\"evil\"");
    std::fs::write(&path, text).unwrap();
    let r = apply_held(&model, &house, h, "gui", NOW).await.unwrap_err();
    assert_eq!(r.code, "hx.team.plan_tampered");
    assert!(model.ran().is_empty());
}

#[tokio::test]
async fn an_undo_plans_the_way_back_and_its_hold_restores_the_team() {
    let (_d, house) = house();
    let model = Model::new(base());
    let before = super::held::actions_json(&super::plan::plan(
        &super::export::export(&model.read_now()).team,
        &model.read_now(),
        true,
    ));
    assert!(before.is_empty());
    let frag = "bots:\n  kai:\n    role: codes\n  ana:\n    role: tests\nrooms:\n  build:\n    members: [kai, ana]\n";
    let a = propose(&model, &house, frag, "a team", None, NOW)
        .await
        .unwrap();
    let h = a["plan_hash"].as_str().unwrap().to_owned();
    apply_held(&model, &house, &h, "gui", NOW).await.unwrap();
    let snapshot_export = super::export::export(&base()).team;
    let back = undo(&model, &house, &h, "gui", NOW + 10).await.unwrap();
    assert_eq!(back["state"], "proposed", "{back}");
    let marks: Vec<&str> = back["plan"]["actions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["mark"].as_str().unwrap())
        .collect();
    assert!(
        marks.iter().all(|m| *m == "-") && marks.len() == 3,
        "{back}"
    );
    assert!(
        back["plan"]["notes"]
            .as_array()
            .unwrap()
            .iter()
            .any(|n| n.as_str().unwrap().contains("permanent"))
    );
    let undone = apply_held(
        &model,
        &house,
        back["plan_hash"].as_str().unwrap(),
        "gui",
        NOW + 20,
    )
    .await
    .unwrap();
    assert_eq!(undone["state"], "applied", "{undone}");
    assert_eq!(
        super::export::export(&model.read_now()).team,
        snapshot_export
    );
}

#[tokio::test]
async fn a_rejected_plan_keeps_the_words_and_cannot_be_applied() {
    let (_d, house) = house();
    let model = Model::new(base());
    let a = propose(&model, &house, ADD_KAI, "a coder", None, NOW)
        .await
        .unwrap();
    let h = a["plan_hash"].as_str().unwrap();
    let r = reject(&house, h, Some("not this week"), "gui", NOW).unwrap();
    assert_eq!(
        (r["state"].as_str(), r["words"].as_str()),
        (Some("rejected"), Some("not this week"))
    );
    assert_eq!(
        apply_held(&model, &house, h, "gui", NOW)
            .await
            .unwrap_err()
            .code,
        "hx.team.plan_not_open"
    );
}

/// One step told: the plan's hash, the action's place, its state, and why.
type Step = (String, usize, String, Option<String>);

/// What an apply told, to read back.
#[derive(Default)]
struct Told {
    steps: Mutex<Vec<Step>>,
    followed: Mutex<Vec<(String, String)>>,
}

impl Progress for Told {
    fn successor(&self, hash: &str, retry_of: &str) {
        self.followed
            .lock()
            .unwrap()
            .push((hash.to_owned(), retry_of.to_owned()));
    }

    fn step(
        &self,
        hash: &str,
        index: usize,
        _: &Action,
        state: &'static str,
        reason: Option<&str>,
    ) {
        self.steps.lock().unwrap().push((
            hash.to_owned(),
            index,
            state.to_owned(),
            reason.map(str::to_owned),
        ));
    }
}

impl Told {
    /// The states one action went through, in order.
    fn of(&self, hash: &str, index: usize) -> Vec<String> {
        self.steps
            .lock()
            .unwrap()
            .iter()
            .filter(|(h, i, ..)| h == hash && *i == index)
            .map(|(_, _, s, _)| s.clone())
            .collect()
    }
}

const THREE: &str = "bots:\n  kai:\n    role: writes the code\n  pixel:\n    role: edits videos\n  sage:\n    role: researches\n";

#[tokio::test]
async fn a_bot_with_no_look_is_given_one_the_card_and_the_made_bot_share() {
    let (_d, house) = house();
    let model = Model::new(base());
    let a = propose(&model, &house, THREE, "a team", Some("onboarding"), NOW)
        .await
        .unwrap();
    let actions = a["plan"]["actions"].as_array().unwrap();
    assert_eq!(actions.len(), 3, "{a}");
    let looks: Vec<(String, String)> = actions
        .iter()
        .map(|x| {
            (
                x["look"]["shape"].as_str().unwrap().to_owned(),
                x["look"]["color"].as_str().unwrap().to_owned(),
            )
        })
        .collect();
    assert_eq!(
        looks
            .iter()
            .collect::<std::collections::BTreeSet<_>>()
            .len(),
        3,
        "no two planned bots wear one look: {looks:?}"
    );
    assert_eq!(
        actions
            .iter()
            .map(|x| x["name"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["kai", "pixel", "sage"]
    );
    // the same plan asked again is the same plan: the looks were not rolled again
    let again = propose(&model, &house, THREE, "a team", Some("onboarding"), NOW + 1)
        .await
        .unwrap();
    assert_eq!(again["plan_hash"], a["plan_hash"]);
    // the bots that are made wear the looks the card showed
    let h = a["plan_hash"].as_str().unwrap();
    let done = apply_held(&model, &house, h, "gui", NOW).await.unwrap();
    assert_eq!(done["state"], "applied", "{done}");
    let made = model.read_now();
    for (x, (shape, color)) in actions.iter().zip(&looks) {
        let name = x["name"].as_str().unwrap();
        let look = made.bots[name].look.clone().unwrap();
        assert_eq!((&look.shape, &look.color), (shape, color), "{name}");
    }
    // a look the fragment gives is the one it keeps
    let own = "bots:\n  ana:\n    role: tests\n    look: {shape: star, color: \"#4fc9a8\"}\n";
    let b = propose(&model, &house, own, "a tester", None, NOW + 5)
        .await
        .unwrap();
    assert_eq!(
        b["plan"]["actions"][0]["look"],
        serde_json::json!({"shape": "star", "color": "#4fc9a8"})
    );
}

#[tokio::test]
async fn a_planned_name_that_is_there_is_kept_or_updated_and_never_new() {
    let (_d, house) = house();
    let model = Model::new(base());
    model
        .run(&Op::CreateBot {
            name: "kai".into(),
            bot: Bot {
                role: Some("writes the code".into()),
                ..Bot::default()
            },
        })
        .await
        .unwrap();
    // kai is there and says the same: it stays, pixel is made
    let frag = "bots:\n  kai:\n    role: writes the code\n  pixel:\n    role: edits videos\n";
    let a = propose(&model, &house, frag, "a team", None, NOW)
        .await
        .unwrap();
    let actions = a["plan"]["actions"].as_array().unwrap();
    assert_eq!(actions.len(), 1, "{a}");
    assert_eq!(
        (actions[0]["target"].as_str(), actions[0]["what"].as_str()),
        (Some("bot pixel"), Some("new"))
    );
    let kept = a["plan"]["kept"].as_array().unwrap();
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0]["name"], "kai");
    assert!(kept[0]["look"]["shape"].is_string());
    // the plan's public view says so too
    let shown =
        crate::team::held::reject(&house, a["plan_hash"].as_str().unwrap(), None, "gui", NOW)
            .unwrap();
    assert_eq!(shown["kept"][0]["name"], "kai");
    // only kai: nothing to do, and the answer still says why
    let only = propose(
        &model,
        &house,
        "bots:\n  kai:\n    role: writes the code\n",
        "again",
        None,
        NOW,
    )
    .await
    .unwrap();
    assert_eq!(only["state"], "nothing_to_do");
    assert_eq!(only["plan"]["kept"][0]["name"], "kai");
    assert!(only["plan"]["actions"].as_array().unwrap().is_empty());
    // kai with another role: a change to kai (~), never a new kai
    let change = propose(
        &model,
        &house,
        "bots:\n  kai:\n    role: reviews the code\n",
        "a change",
        None,
        NOW,
    )
    .await
    .unwrap();
    let c = change["plan"]["actions"].as_array().unwrap();
    assert_eq!(c.len(), 1, "{change}");
    assert_eq!(
        (c[0]["mark"].as_str(), c[0]["name"].as_str()),
        (Some("~"), Some("kai"))
    );
    assert_ne!(c[0]["what"], "new");
    assert_ne!(c[0]["kind"], "create_bot");
    assert!(change["plan"]["kept"].as_array().unwrap().is_empty());
    // a bot that is there never gets a look it did not have: its own is the name's, and the new one avoids it
    let two = propose(
        &model,
        &house,
        "bots:\n  kai: {}\n  moss:\n    role: x\n",
        "x",
        None,
        NOW,
    )
    .await
    .unwrap();
    let moss = &two["plan"]["actions"][0];
    assert_eq!(moss["name"], "moss");
    assert_ne!(
        (
            moss["look"]["shape"].as_str(),
            moss["look"]["color"].as_str()
        ),
        (
            Some(crate::team::looks::look_for("kai").shape.as_str()),
            Some(crate::team::looks::look_for("kai").color.as_str())
        )
    );
}

#[tokio::test]
async fn an_apply_tells_each_action_as_it_goes_and_the_plan_keeps_it() {
    let (_d, house) = house();
    let mut model = Model::new(base());
    model.fail_bot = Some("sage".into());
    let a = propose(&model, &house, THREE, "a team", None, NOW)
        .await
        .unwrap();
    let h = a["plan_hash"].as_str().unwrap().to_owned();
    let told = Told::default();
    let done = apply_held_with(&model, &house, &h, "gui", NOW, &told)
        .await
        .unwrap();
    assert_eq!(done["state"], "failed", "{done}");
    // each action: pending, then making, then how it ended; a failure carries its reason
    assert_eq!(told.of(&h, 0), ["pending", "making", "made"]);
    assert_eq!(told.of(&h, 1), ["pending", "making", "made"]);
    assert_eq!(told.of(&h, 2), ["pending", "making", "failed"]);
    let reason = told
        .steps
        .lock()
        .unwrap()
        .iter()
        .find(|(_, i, s, _)| *i == 2 && s == "failed")
        .and_then(|(.., r)| r.clone())
        .unwrap();
    assert!(!reason.to_ascii_lowercase().contains("hermes"), "{reason}");
    assert!(!reason.is_empty());
    // the plan's own record says the same, so a window that opens now reads it
    let acts = done["actions"].as_array().unwrap();
    assert_eq!(
        acts.iter()
            .map(|x| x["state"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["made", "made", "failed"]
    );
    assert_eq!(acts[2]["reason"], reason.as_str());
    // and the report: each result, and one plain line
    let report = &done["report"];
    assert_eq!(
        report["summary"],
        "Made kai and pixel. sage could not be made."
    );
    assert_eq!(
        (
            report["made"].as_u64(),
            report["failed"].as_u64(),
            report["skipped"].as_u64()
        ),
        (Some(2), Some(1), Some(0))
    );
    assert_eq!(report["done"][2]["state"], "failed");
    assert_eq!(report["done"][2]["name"], "sage");
    assert!(report["done"][0]["took_ms"].is_u64());
}

#[tokio::test]
async fn a_failed_plan_is_tried_again_for_only_what_failed_and_the_window_can_follow_it() {
    let (_d, house) = house();
    let mut model = Model::new(base());
    model.fail_bot = Some("sage".into());
    let a = propose(&model, &house, THREE, "a team", None, NOW)
        .await
        .unwrap();
    let h = a["plan_hash"].as_str().unwrap().to_owned();
    assert_eq!(
        retry(&model, &house, &h, "gui", NOW, &Told::default())
            .await
            .unwrap_err()
            .code,
        "hx.team.plan_not_open",
        "a plan that waits is not a plan that failed"
    );
    apply_held(&model, &house, &h, "gui", NOW).await.unwrap();
    assert_eq!(model.ran(), ["CreateBot", "CreateBot", "CreateBot"]);
    // the cause goes (an empty folder in the way is moved aside): the same hold again
    model.fail_bot = None;
    let told = Told::default();
    let second = retry(&model, &house, &h, "gui", NOW + 10, &told)
        .await
        .unwrap();
    assert_eq!(second["state"], "applied", "{second}");
    assert_eq!(second["retry_of"], h.as_str());
    let next = second["plan_hash"].as_str().unwrap();
    assert_ne!(next, h);
    // only sage was made again
    assert_eq!(model.ran().len(), 4, "{:?}", model.ran());
    assert_eq!(second["actions"].as_array().unwrap().len(), 1);
    assert_eq!(second["actions"][0]["name"], "sage");
    assert_eq!(model.read_now().bots.len(), 3);
    // the failed plan names the one that follows it, and the window was told
    let first = house_plan(&house, &h);
    assert_eq!(first["successor"], next);
    assert_eq!(
        told.followed.lock().unwrap().clone(),
        [(next.to_owned(), h.clone())]
    );
    assert_eq!(told.of(next, 0), ["pending", "making", "made"]);
    // a plan that went well cannot be tried again
    assert_eq!(
        retry(&model, &house, next, "gui", NOW + 20, &Told::default())
            .await
            .unwrap_err()
            .code,
        "hx.team.plan_not_open"
    );
}

#[tokio::test]
async fn a_retry_that_fails_the_same_way_opens_the_same_plan_again() {
    let (_d, house) = house();
    let mut model = Model::new(base());
    model.fail_bot = Some("sage".into());
    let a = propose(
        &model,
        &house,
        "bots:\n  sage:\n    role: researches\n",
        "one",
        None,
        NOW,
    )
    .await
    .unwrap();
    let h = a["plan_hash"].as_str().unwrap().to_owned();
    apply_held(&model, &house, &h, "gui", NOW).await.unwrap();
    // nothing was made, so what is left is what was planned: the same plan, tried again
    let told = Told::default();
    let again = retry(&model, &house, &h, "gui", NOW + 10, &told)
        .await
        .unwrap();
    assert_eq!(again["plan_hash"], h.as_str());
    assert_eq!(again["state"], "failed");
    assert_eq!(told.of(&h, 0).last().map(String::as_str), Some("failed"));
    assert_eq!(house_plan(&house, &h)["attempts"], 2);
    // and with the cause gone, it applies
    model.fail_bot = None;
    let ok = retry(&model, &house, &h, "gui", NOW + 20, &Told::default())
        .await
        .unwrap();
    assert_eq!(ok["state"], "applied", "{ok}");
}

#[tokio::test]
async fn a_failed_plan_whose_work_is_all_there_says_nothing_is_left() {
    let (_d, house) = house();
    let mut model = Model::new(base());
    model.fail_bot = Some("sage".into());
    let a = propose(
        &model,
        &house,
        "bots:\n  sage:\n    role: researches\n",
        "one",
        None,
        NOW,
    )
    .await
    .unwrap();
    let h = a["plan_hash"].as_str().unwrap().to_owned();
    apply_held(&model, &house, &h, "gui", NOW).await.unwrap();
    // someone made sage by hand meanwhile
    model.fail_bot = None;
    model
        .run(&Op::CreateBot {
            name: "sage".into(),
            bot: Bot {
                role: Some("researches".into()),
                look: Some(crate::team::looks::look_for("sage")),
                ..Bot::default()
            },
        })
        .await
        .unwrap();
    let r = retry(&model, &house, &h, "gui", NOW + 10, &Told::default())
        .await
        .unwrap();
    assert_eq!(r["nothing_left"], true);
    assert_eq!(r["plan_hash"], h.as_str());
}

fn house_plan(house: &std::path::Path, hash: &str) -> Value {
    serde_json::from_slice(
        &std::fs::read(house.join("plans").join(format!("{hash}.json"))).unwrap(),
    )
    .unwrap()
}
