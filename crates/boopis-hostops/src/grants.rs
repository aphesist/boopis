use std::collections::HashMap;
use std::sync::Mutex;

use subtle::ConstantTimeEq;

use crate::Refusal;

pub const TTL_MS: u64 = 60_000;

pub const PURPOSES: &[&str] = &[
    "bots.write.approvals",
    "bots.write.cap",
    "budget.set",
    "rules.grant",
];

#[derive(Debug, Default)]
pub struct Grants {
    open: Mutex<HashMap<String, (String, u64)>>,
}

impl Grants {
    pub fn mint(&self, purpose: &str, now: u64) -> Result<String, Refusal> {
        if !PURPOSES.contains(&purpose) {
            return Err(Refusal::new(
                "hx.invalid_params",
                "Nothing of that kind needs your permission.",
            ));
        }
        let grant = crate::token()?;
        let mut open = self
            .open
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        open.retain(|_, (_, until)| *until > now);
        open.insert(grant.clone(), (purpose.to_owned(), now + TTL_MS));
        Ok(grant)
    }

    #[must_use]
    pub fn redeem(&self, grant: &str, purpose: &str, now: u64) -> bool {
        let mut open = self
            .open
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let found = open
            .keys()
            .find(|k| bool::from(k.as_bytes().ct_eq(grant.as_bytes())))
            .cloned();
        let Some(key) = found else { return false };
        let Some((what, until)) = open.remove(&key) else {
            return false;
        };
        what == purpose && until > now
    }
}
