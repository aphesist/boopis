//! Pairing by a code (ADR-0067, spec 2d): over TLS, each side proves it knows the code, bound to both certificates. Then the
//! lent computer, once its person said yes, offers how to reach it, and this one gives its public key.

pub mod discover;
pub mod proto;
pub mod tls;
pub mod window;
pub mod wire;

use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use rand_core::OsRng;
use tokio::net::TcpStream;
use tokio_rustls::{TlsAcceptor, TlsConnector};

pub use proto::Role;
pub use window::{Refusal, Window, clean, new_code};
pub use wire::{Bad, Checked, Grant, Hello, Offer};

/// The port the lend screen listens on when it is free.
pub const PORT: u16 = 47077;
/// How long this computer waits for the person on the lent one to say yes.
pub const DECIDE: Duration = Duration::from_secs(130);
const HANDSHAKE: Duration = Duration::from_secs(10);
const OK: &[u8] = b"ok";

/// Why a pairing did not happen, as the side that saw it knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fail {
    /// The window was closed or busy: nothing was tried.
    Refused,
    /// The channel could not be made.
    Channel,
    /// The code did not prove out.
    Wrong,
    /// The person on the lent computer said no.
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
    /// The code is proven and `peer` asked: wait up to `within` for the person's answer.
    async fn approved(&self, peer: &str, within: Duration) -> bool;
    /// What to offer, for the connection that came in on `local`.
    async fn offer(&self, local: IpAddr) -> Result<Offer, String>;
    /// Authorize the key `peer` gave (type and base64).
    async fn authorize(&self, peer: &str, key: &(String, String)) -> Result<(), String>;
}

fn peer_fp(c: Option<&[rustls::pki_types::CertificateDer<'_>]>) -> Result<[u8; 32], Fail> {
    c.and_then(<[_]>::first)
        .map(|c| tls::fingerprint(c.as_ref()))
        .ok_or(Fail::Channel)
}

/// Serve one connection on the lent computer. The window's one try is taken first; whatever goes wrong after, the code is spent.
#[allow(clippy::missing_errors_doc)] // [`Fail`].
pub async fn accept(
    tcp: TcpStream,
    cfg: Arc<rustls::ServerConfig>,
    mine: [u8; 32],
    win: &Mutex<Window>,
    host: &dyn Host,
    now: &(dyn Fn() -> u64 + Sync),
) -> Result<String, Fail> {
    let local = tcp.local_addr().map_err(|_| Fail::Channel)?.ip();
    let mut s = tokio::time::timeout(HANDSHAKE, TlsAcceptor::from(cfg).accept(tcp))
        .await
        .map_err(|_| Fail::Channel)?
        .map_err(|_| Fail::Channel)?;
    let theirs = peer_fp(s.get_ref().1.peer_certificates())?;
    let code = win
        .lock()
        .map_err(|_| Fail::Refused)?
        .begin(now())
        .map_err(|_| Fail::Refused)?;
    let run = async {
        let (start, msg) = proto::start(Role::Lent, &code, OsRng);
        let first = wire::read_frame(&mut s, proto::PAKE_MAX).await?;
        wire::write_frame(&mut s, &msg).await?;
        let key = start.finish(&first).ok_or(Fail::Wrong)?;
        let k = proto::tag_key(&key, &theirs, &mine);
        let got = wire::read_frame(&mut s, 64).await?;
        if !proto::tag_ok(&k, Role::This, &got) {
            return Err(Fail::Wrong);
        }
        wire::write_frame(&mut s, &proto::tag(&k, Role::Lent)).await?;
        let hello: Hello = wire::read_json(&mut s).await?;
        if !host.approved(hello.name.trim(), DECIDE).await {
            return Err(Fail::No);
        }
        wire::write_json(&mut s, &host.offer(local).await.map_err(Fail::Host)?).await?;
        let grant: Grant = wire::read_json_for(&mut s, DECIDE).await?;
        host.authorize(hello.name.trim(), &grant.checked()?)
            .await
            .map_err(Fail::Host)?;
        wire::write_frame(&mut s, OK).await?;
        Ok(hello.name.trim().to_owned())
    };
    let out = run.await;
    let at = now();
    let mut w = win.lock().map_err(|_| Fail::Refused)?;
    if out.is_ok() {
        w.succeed();
    } else {
        // a code is spent by its one try; the next is a fresh one
        w.fail(at, new_code().unwrap_or_default());
    }
    out
}

/// Pair with the lent computer at `addr` using `code`: its offer, checked, once its person said yes and it authorized `public`.
#[allow(clippy::missing_errors_doc)] // [`Fail`].
pub async fn connect(
    addr: SocketAddr,
    code: &str,
    name: &str,
    public: &str,
) -> Result<Checked, Fail> {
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
    let (start, msg) = proto::start(Role::This, code, OsRng);
    wire::write_frame(&mut s, &msg).await?;
    let second = wire::read_frame(&mut s, proto::PAKE_MAX)
        .await
        .map_err(|_| Fail::Wrong)?;
    let key = start.finish(&second).ok_or(Fail::Wrong)?;
    let k = proto::tag_key(&key, &id.fingerprint(), &theirs);
    wire::write_frame(&mut s, &proto::tag(&k, Role::This)).await?;
    // a lent computer that did not get the same code closes here
    let got = wire::read_frame(&mut s, 64)
        .await
        .map_err(|_| Fail::Wrong)?;
    if !proto::tag_ok(&k, Role::Lent, &got) {
        return Err(Fail::Wrong);
    }
    wire::write_json(
        &mut s,
        &Hello {
            name: name.to_owned(),
        },
    )
    .await?;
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
        },
    )
    .await?;
    let done = wire::read_frame(&mut s, 16).await?;
    if done != OK {
        return Err(Fail::Host("The other computer refused the key.".to_owned()));
    }
    Ok(offer)
}
