//! The socket of a forward, dialled as the gateway expects: a loopback `Host`, the ticket's subprotocols, no `Origin`.

use std::path::Path;
use std::time::Duration;

use crate::error::{Error, Result};
use crate::gateway::link::GatewayConn;
use crate::hermes::attach::Ticket;

/// Whether the process that listens at the other end of `stream` is `pid`. Not knowing it is not a yes.
#[cfg(unix)]
pub fn is_listener(stream: &tokio::net::UnixStream, pid: Option<u32>) -> bool {
    let theirs = stream.peer_cred().ok().and_then(|c| c.pid());
    pid.is_some() && theirs.and_then(|p| u32::try_from(p).ok()) == pid
}

/// Dial the gateway through the forward's socket at `sock`, with `ticket`.
#[cfg(unix)]
#[allow(clippy::missing_errors_doc)] // `Unavailable` for the connect and the handshake, `Timeout` when it takes too long
pub async fn dial(
    sock: &Path,
    pid: Option<u32>,
    ticket: &Ticket,
    max_frame: usize,
    timeout: Duration,
) -> Result<GatewayConn> {
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::http::HeaderValue;
    use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;

    let mut request = "ws://127.0.0.1/api/ws"
        .into_client_request()
        .map_err(|e| Error::Unavailable(e.to_string()))?;
    request.headers_mut().insert(
        "Sec-WebSocket-Protocol",
        HeaderValue::from_str(&ticket.subprotocols().join(", "))
            .map_err(|e| Error::Unavailable(e.to_string()))?,
    );
    let config = WebSocketConfig::default()
        .max_message_size(Some(max_frame))
        .max_frame_size(Some(max_frame));
    let started = std::time::Instant::now();
    let work = async {
        let stream = tokio::net::UnixStream::connect(sock).await?;
        // nothing is sent, the ticket least of all, to a listener that is not the forward's `ssh`
        if !is_listener(&stream, pid) {
            return Err(Error::Unavailable(
                "the forward's socket is not its own".into(),
            ));
        }
        let (ws, _) = tokio_tungstenite::client_async_with_config(request, stream, Some(config))
            .await
            .map_err(|e| Error::Unavailable(format!("websocket handshake: {e}")))?;
        Ok::<_, Error>(crate::gateway::ws::conn_of(ws, started))
    };
    tokio::time::timeout(timeout, work)
        .await
        .map_err(|_| Error::Timeout("the websocket handshake"))?
}

/// This computer has no sockets of this kind for `ssh` to forward to.
#[cfg(not(unix))]
#[allow(clippy::missing_errors_doc)] // always `Unavailable`
pub async fn dial(
    _: &Path,
    _: Option<u32>,
    _: &Ticket,
    _: usize,
    _: Duration,
) -> Result<GatewayConn> {
    Err(Error::Unavailable(
        "tunnels need a Unix socket, which this computer has not".into(),
    ))
}
