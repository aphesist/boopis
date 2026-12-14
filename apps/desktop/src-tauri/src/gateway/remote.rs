//! A gateway on a server you rent (ADR-0070, `docs/specs/bots-computer.md` 2c): reached by its address and an access key,
//! over `https` and `wss`, with the certificate checked. Nothing here is a tunnel: the engine's own gate, on a non-loopback
//! bind, takes a bearer and hands out single-use tickets, and that is the whole handshake (read at `v0.23.2`):
//!
//! 1. `GET <origin>/api/status` (public) says what answers: `version`, `auth_required`.
//! 2. `POST <origin>/api/auth/ws-ticket` with `Authorization: Bearer <access key>` answers `{ticket, ttl_seconds: 30}`; a ticket
//!    is spent by the first upgrade that presents it.
//! 3. `wss://<host>/<prefix>/api/ws` offering the subprotocols `hermes-gateway-v1` and `hermes-gateway-ticket.<ticket>`, with no
//!    `Origin`. The access key is never in a URL (the engine's own "token" form puts it there; a URL is written to proxies' logs).
//!
//! The access key is held in the secret store (`places`), read when a link dials, and lives in memory only as an [`AccessKey`]:
//! `Debug` prints nothing of it, nothing serialises it, and no error, log or event carries it. A fresh ticket is asked for on every
//! dial: a ticket is never used twice and never kept.
//!
//! Certificates are always checked: the operating system's verifier (as every other HTTPS client of the host, `tls.rs`). The
//! loopback rule of `ws::dial` is relaxed for exactly one case: a [`RemoteTarget`] built from a validated [`Origin`], dialled over
//! `wss` to that host and port.

use std::fmt;
use std::sync::Arc;

use serde::Deserialize;
use url::Url;

use crate::chatgpt::oauth::{Reply, Transport};
use crate::error::{Error, Result, kept};
use crate::hermes::attach::{Dial, EndpointInfo, Ticket};

/// The longest an access key may be: a deployment token is a few dozen characters.
const MAX_KEY: usize = 512;

/// What the person is told when the server did not answer (the design's words, story 6c).
pub const UNREACHABLE: &str = "The server did not answer. Check the address.";
/// What the person is told when the server refused the access key (the design's words, story 6i).
pub const KEY_REFUSED: &str = "The server refused that access key.";

/// An access key. `Debug` shows nothing of it; it is not `Serialize`; [`AccessKey::expose`] is the one way to read it and is
/// called only where it goes into a request header.
#[derive(Clone, PartialEq, Eq)]
pub struct AccessKey(String);

impl AccessKey {
    /// Check a pasted key: surrounding whitespace is dropped; what is left is 1 to 512 visible ASCII characters, so it can
    /// only ever be one header value.
    ///
    /// # Errors
    /// `InvalidInput` for anything else (the words say nothing of the key itself).
    pub fn new(raw: &str) -> Result<Self> {
        let key = raw.trim();
        let ok = !key.is_empty()
            && key.len() <= MAX_KEY
            && key.bytes().all(|b| (0x21..=0x7e).contains(&b));
        if ok {
            Ok(Self(key.to_owned()))
        } else {
            Err(Error::InvalidInput("that is not an access key".into()))
        }
    }

    /// The key, for the one header it is sent in.
    fn expose(&self) -> &str {
        &self.0
    }

    /// `text` with the key taken out of it: for anything a transport said that may be kept for Diagnostics.
    fn scrub(&self, text: &str) -> String {
        text.replace(self.expose(), "<redacted>")
    }
}

impl fmt::Debug for AccessKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("AccessKey(<redacted>)")
    }
}

/// A server's address: `https`, a named host (or a literal address), a port, and the path prefix a reverse proxy may serve the
/// engine under. No credentials, query or fragment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Origin {
    host: String,
    port: u16,
    /// `""` or `/prefix`, no trailing slash.
    prefix: String,
}

impl Origin {
    /// Read what the person typed: `build-box.example.org`, `build-box.example.org:8443`, or a full `https://` address with a
    /// prefix. Without a scheme it is `https`; any other scheme is refused (the key would travel in the clear).
    ///
    /// # Errors
    /// `InvalidInput` for an address that is not one boopis may send a key to.
    pub fn parse(text: &str) -> Result<Self> {
        let bad = || Error::InvalidInput("that is not a server address".into());
        let text = text.trim();
        if text.is_empty()
            || text.len() > 253
            || text.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return Err(bad());
        }
        // the parser would fold `a/../b` into `b`: what was typed is what is judged
        if text.split('/').any(|s| s == "." || s == "..") {
            return Err(bad());
        }
        let full = if text.contains("://") {
            text.to_owned()
        } else {
            format!("https://{text}")
        };
        let url = Url::parse(&full).map_err(|_| bad())?;
        if url.scheme() != "https"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(bad());
        }
        let host = match url.host() {
            Some(url::Host::Domain(d)) if !d.is_empty() => d.to_ascii_lowercase(),
            Some(url::Host::Ipv4(ip)) => ip.to_string(),
            Some(url::Host::Ipv6(ip)) => format!("[{ip}]"),
            _ => return Err(bad()),
        };
        let port = url.port_or_known_default().ok_or_else(bad)?;
        let prefix = url.path().trim_end_matches('/').to_owned();
        if prefix.contains("//") {
            return Err(bad());
        }
        Ok(Self { host, port, prefix })
    }

    /// The host, as the certificate is checked against it (an IPv6 literal in brackets).
    #[must_use]
    pub fn host(&self) -> &str {
        &self.host
    }

    /// `host` or `host:port` (the port left out when it is 443), the way the person's address reads.
    #[must_use]
    pub fn authority(&self) -> String {
        if self.port == 443 {
            self.host.clone()
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }

    fn https(&self, path: &str) -> String {
        format!("https://{}:{}{}{path}", self.host, self.port, self.prefix)
    }

    /// The public liveness probe.
    #[must_use]
    pub fn status_url(&self) -> String {
        self.https("/api/status")
    }

    /// The ticket route.
    #[must_use]
    pub fn ticket_url(&self) -> String {
        self.https("/api/auth/ws-ticket")
    }

    /// The gateway's WebSocket.
    ///
    /// # Errors
    /// `Unavailable` when the address does not make a URL (it was validated, so only a bug).
    pub fn ws_url(&self) -> Result<Url> {
        Url::parse(&format!(
            "wss://{}:{}{}/api/ws",
            self.host, self.port, self.prefix
        ))
        .map_err(|e| Error::Unavailable(e.to_string()))
    }
}

impl fmt::Display for Origin {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}{}", self.authority(), self.prefix)
    }
}

/// How certificates are checked: the operating system's verifier. A test adds the one root its own server's certificate
/// chains to; nothing turns checking off.
#[derive(Clone)]
pub struct Trust {
    config: Arc<rustls::ClientConfig>,
    #[cfg(test)]
    roots: Vec<Vec<u8>>,
}

impl Trust {
    /// The system's trust store.
    ///
    /// # Errors
    /// `Unavailable` when the platform's verifier cannot start.
    pub fn platform() -> Result<Self> {
        use rustls_platform_verifier::BuilderVerifierExt as _;
        let config = rustls::ClientConfig::builder_with_provider(crate::tls::provider())
            .with_safe_default_protocol_versions()
            .map_err(|e| Error::Unavailable(format!("TLS could not start: {e}")))?
            .with_platform_verifier()
            .map_err(|e| Error::Unavailable(format!("the certificate check could not start: {e}")))?
            .with_no_client_auth();
        Ok(Self {
            config: Arc::new(config),
            #[cfg(test)]
            roots: Vec::new(),
        })
    }

    /// Only these roots (DER), for a test's own certificate authority.
    #[cfg(test)]
    pub(crate) fn only(roots: Vec<Vec<u8>>) -> Result<Self> {
        let mut store = rustls::RootCertStore::empty();
        for der in &roots {
            store
                .add(rustls::pki_types::CertificateDer::from(der.clone()))
                .map_err(|e| Error::Unavailable(e.to_string()))?;
        }
        let config = rustls::ClientConfig::builder_with_provider(crate::tls::provider())
            .with_safe_default_protocol_versions()
            .map_err(|e| Error::Unavailable(e.to_string()))?
            .with_root_certificates(store)
            .with_no_client_auth();
        Ok(Self {
            config: Arc::new(config),
            roots,
        })
    }

    /// The TLS settings of the WebSocket's connection.
    #[must_use]
    pub fn client_config(&self) -> Arc<rustls::ClientConfig> {
        self.config.clone()
    }

    /// The settings of the HTTPS requests, checking the same roots.
    #[must_use]
    pub fn http_config(&self) -> ureq::tls::TlsConfig {
        #[cfg(test)]
        if !self.roots.is_empty() {
            let certs: Vec<ureq::tls::Certificate<'static>> = self
                .roots
                .iter()
                .map(|der| ureq::tls::Certificate::from_der(der).to_owned())
                .collect();
            return ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::Rustls)
                .root_certs(ureq::tls::RootCerts::new_with_certs(&certs))
                .unversioned_rustls_crypto_provider(crate::tls::provider())
                .build();
        }
        crate::tls::config()
    }
}

impl fmt::Debug for Trust {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Trust")
    }
}

/// The one place a `wss` dial may go besides loopback: the host and port of a validated [`Origin`], with the trust it is
/// checked by. Only [`RemoteTarget::new`] makes one; `ws::dial` refuses any URL that is not exactly this host and port over `wss`.
#[derive(Clone, Debug)]
pub struct RemoteTarget {
    host: String,
    port: u16,
    trust: Trust,
}

impl RemoteTarget {
    /// The target of `origin`.
    #[must_use]
    pub fn new(origin: &Origin, trust: Trust) -> Self {
        Self {
            host: origin.host.clone(),
            port: origin.port,
            trust,
        }
    }

    /// The host as it is checked (brackets kept on an IPv6 literal).
    #[must_use]
    pub fn host(&self) -> &str {
        &self.host
    }

    /// The port.
    #[must_use]
    pub fn port(&self) -> u16 {
        self.port
    }

    /// The certificate trust.
    #[must_use]
    pub fn trust(&self) -> &Trust {
        &self.trust
    }

    /// Whether `url` is `wss` to this host and port, and nothing else.
    ///
    /// # Errors
    /// `Unavailable` for any other URL.
    pub fn allows(&self, url: &Url) -> Result<()> {
        let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
        let same = url.scheme() == "wss"
            && host == self.host
            && url.port_or_known_default() == Some(self.port);
        if same {
            Ok(())
        } else {
            Err(Error::Unavailable(
                "the dial is not the server that was added".into(),
            ))
        }
    }
}

impl Dial {
    /// A dial of the server `origin` with a fresh `ticket`, over `wss` with `trust`.
    ///
    /// # Errors
    /// `Unavailable` when the address makes no URL.
    pub fn remote(origin: &Origin, ticket: &Ticket, trust: Trust) -> Result<Self> {
        Ok(Self {
            url: origin.ws_url()?,
            subprotocols: ticket.subprotocols(),
            endpoint: EndpointInfo::default(),
            remote: Some(RemoteTarget::new(origin, trust)),
        })
    }
}

/// What `GET /api/status` says that boopis reads: the rest is left alone.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Status {
    /// The engine's version.
    pub version: String,
    /// Whether its gate is engaged. A server whose gate is off cannot take an access key and is refused.
    #[serde(default)]
    pub auth_required: bool,
}

fn no_answer(why: impl AsRef<str>) -> Error {
    kept(
        Error::Bots("hx.places.unreachable", UNREACHABLE.to_owned()),
        why,
    )
}

/// Ask the server what it is: reachable, an engine, and gated.
///
/// # Errors
/// `hx.places.unreachable` for no answer, an answer that is not an engine's, or an engine with no gate.
pub fn probe(wire: &dyn Transport, origin: &Origin) -> Result<Status> {
    let reply = wire
        .get(&origin.status_url(), &[])
        .map_err(|e| no_answer(format!("status: {e}")))?;
    if reply.status != 200 {
        return Err(no_answer(format!("status answered {}", reply.status)));
    }
    let status: Status = serde_json::from_str(&reply.body)
        .map_err(|e| no_answer(format!("status is not an engine's: {e}")))?;
    if !status.auth_required {
        return Err(no_answer(
            "the engine has no access gate (it is not set up for remote access)",
        ));
    }
    Ok(status)
}

/// The ticket route's answer.
#[derive(Deserialize)]
struct Minted {
    ticket: String,
}

/// Ask for a single-use ticket with the access key.
///
/// # Errors
/// `hx.places.refused` when the server refused the key; `hx.places.unreachable` when it did not answer or answered something
/// that is not a ticket.
pub fn mint_ticket(wire: &dyn Transport, origin: &Origin, key: &AccessKey) -> Result<Ticket> {
    let bearer = format!("Bearer {}", key.expose());
    let reply: Reply = wire
        .post_headers(&origin.ticket_url(), &[("Authorization", bearer.as_str())])
        .map_err(|e| no_answer(key.scrub(&format!("ticket: {e}"))))?;
    match reply.status {
        200 => {}
        401 | 403 => {
            return Err(kept(
                Error::Bots("hx.places.refused", KEY_REFUSED.to_owned()),
                format!("ticket refused: {}", reply.status),
            ));
        }
        other => return Err(no_answer(format!("ticket answered {other}"))),
    }
    let minted: Minted = serde_json::from_str(&reply.body)
        .map_err(|_| no_answer("the ticket answer is not a ticket"))?;
    Ticket::new(&minted.ticket).map_err(|_| no_answer("the ticket is malformed"))
}

#[cfg(test)]
mod tests;
