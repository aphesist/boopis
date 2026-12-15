//! The host's log: `RUST_LOG` when set, else `info`, with the speech model's page of lines kept quiet.

pub(crate) fn init() {
    use tracing_subscriber::EnvFilter;
    // whisper.cpp writes a page of `info` lines each time the speech model loads (its own log, through `whisper_rs`)
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,boopis_host=info,whisper_rs=warn"));
    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .try_init();
}

/// A command the app runs (`BOOPIS_SURFACE=gui`, `house::held_cli`) logs to its standard error, which the app writes into its own
/// log; a command from a terminal keeps its output clean.
pub(crate) fn for_the_app() {
    if std::env::var("BOOPIS_SURFACE").as_deref() == Ok("gui") {
        init();
    }
}
