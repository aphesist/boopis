//! Pairing by a code both computers show (ADR-0067, spec 2d): over TLS, a committed then revealed exchange gives each side the same
//! six digits (a relay's would differ). Once both people say they match, the lent computer offers how to reach it.

pub mod discover;
pub mod proto;
pub mod tls;
pub mod window;
pub mod wire;

use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use tokio::io::AsyncRead;
use tokio::net::TcpStream;
use tokio_rustls::{TlsAcceptor, TlsConnector};
use tokio_util::sync::CancellationToken;

pub use proto::Role;
pub use window::{Refusal, Window};
pub use wire::{Bad, Checked, Grant, Hello, Offer, RelayOffer};

/// The port the lend screen listens on when it is free.
pub const PORT: u16 = 47077;
/// How long a code is on the screens before the people must have answered.
pub const LIFE: Duration = Duration::from_mins(2);
/// How long this computer waits for the lent one to answer, a little past [`LIFE`].
pub const DECIDE: Duration = Duration::from_secs(130);
const HANDSHAKE: Duration = Duration::from_secs(10);
/// How long a connection has, once it is in, to reach the code: all of it is local frames.
const TO_CODE: Duration = Duration::from_secs(30);
/// How long the lent computer waits for the word that this computer kept the pair, once it has authorized the key.
const KEPT: Duration = Duration::from_mins(1);
const OK: &[u8] = b"ok";
const DONE: &[u8] = b"k";

/// Why a pairing did not happen, as the side that saw it knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fail {
    /// The window was closed or busy: nothing was tried.
    Refused,
    /// The channel could not be made.
    Channel,
    /// The other end's reveal did not open its commitment.
    Wrong,
    /// A person said the codes do not match, or no.
    No,
    /// The peer broke the protocol.
    Bad(Bad),
    /// The lent computer could not do its part (its words, one line).
    Host(String),
}

impl From<Bad> for Fail {
    fn from(b: Bad) -> Self {
        Self::Bad(b)
    }
}

/// What the lent computer does at each point; the lend screen's own state behind it.
#[async_trait]
pub trait Host: Send + Sync {
    /// `peer` asked and the code is `code`: it goes on the lend screen.
    async fn shown(&self, peer: &str, code: &str);
    /// Wait up to `within` for the person's answer: the codes match and lend it, or not.
    async fn approved(&self, peer: &str, within: Duration) -> bool;
    /// What to offer, for the connection that came in on `local`.
    async fn offer(&self, local: IpAddr) -> Result<Offer, String>;
    /// Authorize the key `peer` gave (type and base64).
    async fn authorize(
        &self,
        peer: &str,
        key: &(String, String),
        relay: Option<&str>,
    ) -> Result<(), String>;
    /// Take that key out again: the pair did not complete on the other computer.
    async fn revoke(&self, key: &(String, String));
}

fn peer_fp(c: Option<&[rustls::pki_types::CertificateDer<'_>]>) -> Result<[u8; 32], Fail> {
    c.and_then(<[_]>::first)
        .map(|c| tls::fingerprint(c.as_ref()))
        .ok_or(Fail::Channel)
}

/// This computer's screen: the code is shown and the person's answer (do the codes match) comes back.
#[async_trait]
pub trait Shows: Send + Sync {
    /// Show `code`; whether the person said the other computer shows the same.
    async fn code(&self, code: &str) -> bool;
}

const YES: &[u8] = b"y";

/// Wait for the other end's yes and the person's own, whichever order; a no from either ends it at once.
async fn both<S: AsyncRead + Unpin>(s: &mut S, host: &dyn Host, peer: &str) -> Result<(), Fail> {
    let read = wire::read_frame_for(s, 4, DECIDE);
    let ask = host.approved(peer, LIFE);
    tokio::pin!(read, ask);
    let (mut theirs, mut mine) = (None, None);
    while theirs.is_none() || mine.is_none() {
        tokio::select! {
            r = &mut read, if theirs.is_none() => theirs = Some(r?.as_slice() == YES),
            a = &mut ask, if mine.is_none() => mine = Some(a),
        }
        if theirs == Some(false) || mine == Some(false) {
            return Err(Fail::No);
        }
    }
    Ok(())
}

/// Serve one connection on the lent computer. The window's attempt is taken first; whatever goes wrong after, it has ended, and
/// only an attempt that reached the code counts toward the lockout. `cancel` is the lend being turned off.
#[allow(clippy::missing_errors_doc)] // [`Fail`].
pub async fn accept(
    tcp: TcpStream,
    cfg: Arc<rustls::ServerConfig>,
    mine: [u8; 32],
    win: &Mutex<Window>,
    host: &dyn Host,
    now: &(dyn Fn() -> u64 + Sync),
    cancel: &CancellationToken,
) -> Result<String, Fail> {
    let local = tcp.local_addr().map_err(|_| Fail::Channel)?.ip();
    let mut s = tokio::time::timeout(HANDSHAKE, TlsAcceptor::from(cfg).accept(tcp))
        .await
        .map_err(|_| Fail::Channel)?
        .map_err(|_| Fail::Channel)?;
    let theirs = peer_fp(s.get_ref().1.peer_certificates())?;
    win.lock()
        .map_err(|_| Fail::Refused)?
        .begin(now())
        .map_err(|_| Fail::Refused)?;
    let reached = AtomicBool::new(false);
    let run = async {
        let early = async {
            let hello: Hello = wire::read_json(&mut s).await?;
            let name = hello.name.trim().to_owned();
            if !wire::line(&name, 40) {
                return Err(Fail::Bad(Bad::Malformed));
            }
            let mut sas = proto::Sas::new(Role::Lent, theirs, mine).map_err(|_| Fail::Channel)?;
            let commit = wire::read_frame(&mut s, proto::COMMIT).await?;
            sas.take_commit(&commit).map_err(|_| Fail::Wrong)?;
            wire::write_frame(&mut s, &sas.reveal().map_err(|_| Fail::Wrong)?).await?;
            let reveal = wire::read_frame(&mut s, proto::REVEAL).await?;
            sas.take_reveal(&reveal).map_err(|_| Fail::Wrong)?;
            host.shown(&name, &sas.code().map_err(|_| Fail::Wrong)?)
                .await;
            reached.store(true, Ordering::SeqCst);
            Ok(name)
        };
        let name = tokio::time::timeout(TO_CODE, early)
            .await
            .map_err(|_| Fail::Channel)??;
        both(&mut s, host, &name).await?;
        wire::write_json(&mut s, &host.offer(local).await.map_err(Fail::Host)?).await?;
        let grant: Grant = wire::read_json_for(&mut s, DECIDE).await?;
        let key = grant.checked()?;
        let relay = grant.relay_fp()?;
        if cancel.is_cancelled() {
            return Err(Fail::Refused);
        }
        host.authorize(&name, &key, relay.as_deref())
            .await
            .map_err(Fail::Host)?;
        // the key is in only if this computer says it kept the pair; a word that does not come takes it out again
        let kept = async {
            wire::write_frame(&mut s, OK).await?;
            wire::read_frame_for(&mut s, 4, KEPT).await
        };
        if !matches!(kept.await.as_deref(), Ok(DONE)) {
            host.revoke(&key).await;
            return Err(Fail::Channel);
        }
        Ok(name)
    };
    let out = run.await;
    let at = now();
    let mut w = win.lock().map_err(|_| Fail::Refused)?;
    if out.is_ok() {
        w.succeed();
    } else if reached.load(Ordering::SeqCst) {
        w.end(at);
    } else {
        w.release();
    }
    out
}

/// The pair as this computer holds it between the lent computer's key and this computer's own record: [`Pending::keep`] says the
/// record is kept, and dropping it says it is not, so that the lent computer takes the key out again.
pub struct Pending(tokio_rustls::client::TlsStream<TcpStream>);

impl Pending {
    /// Tell the lent computer the pair is kept.
    pub async fn keep(mut self) {
        let _ = wire::write_frame(&mut self.0, DONE).await;
    }
}

/// Pair with the lent computer at `addr`: the code goes to `shows`, and once both people said it matches, the offer, checked,
/// after the lent computer authorized `public`; the caller keeps the pair or drops it.
#[allow(clippy::missing_errors_doc)] // [`Fail`].
pub async fn connect(
    addr: SocketAddr,
    name: &str,
    public: &str,
    relay: Option<&str>,
    shows: &dyn Shows,
) -> Result<(Checked, Pending), Fail> {
    let id = tls::Identity::make().map_err(|_| Fail::Channel)?;
    let cfg = tls::client_config(&id).map_err(|_| Fail::Channel)?;
    let tcp = tokio::time::timeout(HANDSHAKE, TcpStream::connect(addr))
        .await
        .map_err(|_| Fail::Channel)?
        .map_err(|_| Fail::Channel)?;
    let name_ref = rustls::pki_types::ServerName::try_from(tls::NAME).map_err(|_| Fail::Channel)?;
    let mut s = tokio::time::timeout(HANDSHAKE, TlsConnector::from(cfg).connect(name_ref, tcp))
        .await
        .map_err(|_| Fail::Channel)?
        .map_err(|_| Fail::Channel)?;
    let theirs = peer_fp(s.get_ref().1.peer_certificates())?;
    let mut sas =
        proto::Sas::new(Role::This, id.fingerprint(), theirs).map_err(|_| Fail::Channel)?;
    wire::write_json(
        &mut s,
        &Hello {
            name: name.to_owned(),
        },
    )
    .await?;
    wire::write_frame(&mut s, &sas.commit()).await?;
    let lent = wire::read_frame(&mut s, proto::REVEAL).await?;
    sas.take_reveal(&lent).map_err(|_| Fail::Wrong)?;
    wire::write_frame(&mut s, &sas.reveal().map_err(|_| Fail::Wrong)?).await?;
    let code = sas.code().map_err(|_| Fail::Wrong)?;
    let said = shows.code(&code).await;
    // a lent computer whose person said no has let go already, before this answer: that is its no
    if let Err(b) = wire::write_frame(&mut s, if said { YES } else { b"n" }).await {
        return Err(if b == Bad::Closed {
            Fail::No
        } else {
            Fail::Bad(b)
        });
    }
    if !said {
        return Err(Fail::No);
    }
    let offer: Offer = wire::read_json_for(&mut s, DECIDE).await.map_err(|b| {
        if b == Bad::Closed {
            Fail::No
        } else {
            Fail::Bad(b)
        }
    })?;
    let offer = offer.checked()?;
    if offer.host_keys.is_empty() {
        return Err(Fail::Host("The server sent no key.".to_owned()));
    }
    wire::write_json(
        &mut s,
        &Grant {
            public: public.to_owned(),
            relay: relay.map(str::to_owned),
        },
    )
    .await?;
    let done = wire::read_frame(&mut s, 16).await?;
    if done != OK {
        return Err(Fail::Host("The other computer refused the key.".to_owned()));
    }
    Ok((offer, Pending(s)))
}
