//! Raw words kept for Diagnostics never carry a secret: not in the log line, not in the ring the webview reads (`recent`).

use std::io::Write;
use std::sync::{Arc, Mutex};

use tracing::Dispatch;

use crate::chatgpt::oauth::{Reply, Transport};
use crate::error::recent;
use crate::xai::oauth::{self, Endpoints, Refreshed};

/// A writer into a buffer, to read what was logged.
#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl Write for Log {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// What `run` logs on this thread. `run` must not hop threads: a `spawn_blocking` thread does not see this thread's default.
fn logged(run: impl FnOnce()) -> String {
    let log = Log::default();
    let sink = log.clone();
    let capture = Dispatch::new(
        tracing_subscriber::fmt()
            .with_max_level(tracing::Level::TRACE)
            .with_ansi(false)
            .with_writer(move || sink.clone())
            .finish(),
    );
    // With one dispatcher alive, tracing-core sets a callsite's interest from the default of the thread that first hits it (often a
    // blocking thread with none), and keeps `never`; a second live one makes every rebuild ask the list, which holds the capture.
    let _second = Dispatch::new(tracing::subscriber::NoSubscriber::default());
    tracing::dispatcher::with_default(&capture, || {
        tracing::callsite::rebuild_interest_cache();
        run();
    });
    String::from_utf8(log.0.lock().unwrap().clone()).unwrap()
}

/// One answer for every request.
struct Answer(u16, String);

impl Transport for Answer {
    fn post(&self, _: &str, _: &str, _: &str) -> std::result::Result<Reply, String> {
        Ok(Reply {
            status: self.0,
            body: self.1.clone(),
        })
    }
}

fn nowhere(text: &str, secrets: &[&str]) {
    for s in secrets {
        assert!(!text.contains(s), "a secret reached the log: {s}\n{text}");
        let kept = recent();
        assert!(
            kept.iter().all(|r| !r.detail.contains(s)),
            "a secret reached Diagnostics: {s}"
        );
    }
}

/// The path that was seen leaking: xAI's renewal answers with an error that echoes the token it was sent (short: only the
/// caller knows it) and a fresh one (long: its shape gives it away). The person reads plain words; the log keeps what helps.
#[test]
fn a_sign_in_answer_that_echoes_tokens_keeps_neither_in_the_log_nor_in_diagnostics() {
    let sent = "rt-fake-sent-1";
    let fresh = "xat-FAKE0aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0u";
    let body = format!(
        r#"{{"error":"server_error","detail":"{sent} is not valid now","access_token":"{fresh}","refresh_token":"rt-fake-2"}}"#
    );
    let t = Answer(500, body);
    let mut shown = String::new();
    let log = logged(|| match oauth::refresh(&t, &Endpoints::xai(), sent) {
        Err(e) => shown = e.to_string(),
        Ok(Refreshed::Tokens(_)) => panic!("a 500 is not tokens"),
        Ok(_) => panic!("a 500 is not a refusal"),
    });
    assert!(
        log.contains("raw error text kept for Diagnostics")
            && log.contains("code=\"hx.provider.signin_failed\"")
            && log.contains("xAI, renewing the sign-in: HTTP 500")
            && log.contains("server_error"),
        "the log keeps the step, the status and the service's words: {log}"
    );
    nowhere(&format!("{log}{shown}"), &[sent, fresh, "rt-fake-2"]);
}

/// A failed bot turn keeps the engine's words (`bots/run.rs`, `rooms/run.rs`): an HTTP client's error names the URL, and a key in
/// its query goes while the host, the path and the status stay.
#[test]
fn an_engine_error_with_a_key_in_a_url_keeps_the_host_and_the_status() {
    let key = "AIzaFAKE0123456789abcdefFAKEfake01234";
    let other = "sk-proj-FAKEfake0123456789abcdef";
    let raw = format!(
        "Error code: 400 - Client error '400 Bad Request' for url \
         'https://generativelanguage.googleapis.example/v1beta/models/gemini-2.5-pro:generateContent?key={key}&alt=sse'; \
         Incorrect API key provided: {other}"
    );
    let log = logged(|| crate::error::keep("hx.bots.turn_failed", &raw));
    nowhere(&log, &[key, other]);
    assert!(
        log.contains(
            "https://generativelanguage.googleapis.example/v1beta/models/gemini-2.5-pro:generateContent?key=[removed]&alt=sse"
        ) && log.contains("400 Bad Request")
            && log.contains("Incorrect API key provided: [removed]"),
        "{log}"
    );
}
