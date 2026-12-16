//! One engine MCP probe at a time, across every profile: each probe ends by stopping the engine's MCP loop when it looks idle,
//! which pulls the loop from under a probe running beside it. Each outcome goes to the host's log as codes and counts only.

use std::future::Future;
use std::time::{Duration, Instant};

use super::ops::TestReport;
use crate::error::Result;

static TURN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Run `probe` once no other probe runs. Its own timeouts start when it starts, so time spent waiting here never counts
/// against them; nothing that waits on the person may run inside.
pub async fn one_at_a_time<F, Fut>(profile: &str, name: &str, probe: F) -> Result<TestReport>
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<TestReport>>,
{
    let asked = Instant::now();
    let turn = TURN.lock().await;
    let waited = asked.elapsed();
    let started = Instant::now();
    let out = probe().await;
    drop(turn);
    log(profile, name, &out, waited, started.elapsed());
    out
}

/// The outcome's code: none when it connected, the report's or the error's code otherwise, never the engine's words.
fn code_of(out: &Result<TestReport>) -> &str {
    match out {
        Ok(r) if r.ok => "",
        Ok(r) => r.code.as_deref().unwrap_or("hx.connectors.failed"),
        Err(e) => e.code(),
    }
}

fn log(profile: &str, name: &str, out: &Result<TestReport>, waited: Duration, took: Duration) {
    tracing::info!(
        profile,
        connector = name,
        ok = matches!(out, Ok(r) if r.ok),
        code = code_of(out),
        ms = u64::try_from(took.as_millis()).unwrap_or(u64::MAX),
        waited_ms = u64::try_from(waited.as_millis()).unwrap_or(u64::MAX),
        "connector probe"
    );
}

#[cfg(test)]
mod tests {
    use std::io::Write;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::{Arc, Mutex};

    use super::*;
    use crate::error::Error;

    #[derive(Clone, Default)]
    struct Lines(Arc<Mutex<Vec<u8>>>);

    impl Write for Lines {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    impl Lines {
        fn text(&self) -> String {
            String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
        }
    }

    // one test, so no other thread meets the log's callsite while this one's subscriber is set
    #[tokio::test]
    async fn probes_asked_together_run_one_after_the_other_and_log_no_engine_words() {
        let lines = Lines::default();
        let to = lines.clone();
        let sub = tracing_subscriber::fmt()
            .with_writer(move || to.clone())
            .with_ansi(false)
            .finish();
        let _on = tracing::subscriber::set_default(sub);
        let inside = Arc::new(AtomicU32::new(0));
        let most = Arc::new(AtomicU32::new(0));
        let probe = |inside: Arc<AtomicU32>, most: Arc<AtomicU32>| async move {
            let now = inside.fetch_add(1, Ordering::SeqCst) + 1;
            most.fetch_max(now, Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(150)).await;
            inside.fetch_sub(1, Ordering::SeqCst);
            Ok(TestReport::default())
        };
        let begun = Instant::now();
        let (a, b) = tokio::join!(
            one_at_a_time("main", "a", || probe(inside.clone(), most.clone())),
            one_at_a_time("kai", "b", || probe(inside.clone(), most.clone())),
        );
        a.unwrap();
        b.unwrap();
        assert_eq!(most.load(Ordering::SeqCst), 1, "the two probes overlapped");
        assert!(begun.elapsed() >= Duration::from_millis(300));

        let raw = "spawn npx: No such file or directory; Authorization: Bearer sk-live-123";
        let report = TestReport {
            error: Some(raw.into()),
            ..TestReport::default()
        }
        .why();
        let out = one_at_a_time("kai", "context7", || async { Ok(report) }).await;
        assert_eq!(
            out.unwrap().code.as_deref(),
            Some("hx.connectors.program_missing")
        );
        let refused = Error::Connector("hx.connectors.rejected", raw.into());
        let _ = one_at_a_time("main", "github", || async { Err(refused) }).await;
        let text = lines.text();
        for want in [
            "connector probe",
            "connector=\"a\"",
            "connector=\"b\"",
            "profile=\"kai\"",
            "connector=\"context7\"",
            "ok=false",
            "code=\"hx.connectors.program_missing\"",
            "code=\"hx.connectors.rejected\"",
            "waited_ms=",
            " ms=",
        ] {
            assert!(text.contains(want), "{want} missing from {text}");
        }
        for never in ["npx", "No such file", "Bearer", "sk-live"] {
            assert!(!text.contains(never), "{never} reached the log: {text}");
        }
    }
}
