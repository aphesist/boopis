//! What crosses the channel, and how much of it is read: a frame is a length and its bytes, never more than [`MAX_FRAME`], and a
//! slow or short peer is let go. What a peer says is checked field by field before anything uses it.

use std::net::{IpAddr, Ipv4Addr};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::places::{HostKey, parse_scan};

/// The longest frame read.
pub const MAX_FRAME: usize = 8 * 1024;
/// How long one read or write may wait.
pub const STEP: Duration = Duration::from_secs(15);
const MAX_KEYS: usize = 8;
const MAX_ADDRESSES: usize = 8;

/// What went wrong with a peer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bad {
    /// It closed, or sent less than it said.
    Closed,
    /// A frame longer than the bound.
    TooBig,
    /// It did not answer in time.
    Slow,
    /// It said something that is not valid.
    Malformed,
}

/// Read one frame.
#[allow(clippy::missing_errors_doc)] // [`Bad`], whatever the peer did.
pub async fn read_frame<R: AsyncRead + Unpin>(r: &mut R, max: usize) -> Result<Vec<u8>, Bad> {
    read_frame_for(r, max, STEP).await
}

/// Read one frame, waiting up to `wait` for it to begin (a person is deciding on the other computer).
#[allow(clippy::missing_errors_doc)] // [`Bad`], whatever the peer did.
pub async fn read_frame_for<R: AsyncRead + Unpin>(
    r: &mut R,
    max: usize,
    wait: Duration,
) -> Result<Vec<u8>, Bad> {
    let run = async {
        let mut head = [0u8; 2];
        r.read_exact(&mut head).await.map_err(|_| Bad::Closed)?;
        let n = usize::from(u16::from_be_bytes(head));
        if n > max.min(MAX_FRAME) {
            return Err(Bad::TooBig);
        }
        let mut body = vec![0u8; n];
        r.read_exact(&mut body).await.map_err(|_| Bad::Closed)?;
        Ok(body)
    };
    tokio::time::timeout(wait, run)
        .await
        .map_err(|_| Bad::Slow)?
}

/// Write one frame.
#[allow(clippy::missing_errors_doc)] // [`Bad`]: too long, closed or slow.
pub async fn write_frame<W: AsyncWrite + Unpin>(w: &mut W, body: &[u8]) -> Result<(), Bad> {
    let n = u16::try_from(body.len()).map_err(|_| Bad::TooBig)?;
    let run = async {
        w.write_all(&n.to_be_bytes()).await?;
        w.write_all(body).await?;
        w.flush().await
    };
    tokio::time::timeout(STEP, run)
        .await
        .map_err(|_| Bad::Slow)?
        .map_err(|_| Bad::Closed)
}

/// Read a frame that is JSON of type `T`.
#[allow(clippy::missing_errors_doc)] // [`Bad::Malformed`] for anything else.
pub async fn read_json<R: AsyncRead + Unpin, T: for<'a> Deserialize<'a>>(
    r: &mut R,
) -> Result<T, Bad> {
    serde_json::from_slice(&read_frame(r, MAX_FRAME).await?).map_err(|_| Bad::Malformed)
}

/// Read a frame of JSON of type `T`, waiting up to `wait`.
#[allow(clippy::missing_errors_doc)] // [`Bad`].
pub async fn read_json_for<R: AsyncRead + Unpin, T: for<'a> Deserialize<'a>>(
    r: &mut R,
    wait: Duration,
) -> Result<T, Bad> {
    serde_json::from_slice(&read_frame_for(r, MAX_FRAME, wait).await?).map_err(|_| Bad::Malformed)
}

/// Write `v` as a frame of JSON.
#[allow(clippy::missing_errors_doc)] // [`Bad`].
pub async fn write_json<W: AsyncWrite + Unpin, T: Serialize>(w: &mut W, v: &T) -> Result<(), Bad> {
    write_frame(w, &serde_json::to_vec(v).map_err(|_| Bad::Malformed)?).await
}

/// The first thing this computer says once the code is proven: what it is called.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hello {
    /// Its name.
    pub name: String,
}

/// What the lent computer gives: how to reach it and what to pin. Checked by [`Offer::checked`] before use.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Offer {
    /// Its name.
    pub name: String,
    /// The user bots log in as.
    pub user: String,
    /// `mac`, `windows` or `linux`.
    pub os: String,
    /// Its SSH port.
    pub port: u16,
    /// Addresses it can be reached at.
    pub addresses: Vec<String>,
    /// Its SSH host keys, `type base64` each.
    pub host_keys: Vec<String>,
    /// Its adapter's MAC, `aa:bb:cc:dd:ee:ff` (kept for waking it).
    pub mac: Option<String>,
    /// The broadcast address of its network.
    pub broadcast: Option<String>,
    /// Its default gateway's MAC, for telling networks with the same broadcast address apart.
    #[serde(default)]
    pub gateway: Option<String>,
    /// Where its relay listens and the certificate it holds, for waking other computers from this one's network.
    #[serde(default)]
    pub relay: Option<RelayOffer>,
}

/// How to reach a relay: the fingerprint of its certificate (64 lower case hex digits) and its port.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RelayOffer {
    /// The certificate's SHA-256.
    pub fp: String,
    /// The port.
    pub port: u16,
}

/// An offer after the checks: nothing in it can become an option of `ssh` or a line of a file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checked {
    /// Its name.
    pub name: String,
    /// The login user.
    pub user: String,
    /// Its system.
    pub os: String,
    /// Its SSH port.
    pub port: u16,
    /// Its addresses.
    pub addresses: Vec<IpAddr>,
    /// Its host keys.
    pub host_keys: Vec<HostKey>,
    /// Its MAC, lower case.
    pub mac: Option<String>,
    /// Its broadcast address.
    pub broadcast: Option<Ipv4Addr>,
    /// Its gateway's MAC, lower case.
    pub gateway: Option<String>,
    /// Its relay.
    pub relay: Option<RelayOffer>,
}

/// Whether `s` is a short line a person can read as it is: no control character and none that turns the text around.
pub(super) fn line(s: &str, max: usize) -> bool {
    let t = s.trim();
    let turns = |c: char| matches!(c, '\u{61c}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
    !t.is_empty() && t.chars().count() <= max && !t.chars().any(|c| c.is_control() || turns(c))
}

/// A login user: letters, digits and `_ . -`; on Windows also a space inside the name, as its accounts may have.
fn user_ok(user: &str, os: &str) -> bool {
    let spaced = os == "windows" && !user.starts_with(' ') && !user.ends_with(' ');
    !user.is_empty()
        && user.len() <= 32
        && !user.starts_with('-')
        && user.chars().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-') || (spaced && c == ' ')
        })
}

/// A MAC as six hex pairs, lower case.
#[must_use]
pub fn mac_of(s: &str) -> Option<String> {
    let t = s.trim().to_ascii_lowercase();
    let parts: Vec<&str> = t.split(':').collect();
    (parts.len() == 6
        && parts
            .iter()
            .all(|p| p.len() == 2 && p.bytes().all(|b| b.is_ascii_hexdigit())))
    .then_some(t)
}

impl Offer {
    /// The offer, or `Malformed`.
    #[allow(clippy::missing_errors_doc)] // [`Bad::Malformed`]: any field out of bounds or not what it names.
    pub fn checked(&self) -> Result<Checked, Bad> {
        let keys = self.host_keys.len() <= MAX_KEYS
            && self
                .host_keys
                .iter()
                .all(|k| k.len() <= 1024 && k.split_whitespace().count() == 2);
        if !line(&self.name, 40)
            || !user_ok(&self.user, &self.os)
            || !keys
            || self.port == 0
            || self.addresses.len() > MAX_ADDRESSES
            || !matches!(self.os.as_str(), "mac" | "windows" | "linux")
        {
            return Err(Bad::Malformed);
        }
        let addresses: Result<Vec<IpAddr>, _> =
            self.addresses.iter().map(|a| a.parse::<IpAddr>()).collect();
        let mac = self
            .mac
            .as_deref()
            .map(|m| mac_of(m).ok_or(Bad::Malformed))
            .transpose()?;
        let broadcast = self
            .broadcast
            .as_deref()
            .map(|b| b.parse::<Ipv4Addr>().map_err(|_| Bad::Malformed))
            .transpose()?;
        let gateway = self
            .gateway
            .as_deref()
            .map(|g| crate::places::lend::gateway::valid_mac(g).ok_or(Bad::Malformed))
            .transpose()?;
        let host_keys = parse_scan(
            &self
                .host_keys
                .iter()
                .map(|k| ["h ", k.as_str(), "\n"].concat())
                .collect::<String>(),
        );
        let relay = self
            .relay
            .clone()
            .map(|r| {
                (super::super::yours::relay::id::unhex(&r.fp).is_some() && r.port != 0)
                    .then_some(r)
                    .ok_or(Bad::Malformed)
            })
            .transpose()?;
        Ok(Checked {
            name: self.name.trim().to_owned(),
            user: self.user.clone(),
            os: self.os.clone(),
            port: self.port,
            addresses: addresses.map_err(|_| Bad::Malformed)?,
            host_keys,
            mac,
            broadcast,
            gateway,
            relay,
        })
    }
}

/// What this computer gives: the public key to authorize on the lent computer.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Grant {
    /// `ssh-ed25519 AAAA...`, no comment.
    pub public: String,
    /// The fingerprint of this computer's relay certificate (64 lower case hex digits), so the lent computer lets it ask for a wake.
    #[serde(default)]
    pub relay: Option<String>,
}

impl Grant {
    /// The relay certificate's fingerprint, or `Malformed` when it is not 64 hex digits.
    #[allow(clippy::missing_errors_doc)] // [`Bad::Malformed`].
    pub fn relay_fp(&self) -> Result<Option<String>, Bad> {
        self.relay
            .as_ref()
            .map(|f| {
                super::super::yours::relay::id::unhex(f)
                    .map(|_| f.clone())
                    .ok_or(Bad::Malformed)
            })
            .transpose()
    }

    /// The key, as the two words of an Ed25519 public key, or `Malformed`.
    #[allow(clippy::missing_errors_doc)] // [`Bad::Malformed`]: not one Ed25519 key.
    pub fn checked(&self) -> Result<(String, String), Bad> {
        let mut w = self.public.split_whitespace();
        let (Some(kind), Some(blob), None) = (w.next(), w.next(), w.next()) else {
            return Err(Bad::Malformed);
        };
        let bytes = crate::places::b64::decode(blob)
            .filter(|b| b.len() == 51 && b.starts_with(b"\0\0\0\x0bssh-ed25519"));
        if kind != "ssh-ed25519" || blob.len() > 80 || bytes.is_none() {
            return Err(Bad::Malformed);
        }
        Ok((kind.to_owned(), blob.to_owned()))
    }
}
