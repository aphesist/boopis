//! The asking side: connect to a relay at the certificate pinned at pairing, say one thing, read the answer.

use std::net::SocketAddr;
use std::time::Duration;

use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;

use super::id::{self, Id};
use super::serve::{Reply, Request};
use crate::places::pair::wire;

const STEP: Duration = Duration::from_secs(4);

/// How an ask ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// Nothing answered, or what answered was not the pinned certificate.
    Down,
    /// The relay said no: its reason.
    No(String),
}

/// Ask the relay at `addr`, whose certificate must hash to `pinned`, one `req` with `mine` as the asker's certificate.
#[allow(clippy::missing_errors_doc)] // [`Answer`].
pub async fn ask(
    addr: SocketAddr,
    mine: &Id,
    pinned: [u8; 32],
    req: &Request,
) -> Result<(), Answer> {
    let run = async {
        let cfg = super::id::client_config(mine, pinned).map_err(|_| Answer::Down)?;
        let tcp = TcpStream::connect(addr).await.map_err(|_| Answer::Down)?;
        let name = rustls::pki_types::ServerName::try_from(id::name()).map_err(|_| Answer::Down)?;
        let mut s = TlsConnector::from(cfg)
            .connect(name, tcp)
            .await
            .map_err(|_| Answer::Down)?;
        wire::write_json(&mut s, req)
            .await
            .map_err(|_| Answer::Down)?;
        let r: Reply = wire::read_json(&mut s).await.map_err(|_| Answer::Down)?;
        if r.ok {
            Ok(())
        } else {
            Err(Answer::No(r.why.unwrap_or_default()))
        }
    };
    tokio::time::timeout(STEP, run)
        .await
        .map_err(|_| Answer::Down)?
}
