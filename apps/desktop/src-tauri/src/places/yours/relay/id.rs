//! The relay's own certificate, kept between runs (the pairing's are per run): each side gives the fingerprint of its relay
//! certificate inside the pairing's confirmed channel, and the relay then talks only to a certificate it was given there.

use std::path::Path;
use std::sync::Arc;

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::{CryptoProvider, WebPkiSupportedAlgorithms};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName, UnixTime};
use rustls::server::danger::{ClientCertVerified, ClientCertVerifier};
use rustls::{
    ClientConfig, DigitallySignedStruct, DistinguishedName, ServerConfig, SignatureScheme,
};
use serde::{Deserialize, Serialize};

use crate::places::b64;
use crate::places::pair::tls::fingerprint;

/// The name the client gives; nothing checks it.
const NAME: &str = "boopis-relay";

/// A kept certificate and its key.
pub struct Id {
    cert: CertificateDer<'static>,
    key: PrivatePkcs8KeyDer<'static>,
}

#[derive(Serialize, Deserialize)]
struct Kept {
    cert: String,
    key: String,
}

impl Id {
    /// The one in `file`, or a new one written there (only the owner's on Unix).
    #[allow(clippy::missing_errors_doc)] // The file or the certificate could not be made.
    pub fn load_or_make(file: &Path) -> Result<Self, String> {
        if let Some(id) = Self::load(file) {
            return Ok(id);
        }
        let made =
            rcgen::generate_simple_self_signed(vec![NAME.to_owned()]).map_err(|e| e.to_string())?;
        let id = Self {
            cert: made.cert.der().clone(),
            key: PrivatePkcs8KeyDer::from(made.signing_key.serialize_der()),
        };
        let text = serde_json::to_vec(&Kept {
            cert: b64::encode(id.cert.as_ref()),
            key: b64::encode(id.key.secret_pkcs8_der()),
        })
        .map_err(|e| e.to_string())?;
        boopis_hostops::write_private(file, &text).map_err(|r| r.message)?;
        Ok(id)
    }

    fn load(file: &Path) -> Option<Self> {
        let kept: Kept = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
        Some(Self {
            cert: CertificateDer::from(b64::decode(&kept.cert)?),
            key: PrivatePkcs8KeyDer::from(b64::decode(&kept.key)?),
        })
    }

    /// The SHA-256 of the certificate.
    #[must_use]
    pub fn fingerprint(&self) -> [u8; 32] {
        fingerprint(self.cert.as_ref())
    }

    /// The fingerprint as 64 lower case hex digits.
    #[must_use]
    pub fn hex(&self) -> String {
        hex(&self.fingerprint())
    }

    fn parts(&self) -> (Vec<CertificateDer<'static>>, PrivateKeyDer<'static>) {
        (
            vec![self.cert.clone()],
            PrivateKeyDer::Pkcs8(self.key.clone_key()),
        )
    }
}

/// 64 lower case hex digits.
#[must_use]
pub fn hex(b: &[u8; 32]) -> String {
    use std::fmt::Write as _;
    b.iter().fold(String::new(), |mut s, x| {
        let _ = write!(s, "{x:02x}");
        s
    })
}

/// A fingerprint written as [`hex`] does, or `None`.
#[must_use]
pub fn unhex(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 || !s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return None;
    }
    let mut out = [0u8; 32];
    for (o, i) in out.iter_mut().zip((0..64).step_by(2)) {
        *o = u8::from_str_radix(&s[i..i + 2], 16).ok()?;
    }
    Some(out)
}

/// Which certificates may speak: the fingerprint is asked of this, the holder's signature of the provider.
pub type Allow = Arc<dyn Fn(&[u8; 32]) -> bool + Send + Sync>;

fn provider() -> Arc<CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

struct Pinned {
    algs: WebPkiSupportedAlgorithms,
    allow: Allow,
}

impl std::fmt::Debug for Pinned {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Pinned").finish_non_exhaustive()
    }
}

impl Pinned {
    fn new(allow: Allow) -> Arc<Self> {
        Arc::new(Self {
            algs: provider().signature_verification_algorithms,
            allow,
        })
    }

    fn ok(&self, c: &CertificateDer<'_>) -> Result<(), rustls::Error> {
        if (self.allow)(&fingerprint(c.as_ref())) {
            Ok(())
        } else {
            Err(rustls::Error::General(
                "not a pinned certificate".to_owned(),
            ))
        }
    }
}

impl ServerCertVerifier for Pinned {
    fn verify_server_cert(
        &self,
        c: &CertificateDer<'_>,
        _: &[CertificateDer<'_>],
        _: &ServerName<'_>,
        _: &[u8],
        _: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        self.ok(c).map(|()| ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        m: &[u8],
        c: &CertificateDer<'_>,
        d: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, d, &self.algs)
    }

    fn verify_tls13_signature(
        &self,
        m: &[u8],
        c: &CertificateDer<'_>,
        d: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, d, &self.algs)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.algs.supported_schemes()
    }
}

impl ClientCertVerifier for Pinned {
    fn root_hint_subjects(&self) -> &[DistinguishedName] {
        &[]
    }

    fn verify_client_cert(
        &self,
        c: &CertificateDer<'_>,
        _: &[CertificateDer<'_>],
        _: UnixTime,
    ) -> Result<ClientCertVerified, rustls::Error> {
        self.ok(c).map(|()| ClientCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        m: &[u8],
        c: &CertificateDer<'_>,
        d: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, d, &self.algs)
    }

    fn verify_tls13_signature(
        &self,
        m: &[u8],
        c: &CertificateDer<'_>,
        d: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, d, &self.algs)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.algs.supported_schemes()
    }
}

/// The relay's side: a client certificate is required and must be one `allow` knows.
#[allow(clippy::missing_errors_doc)] // The configuration could not be made.
pub fn server_config(id: &Id, allow: Allow) -> Result<Arc<ServerConfig>, String> {
    let (chain, key) = id.parts();
    ServerConfig::builder_with_provider(provider())
        .with_protocol_versions(&[&rustls::version::TLS13])
        .map_err(|e| e.to_string())?
        .with_client_cert_verifier(Pinned::new(allow))
        .with_single_cert(chain, key)
        .map(Arc::new)
        .map_err(|e| e.to_string())
}

/// The asker's side: the relay's certificate must be exactly the one pinned at pairing.
#[allow(clippy::missing_errors_doc)] // The configuration could not be made.
pub fn client_config(id: &Id, pinned: [u8; 32]) -> Result<Arc<ClientConfig>, String> {
    let (chain, key) = id.parts();
    ClientConfig::builder_with_provider(provider())
        .with_protocol_versions(&[&rustls::version::TLS13])
        .map_err(|e| e.to_string())?
        .dangerous()
        .with_custom_certificate_verifier(Pinned::new(Arc::new(move |f| *f == pinned)))
        .with_client_auth_cert(chain, key)
        .map(Arc::new)
        .map_err(|e| e.to_string())
}

/// The name a client gives.
#[must_use]
pub const fn name() -> &'static str {
    NAME
}
