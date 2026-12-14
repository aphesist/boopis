//! Holding approvals on a server (spec 4, decision 14): the engine denies an approval nobody answers after `approvals.timeout`
//! (300 s by default, clamped to a year). The engine has no "never" value, so boopis writes its maximum, and only that key.
use serde_json::{Value, json};

use super::{AccessKey, Http, Origin, no_answer};
use crate::error::{Error, Result};

/// The engine's own default, written back when the server had no value of its own (`tools/approval_context.py`).
pub const ENGINE_DEFAULT: i64 = 300;
/// The engine's maximum (`agent/deadline.py`, 365 days): an approval waits that long, which is "until boopis opens".
pub const HELD: i64 = 31_536_000;

fn refused_or_down(status: u16) -> Error {
    if status == 401 || status == 403 {
        Error::Bots("hx.places.refused", super::KEY_REFUSED.to_owned())
    } else {
        no_answer(format!("config answered {status}"))
    }
}

/// What the server has saved itself of `approvals` (none: it keeps no value, so the engine's default holds).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Saved {
    /// `approvals.timeout`, as saved (a value that is not an integer is kept as it is).
    pub timeout: Option<Value>,
    /// `approvals.mode`.
    pub mode: Option<Value>,
}

impl Saved {
    /// Whether the mode silences every card (`off`; an unquoted `off` in the engine's YAML reads as `false`).
    #[must_use]
    pub fn mode_is_off(&self) -> bool {
        match &self.mode {
            Some(Value::String(m)) => m.trim().eq_ignore_ascii_case("off"),
            Some(Value::Bool(b)) => !b,
            _ => false,
        }
    }
}

/// What the server has saved of `approvals`.
pub fn read(wire: &dyn Http, origin: &Origin, key: &AccessKey) -> Result<Saved> {
    let bearer = format!("Bearer {}", key.expose());
    let reply = wire
        .get(
            &origin.config_url("?include_defaults=false"),
            &[("Authorization", bearer.as_str())],
        )
        .map_err(|e| no_answer(format!("config: {e}")))?;
    if reply.status != 200 {
        return Err(refused_or_down(reply.status));
    }
    let doc: Value = serde_json::from_str(&reply.body)
        .map_err(|e| no_answer(format!("config is not JSON: {e}")))?;
    let at = |p: &str| doc.pointer(p).filter(|v| !v.is_null()).cloned();
    Ok(Saved {
        timeout: at("/approvals/timeout"),
        mode: at("/approvals/mode"),
    })
}

/// Write `approvals.timeout` and nothing else: the route merges what it is sent over what the server has.
pub fn write(wire: &dyn Http, origin: &Origin, key: &AccessKey, seconds: &Value) -> Result<()> {
    let bearer = format!("Bearer {}", key.expose());
    let body = json!({"config": {"approvals": {"timeout": seconds}}}).to_string();
    let reply = wire
        .put_json(
            &origin.config_url(""),
            &[("Authorization", bearer.as_str())],
            &body,
        )
        .map_err(|e| no_answer(format!("config: {e}")))?;
    if reply.status == 200 {
        Ok(())
    } else {
        Err(refused_or_down(reply.status))
    }
}
