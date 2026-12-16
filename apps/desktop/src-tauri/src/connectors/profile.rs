//! Whose connectors a change goes to, in the person's words: a bot's own profile by the bot's name, the main profile as the
//! Settings picker calls it ("The main profile").

use std::path::Path;

/// The bot whose profile `home` is (`<root>/profiles/<bot>`); `None` for the main profile.
#[must_use]
pub fn bot_of(home: &Path) -> Option<String> {
    let parent = home.parent()?;
    (parent.file_name()? == "profiles").then(|| home.file_name()?.to_str().map(str::to_owned))?
}

/// Whose, in a sentence: `kai's`, or `the main profile's`.
#[must_use]
pub fn whose(bot: Option<&str>) -> String {
    bot.map_or_else(|| "the main profile's".to_owned(), |b| format!("{b}'s"))
}

/// The install report's line of where the connector went: `as github, with kai's connectors`.
#[must_use]
pub fn added(name: &str, bot: Option<&str>) -> String {
    format!("as {name}, with {} connectors", whose(bot))
}

/// The review's line of what an install does, for the bot `bot` (`None`: the main profile).
#[must_use]
pub fn effect(bot: Option<&str>) -> String {
    format!(
        "Adds it to {} connectors and tests the connection.",
        whose(bot)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bots_profile_is_named_by_the_bot_and_the_main_one_as_the_picker_calls_it() {
        let kai = Path::new("/home/o/.local/share/dev.aphesist.boopis/engine/profiles/kai");
        assert_eq!(bot_of(kai).as_deref(), Some("kai"));
        assert_eq!(
            effect(bot_of(kai).as_deref()),
            "Adds it to kai's connectors and tests the connection."
        );
        let main = Path::new("/home/o/.local/share/dev.aphesist.boopis/engine");
        assert_eq!(bot_of(main), None);
        assert_eq!(
            effect(None),
            "Adds it to the main profile's connectors and tests the connection."
        );
    }
}
