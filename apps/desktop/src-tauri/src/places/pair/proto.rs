//! The code both computers show: an X25519 exchange committed before it is revealed, then six digits from a hash of everything
//! that was said and of both certificates' fingerprints. A relay has certificates of its own, so the two screens show different codes.

use ring::agreement::{self, EphemeralPrivateKey, UnparsedPublicKey, X25519};
use ring::digest;
use ring::rand::{SecureRandom, SystemRandom};

/// The length of a commitment.
pub const COMMIT: usize = 32;
/// The length of a reveal: the public key and the nonce.
pub const REVEAL: usize = 48;
const LABEL: &[u8] = b"boopis pair sas v1";

/// Which end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    /// This computer, the one that sends bots: it commits first.
    This,
    /// The lent computer: it reveals once it has the commitment.
    Lent,
}

/// A step taken out of turn, or a message that is not one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Order {
    /// Before its turn: a reveal before the commitment, or a code before both reveals.
    Early,
    /// A reveal that does not open the commitment, or a key that is not one.
    Broken,
}

/// One end's half of the exchange.
pub struct Sas {
    role: Role,
    fps: ([u8; 32], [u8; 32]),
    secret: Option<EphemeralPrivateKey>,
    public: [u8; 32],
    nonce: [u8; 16],
    committed: bool,
    commit: Option<[u8; COMMIT]>,
    theirs: Option<([u8; 32], [u8; 16])>,
    revealed: bool,
}

fn hash(parts: &[&[u8]]) -> [u8; 32] {
    let mut c = digest::Context::new(&digest::SHA256);
    for p in parts {
        c.update(&u32::try_from(p.len()).unwrap_or(0).to_be_bytes());
        c.update(p);
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(c.finish().as_ref());
    out
}

/// What the commitment is: a hash of the nonce and the public key.
#[must_use]
pub fn commitment(nonce: &[u8; 16], public: &[u8; 32]) -> [u8; COMMIT] {
    hash(&[b"commit", nonce, public])
}

/// The six digits, from the shared secret, both fingerprints (this computer's first), and each end's key and nonce.
#[must_use]
pub fn code_of(
    secret: &[u8],
    fps: &([u8; 32], [u8; 32]),
    this: &([u8; 32], [u8; 16]),
    lent: &([u8; 32], [u8; 16]),
) -> String {
    let h = hash(&[
        LABEL, secret, &fps.0, &fps.1, &this.0, &this.1, &lent.0, &lent.1,
    ]);
    let n = u64::from_be_bytes([h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]]);
    format!("{:06}", n % 1_000_000)
}

impl Sas {
    /// A fresh half for `role`; `this_fp` and `lent_fp` are the two certificates' fingerprints.
    #[allow(clippy::missing_errors_doc)] // The system's random source failed.
    pub fn new(role: Role, this_fp: [u8; 32], lent_fp: [u8; 32]) -> Result<Self, String> {
        let rng = SystemRandom::new();
        let secret = EphemeralPrivateKey::generate(&X25519, &rng).map_err(|_| "random")?;
        let mut public = [0u8; 32];
        public.copy_from_slice(secret.compute_public_key().map_err(|_| "key")?.as_ref());
        let mut nonce = [0u8; 16];
        rng.fill(&mut nonce).map_err(|_| "random")?;
        Ok(Self {
            role,
            fps: (this_fp, lent_fp),
            secret: Some(secret),
            public,
            nonce,
            committed: false,
            commit: None,
            theirs: None,
            revealed: false,
        })
    }

    /// This computer's commitment, sent before anything is revealed.
    pub fn commit(&mut self) -> [u8; COMMIT] {
        self.committed = true;
        commitment(&self.nonce, &self.public)
    }

    /// The lent computer takes the commitment it was sent.
    #[allow(clippy::missing_errors_doc)] // [`Order::Broken`] for a message of another length.
    pub fn take_commit(&mut self, c: &[u8]) -> Result<(), Order> {
        let c: [u8; COMMIT] = c.try_into().map_err(|_| Order::Broken)?;
        self.commit = Some(c);
        Ok(())
    }

    /// This end's reveal. The lent computer reveals only once it holds the commitment; this one, once it holds the lent reveal.
    #[allow(clippy::missing_errors_doc)] // [`Order::Early`].
    pub fn reveal(&mut self) -> Result<[u8; REVEAL], Order> {
        let ready = match self.role {
            Role::Lent => self.commit.is_some(),
            Role::This => self.committed && self.theirs.is_some(),
        };
        if !ready {
            return Err(Order::Early);
        }
        self.revealed = true;
        let mut out = [0u8; REVEAL];
        out[..32].copy_from_slice(&self.public);
        out[32..].copy_from_slice(&self.nonce);
        Ok(out)
    }

    /// The other end's reveal. This computer takes the lent one's once it has committed; the lent computer takes this one's
    /// only if it opens the commitment.
    #[allow(clippy::missing_errors_doc)] // [`Order::Early`] or [`Order::Broken`].
    pub fn take_reveal(&mut self, b: &[u8]) -> Result<(), Order> {
        if b.len() != REVEAL {
            return Err(Order::Broken);
        }
        let (mut public, mut nonce) = ([0u8; 32], [0u8; 16]);
        public.copy_from_slice(&b[..32]);
        nonce.copy_from_slice(&b[32..]);
        match self.role {
            Role::This if !self.committed => return Err(Order::Early),
            Role::Lent => {
                let held = self.commit.ok_or(Order::Early)?;
                if !self.revealed {
                    return Err(Order::Early);
                }
                if commitment(&nonce, &public) != held {
                    return Err(Order::Broken);
                }
            }
            Role::This => {}
        }
        self.theirs = Some((public, nonce));
        Ok(())
    }

    /// The code, once both have revealed.
    #[allow(clippy::missing_errors_doc)] // [`Order::Early`] or [`Order::Broken`].
    pub fn code(mut self) -> Result<String, Order> {
        let (theirs, secret) = (self.theirs.ok_or(Order::Early)?, self.secret.take());
        if !self.revealed {
            return Err(Order::Early);
        }
        let shared = agreement::agree_ephemeral(
            secret.ok_or(Order::Early)?,
            &UnparsedPublicKey::new(&X25519, theirs.0),
            <[u8]>::to_vec,
        )
        .map_err(|_| Order::Broken)?;
        let mine = (self.public, self.nonce);
        let (this, lent) = match self.role {
            Role::This => (mine, theirs),
            Role::Lent => (theirs, mine),
        };
        Ok(code_of(&shared, &self.fps, &this, &lent))
    }
}
