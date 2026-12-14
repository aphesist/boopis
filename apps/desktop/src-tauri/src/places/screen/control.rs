//! What a take over asks of the engine and of the plugin (spec `docs/specs/bots-computer.md` 2b): the plugin holds the bot at
//! its next tool call, the engine's display lease says a person drives the screen, and only then does input pass.

use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::gateway::Hub;

/// How long one request to the gateway may take.
const ASK: Duration = Duration::from_secs(8);
/// How long the plugin holds the bot after a renewal (the plugin's own default; it lets go by itself when they stop).
pub const HOLD_TTL: u64 = 45;
/// The reason the engine's lease carries; the person's screen says why `computer_use` is refused meanwhile.
const REASON: &str = "A person is driving this screen from boopis.";

/// The engine and the plugin, as a take over uses them (a fake in the tests).
#[async_trait]
pub trait Control: Send + Sync {
    /// Hold the bot at its next tool call (`held`), or let it go on. The plugin's `control.set`.
    async fn hold(&self, bot: &str, held: bool) -> Result<(), String>;
    /// Take the engine's display lease for the bot: its viewer id, the capability that releases it.
    async fn lease(&self, bot: &str) -> Result<String, String>;
    /// Whether the engine still says this viewer holds the lease (another viewer's take over evicts it).
    async fn holds(&self, bot: &str, viewer: &str) -> Result<bool, String>;
    /// Give the lease back. With `force` the engine releases it for this viewer id even from a connection that did not
    /// mint it (after a restart), and still only when this viewer id is the holder.
    async fn unlease(&self, bot: &str, viewer: &str, force: bool) -> Result<(), String>;
}

/// The engine through the gateway link the host keeps for the app.
pub struct OverHub(pub Arc<Hub>);

impl OverHub {
    async fn ask(&self, method: &str, params: Value) -> Result<Value, String> {
        self.0
            .request(method, params, ASK)
            .await
            .map_err(|e| e.to_string())
    }
}

/// The short hash the engine shows of a viewer id (`lease.public_view`), to tell the lease is the one just taken.
pub(super) fn hash(viewer: &str) -> String {
    hex::encode(Sha256::digest(viewer.as_bytes()))[..12].to_owned()
}

/// Whether the engine's lease view says `viewer` holds it.
pub(super) fn is_mine(lease: &Value, viewer: &str) -> bool {
    lease.get("holder").and_then(Value::as_str) == Some("human")
        && lease.get("viewer_hash").and_then(Value::as_str) == Some(hash(viewer).as_str())
}

#[async_trait]
impl Control for OverHub {
    async fn hold(&self, bot: &str, held: bool) -> Result<(), String> {
        let got = self
            .ask(
                "plugin.boopis.control.set",
                json!({"name": bot, "held": held, "ttl_s": HOLD_TTL}),
            )
            .await?;
        if got.get("held").and_then(Value::as_bool) == Some(held) {
            Ok(())
        } else {
            Err("the plugin did not say it holds the bot".to_owned())
        }
    }

    async fn lease(&self, bot: &str) -> Result<String, String> {
        let seen = self.ask("display.observe", json!({"profile": bot})).await?;
        let viewer = seen
            .get("viewer_id")
            .and_then(Value::as_str)
            .filter(|v| !v.is_empty())
            .ok_or("the engine gave no viewer id")?
            .to_owned();
        let got = self
            .ask(
                "display.lease.acquire",
                json!({"profile": bot, "viewer_id": viewer, "reason": REASON}),
            )
            .await?;
        if is_mine(got.get("lease").unwrap_or(&Value::Null), &viewer) {
            Ok(viewer)
        } else {
            Err("the engine did not give this screen's control".to_owned())
        }
    }

    async fn holds(&self, bot: &str, viewer: &str) -> Result<bool, String> {
        let got = self.ask("display.status", json!({"profile": bot})).await?;
        Ok(is_mine(got.get("lease").unwrap_or(&Value::Null), viewer))
    }

    async fn unlease(&self, bot: &str, viewer: &str, force: bool) -> Result<(), String> {
        self.ask(
            "display.lease.release",
            json!({"profile": bot, "viewer_id": viewer, "force": force}),
        )
        .await
        .map(|_| ())
    }
}
