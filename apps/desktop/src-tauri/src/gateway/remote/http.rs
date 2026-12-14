//! How the handshake's two plain requests leave: over `ureq` with the TLS settings of the server's trust, so a certificate is checked.
use crate::chatgpt::oauth::Reply;

/// The longest answer read: a status or a ticket is a few hundred bytes.
const MAX_BODY: u64 = 64 * 1024;

/// A GET and a POST with headers and no body. Blocking: run it on `spawn_blocking`. `Err` carries no request data.
pub trait Http: Send + Sync + 'static {
    /// `GET url`.
    fn get(&self, url: &str, headers: &[(&str, &str)]) -> std::result::Result<Reply, String>;
    /// `POST url` with an empty body.
    fn post(&self, url: &str, headers: &[(&str, &str)]) -> std::result::Result<Reply, String>;
    /// `PUT url` with a JSON `body`.
    fn put_json(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> std::result::Result<Reply, String>;
}

/// The real one: no redirects, one timeout for a whole request.
pub struct Tls {
    agent: ureq::Agent,
}

impl Tls {
    /// An agent whose every request ends within `timeout`, with `tls` settings (certificates are always checked).
    #[must_use]
    pub fn new(timeout: std::time::Duration, tls: ureq::tls::TlsConfig) -> Self {
        let agent = ureq::Agent::config_builder()
            .tls_config(tls)
            .http_status_as_error(false)
            .max_redirects(0)
            .timeout_global(Some(timeout))
            .build()
            .new_agent();
        Self { agent }
    }
}

fn read(mut resp: ureq::http::Response<ureq::Body>) -> std::result::Result<Reply, String> {
    let status = resp.status().as_u16();
    let body = resp
        .body_mut()
        .with_config()
        .limit(MAX_BODY)
        .read_to_string()
        .map_err(|e| e.to_string())?;
    Ok(Reply { status, body })
}

impl Http for Tls {
    fn get(&self, url: &str, headers: &[(&str, &str)]) -> std::result::Result<Reply, String> {
        let mut req = self.agent.get(url).header("Accept", "application/json");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        read(req.call().map_err(|e| e.to_string())?)
    }

    fn post(&self, url: &str, headers: &[(&str, &str)]) -> std::result::Result<Reply, String> {
        let mut req = self.agent.post(url).header("Accept", "application/json");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        read(req.send_empty().map_err(|e| e.to_string())?)
    }

    fn put_json(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> std::result::Result<Reply, String> {
        let mut req = self
            .agent
            .put(url)
            .header("Accept", "application/json")
            .header("Content-Type", "application/json");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        read(req.send(body).map_err(|e| e.to_string())?)
    }
}
