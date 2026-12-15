//! Before the first run's propose asks the main bot: its turn runs in the root's gateway, and its `house_propose_team`
//! reaches the host only when the host-ops channel serves that gateway (ADR-0061, addendum of 15 December 2026).

use async_trait::async_trait;
use boopis_hostops::Refusal;

/// The gateway the main bot's turn runs in, as the propose sees it.
#[async_trait]
pub trait Gateway {
    /// Whether the host-ops channel serves it this run; `false` for one an earlier run left up, with that run's token.
    async fn gateway_admitted(&self) -> bool {
        true
    }

    /// Restart it under this run's token and wait, bounded, until it is ready.
    async fn restart_gateway(&self) -> Result<(), Refusal> {
        Ok(())
    }
}

/// The main bot can be asked (`hx.bots.not_found` if not), in a gateway the channel serves: restarted under this run's
/// token first when it is not, or `hx.host.unavailable` before anything is kept or asked. The peer policy is not loosened.
pub(super) async fn ready(gateway: &(dyn Gateway + Sync), main_ready: bool) -> Result<(), Refusal> {
    if !main_ready {
        return Err(Refusal::new(
            "hx.bots.not_found",
            "The boopis bot is not ready yet.",
        ));
    }
    if gateway.gateway_admitted().await {
        return Ok(());
    }
    tracing::info!(
        "the gateway was started by an earlier run; restarting it so the boopis bot can propose a team"
    );
    let could_not = || {
        Refusal::new(
            "hx.host.unavailable",
            "boopis could not do that just now. Try again in a moment.",
        )
    };
    if let Err(r) = gateway.restart_gateway().await {
        tracing::info!(code = r.code, "the gateway did not restart for the propose");
        return Err(could_not());
    }
    if !gateway.gateway_admitted().await {
        tracing::info!("the restarted gateway is still not this run's");
        return Err(could_not());
    }
    Ok(())
}

#[async_trait]
impl Gateway for crate::commands::OnboardingApi {
    async fn gateway_admitted(&self) -> bool {
        self.1
            .gateway_admitted(&self.1.environment().hermes_root())
            .await
    }

    /// Without `--yes`: a gateway with live work is left alone, and the propose says it could not.
    async fn restart_gateway(&self) -> Result<(), Refusal> {
        let root = self.1.environment().hermes_root();
        self.1
            .restart(&root, false)
            .await
            .map(|_| ())
            .map_err(|e| Refusal {
                code: match &e {
                    crate::error::Error::Connector(code, _) => code,
                    _ => "hx.host.unavailable",
                },
                message: e.to_string(),
            })
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;
    use std::time::Duration;

    use async_trait::async_trait;
    use boopis_hostops::Refusal;

    use super::super::tests::{Bot, house};
    use super::super::{Asker, JOB, Seen, propose};
    use super::Gateway;
    use crate::house::ProposeProgressEvent;

    impl Gateway for Bot {}

    /// What a restart of the gateway does.
    #[derive(Clone, Copy)]
    enum Restart {
        /// A fresh gateway, started with this run's token.
        Works,
        /// It fails (live work, or the engine did not come back in time).
        Fails,
        /// It answers, but the gateway is still not this run's.
        LeavesItForeign,
    }

    /// The main bot of `onboarding::tests`, in a gateway an earlier run left up (`foreign`) or this run's.
    struct LeftUp {
        bot: Bot,
        foreign: Mutex<bool>,
        restart: Restart,
        restarts: Mutex<usize>,
    }

    impl LeftUp {
        fn new(bot: Bot, foreign: bool, restart: Restart) -> Self {
            Self {
                bot,
                foreign: Mutex::new(foreign),
                restart,
                restarts: Mutex::new(0),
            }
        }
    }

    #[async_trait]
    impl Asker for LeftUp {
        async fn ask(&self, bot: &str, text: &str, submission_id: &str) -> Result<(), Refusal> {
            self.bot.ask(bot, text, submission_id).await
        }

        fn watch(&self, bot: &str) -> Option<tokio::sync::mpsc::UnboundedReceiver<Seen>> {
            self.bot.watch(bot)
        }
    }

    #[async_trait]
    impl Gateway for LeftUp {
        async fn gateway_admitted(&self) -> bool {
            !*self.foreign.lock().unwrap()
        }

        async fn restart_gateway(&self) -> Result<(), Refusal> {
            *self.restarts.lock().unwrap() += 1;
            match self.restart {
                Restart::Works => {
                    *self.foreign.lock().unwrap() = false;
                    Ok(())
                }
                Restart::Fails => Err(Refusal::new(
                    "hx.connectors.busy",
                    "a turn is still running, so boopis did not restart",
                )),
                Restart::LeavesItForeign => Ok(()),
            }
        }
    }

    const NOW: u64 = 1_764_400_000_000;

    #[tokio::test]
    async fn propose_restarts_a_gateway_an_earlier_run_left_up_and_then_proposes() {
        let (_tmp, h, l) = house();
        let asker = LeftUp::new(Bot::new(&h, Some(JOB), false), true, Restart::Works);
        let goals = ["Code and reviews".to_owned()];
        let hash = propose(
            &l,
            &h,
            &asker,
            true,
            &goals,
            Duration::from_secs(5),
            &|_| {},
        )
        .await
        .unwrap();
        assert_eq!(
            *asker.restarts.lock().unwrap(),
            1,
            "restarted once, before the turn"
        );
        assert_eq!(asker.bot.asked.lock().unwrap().len(), 1);
        assert_eq!(h.plans().get(&hash).unwrap()["job_id"], JOB);
        assert_eq!(l.read().plan.as_deref(), Some(hash.as_str()));
    }

    #[tokio::test]
    async fn propose_restarts_nothing_when_the_gateway_is_this_runs() {
        let (_tmp, h, l) = house();
        let asker = LeftUp::new(Bot::new(&h, Some(JOB), false), false, Restart::Works);
        let goals = ["Code and reviews".to_owned()];
        propose(
            &l,
            &h,
            &asker,
            true,
            &goals,
            Duration::from_secs(5),
            &|_| {},
        )
        .await
        .unwrap();
        assert_eq!(*asker.restarts.lock().unwrap(), 0);
        assert_eq!(asker.bot.asked.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_restart_that_fails_gives_the_plain_error_and_no_half_made_plan() {
        for restart in [Restart::Fails, Restart::LeavesItForeign] {
            let (_tmp, h, l) = house();
            let asker = LeftUp::new(Bot::new(&h, Some(JOB), false), true, restart);
            let told = Mutex::new(Vec::<ProposeProgressEvent>::new());
            let goals = ["Code and reviews".to_owned()];
            let e = propose(&l, &h, &asker, true, &goals, Duration::from_secs(5), &|e| {
                told.lock().unwrap().push(e.clone());
            })
            .await
            .unwrap_err();
            assert_eq!(e.code, "hx.host.unavailable");
            assert_eq!(
                e.message,
                "boopis could not do that just now. Try again in a moment."
            );
            assert_eq!(*asker.restarts.lock().unwrap(), 1);
            assert!(
                asker.bot.asked.lock().unwrap().is_empty(),
                "the main bot was not asked"
            );
            let kept = l.read();
            assert_eq!(kept.plan, None);
            assert_eq!(
                kept.answers.goals, None,
                "nothing kept from a propose that did not start"
            );
            assert!(h.plans().list(true, NOW).is_empty());
            assert_eq!(told.lock().unwrap().last().unwrap().state, "failed");
        }
    }

    #[tokio::test]
    async fn the_main_bot_not_there_yet_restarts_nothing() {
        let (_tmp, h, l) = house();
        let asker = LeftUp::new(Bot::new(&h, Some(JOB), false), true, Restart::Works);
        let goals = ["Code and reviews".to_owned()];
        let e = propose(
            &l,
            &h,
            &asker,
            false,
            &goals,
            Duration::from_secs(1),
            &|_| {},
        )
        .await
        .unwrap_err();
        assert_eq!(e.code, "hx.bots.not_found");
        assert_eq!(*asker.restarts.lock().unwrap(), 0);
    }
}
