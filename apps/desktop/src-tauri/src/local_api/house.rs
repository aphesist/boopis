//! The sessions boopis starts in a bot's profile for its own work: kept out of the bot's listings (`hidden`, still resumable)
//! and titled with that work in plain words, so no read-back shows boopis's own prompt as the person's.

use serde_json::{Value, json};

/// The first run's team proposal (`onboarding::propose`), as `say_as_house` takes it.
pub const PROPOSAL: Option<&str> = Some("boopis: team proposal");
/// A message from the app over the host-ops channel (`bot.say`), the title of a `say_as_house` given none.
pub const MESSAGE: &str = "boopis: message from the app";
/// A scheduled run's step the person approved, run again (`rerun_parked`).
pub const APPROVED_STEP: &str = "boopis: approved step";

/// `session.create`'s parameters for a scheduled run's approved step run again in a fresh session.
#[must_use]
pub fn approved_step() -> Value {
    create(Some(APPROVED_STEP))
}

/// `session.create`'s parameters for one of those sessions (`None`: a message from the app).
#[must_use]
pub fn create(title: Option<&str>) -> Value {
    json!({"source": "gui", "hidden": true, "title": title.unwrap_or(MESSAGE)})
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::config::{ApiLimits, RoomLimits};
    use crate::local_api::audit::Audit;
    use crate::local_api::engine::scripted::Scripted;
    use crate::local_api::feed::Feed;
    use crate::local_api::service::Service;
    use crate::rooms::hold;

    fn engine() -> Arc<Scripted> {
        Arc::new(Scripted::new(|_, m, params| match m {
            "profiles.list" => Ok(
                json!({"profiles": [{"name": "default"}, {"name": "kai", "display_name": "Kai"}]}),
            ),
            "plugin.boopis.bots.read" => Ok(json!({"bots": []})),
            "session.create" => Ok(json!({"session_id": "live", "stored_session_id": "stored"})),
            "session.resume" if params["session_id"] == "gone" => {
                Err(crate::error::Error::Unavailable("no such session".into()))
            }
            _ => Ok(json!({})),
        }))
    }

    fn service(e: &Arc<Scripted>) -> (Arc<Service<Scripted>>, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let feed = Feed::new(Audit::under(dir.path()), ApiLimits::default());
        let s = Service::new(
            feed,
            e.clone(),
            ApiLimits::default(),
            hold::Store::under(dir.path()),
            RoomLimits::default(),
        );
        (s, dir)
    }

    fn created(e: &Scripted) -> Vec<Value> {
        e.of("session.create").into_iter().map(|(_, p)| p).collect()
    }

    #[tokio::test]
    async fn the_team_proposal_and_a_message_from_the_app_start_hidden_titled_sessions() {
        let e = engine();
        let (s, _dir) = service(&e);
        s.refresh_roster().await;
        s.say_as_house(
            "kai",
            "Propose a starter team for: code.",
            "sub-1",
            PROPOSAL,
        )
        .await
        .unwrap();
        s.say_as_house("kai", "[From boopis] hello", "sub-2", None)
            .await
            .unwrap();
        assert_eq!(
            created(&e),
            [
                json!({"source": "gui", "hidden": true, "title": "boopis: team proposal"}),
                json!({"source": "gui", "hidden": true, "title": "boopis: message from the app"}),
            ]
        );
    }

    #[tokio::test]
    async fn an_approved_step_run_again_in_a_fresh_session_is_hidden_and_titled() {
        let e = engine();
        let (s, _dir) = service(&e);
        s.refresh_roster().await;
        // the run's own session cannot be resumed: a fresh one is made for the step
        s.rerun_parked("kai", "gone", "p1", "grant", "again", "fresh")
            .await
            .unwrap();
        assert_eq!(
            created(&e),
            [json!({"source": "gui", "hidden": true, "title": "boopis: approved step"})]
        );
    }
}
