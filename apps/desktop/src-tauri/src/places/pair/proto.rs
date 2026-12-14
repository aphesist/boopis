//! SPAKE2 over Ed25519, then a tag each way under a key mixed with both certificates' fingerprints: a relay with certificates
//! of its own has other fingerprints, so its tags cannot match, whatever it forwards.

use rand_core::{CryptoRng, RngCore};
use ring::hmac;
use spake2::{Ed25519Group, Identity, Password, Spake2};

/// The longest exchange message read.
pub const PAKE_MAX: usize = 64;
const LABEL: &[u8] = b"boopis pair v1";
const THIS: &[u8] = b"boopis-pair-this";
const LENT: &[u8] = b"boopis-pair-lent";

/// Which end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    /// This computer, the one that sends bots.
    This,
    /// The lent computer.
    Lent,
}

/// One end's half of the exchange, waiting for the other's message.
pub struct Start(Spake2<Ed25519Group>);

/// Begin with the code; the message goes to the other end.
#[must_use]
pub fn start(role: Role, code: &str, rng: impl RngCore + CryptoRng) -> (Start, Vec<u8>) {
    let (pw, a, b) = (
        Password::new(code.as_bytes()),
        Identity::new(THIS),
        Identity::new(LENT),
    );
    let (s, m) = match role {
        Role::This => Spake2::<Ed25519Group>::start_a_with_rng(&pw, &a, &b, rng),
        Role::Lent => Spake2::<Ed25519Group>::start_b_with_rng(&pw, &a, &b, rng),
    };
    (Start(s), m)
}

impl Start {
    /// The exchange's key from the other end's message; `None` for a message that is not one.
    #[must_use]
    pub fn finish(self, theirs: &[u8]) -> Option<Vec<u8>> {
        if theirs.len() > PAKE_MAX {
            return None;
        }
        self.0.finish(theirs).ok()
    }
}

/// The key the tags use: the exchange's key and both fingerprints, `this` first.
#[must_use]
pub fn tag_key(key: &[u8], this_fp: &[u8; 32], lent_fp: &[u8; 32]) -> hmac::Key {
    let k = hmac::Key::new(hmac::HMAC_SHA256, key);
    let mut text = LABEL.to_vec();
    text.extend_from_slice(this_fp);
    text.extend_from_slice(lent_fp);
    hmac::Key::new(hmac::HMAC_SHA256, hmac::sign(&k, &text).as_ref())
}

const fn word(role: Role) -> &'static [u8] {
    match role {
        Role::This => b"this",
        Role::Lent => b"lent",
    }
}

/// The tag `role` sends.
#[must_use]
pub fn tag(key: &hmac::Key, role: Role) -> Vec<u8> {
    hmac::sign(key, word(role)).as_ref().to_vec()
}

/// Whether `got` is the tag `role` should have sent (a constant-time check).
#[must_use]
pub fn tag_ok(key: &hmac::Key, role: Role, got: &[u8]) -> bool {
    hmac::verify(key, word(role), got).is_ok()
}
