//! Step 3 of `prepare` for a bot whose plugin is off: its link must reach the root's copy first, then the engine enables it,
//! once more only when the engine refused because a settings file changed under it (a writer outside the house's lock).

use std::path::Path;

use super::{BOOPIS, Engine, Layout, links};
use crate::error::{Error, Result};

/// Enable the boopis plugin in the bot's `home`, its link checked first.
pub(super) async fn boopis(engine: &dyn Engine, layout: &Layout, home: &Path) -> Result<()> {
    let source = layout.root.join("plugins").join(BOOPIS);
    if !links::current(&source, home, BOOPIS, layout.strategy) {
        return Err(Error::Bots(
            "hx.bots.prepare_failed",
            "the boopis plugin is not in its folder".to_owned(),
        ));
    }
    match engine.enable_plugin(home, BOOPIS).await {
        Err(e) if changed_meanwhile(&e) => {
            tracing::info!(home = %home.display(), "a settings file changed while the plugin was enabled; trying once more");
            engine.enable_plugin(home, BOOPIS).await
        }
        done => done,
    }
}

/// Whether the engine refused only because a settings file changed between its read and its write (its words end in "retry").
pub(super) fn changed_meanwhile(e: &Error) -> bool {
    let text = e.to_string().to_ascii_lowercase();
    text.contains("changed") && text.contains("; retry")
}

/// A step of `prepare` that failed, in plain words; the engine's own words go to the log and Diagnostics, scrubbed.
pub(super) fn done_problem(what: &str, e: &Error) -> String {
    let said = crate::error::user_message(e.code(), &e.to_string());
    tracing::warn!(
        step = what,
        code = e.code(),
        said = said.as_str(),
        "a step of preparing a bot failed"
    );
    format!("{what}: {said}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_engines_changed_meanwhile_refusal_is_tried_again() {
        let raced = Error::Bots(
            "hx.bots.engine_failed",
            "could not enable boopis: ValueError: Plugin configuration changed since this selection was read; retry.".into(),
        );
        assert!(changed_meanwhile(&raced));
        let published = Error::Bots(
            "hx.bots.engine_failed",
            "plugin configuration changed while preparing publication; retry".into(),
        );
        assert!(changed_meanwhile(&published));
        for other in [
            "No plugin named 'boopis'. Run `hermes plugins list` to see the exact names",
            "Enable 'boopis' refused: a dependency conflict",
        ] {
            assert!(!changed_meanwhile(&Error::Bots(
                "hx.bots.engine_failed",
                other.into()
            )));
        }
    }
}
