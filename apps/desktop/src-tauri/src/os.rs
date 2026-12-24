//! OS integration that is pure enough to test: the external-URL allowlist, the path of a picked folder, and the
//! bounds on notifications. The Tauri calls themselves are in `commands.rs`.

use std::path::Path;

use url::Url;

use crate::error::{Error, Result, kept};

/// Validate a URL before handing it to the OS opener: `http` or `https`, a host, no credentials, bounded.
///
/// # Errors
/// `InvalidInput` for anything else (`file:`, `javascript:`, custom schemes, `user:pass@`).
pub fn validate_external_url(raw: &str) -> Result<Url> {
    if raw.len() > 2048 || raw.chars().any(char::is_control) {
        return Err(Error::InvalidInput(
            "the URL is too long or has control characters".into(),
        ));
    }
    let url = Url::parse(raw).map_err(|e| Error::InvalidInput(format!("not a URL: {e}")))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(Error::InvalidInput(format!(
            "only http and https links open, not {}",
            url.scheme()
        )));
    }
    if url.host_str().is_none_or(str::is_empty)
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(Error::InvalidInput(
            "the URL needs a host and no credentials".into(),
        ));
    }
    Ok(url)
}

pub(crate) fn picked_folder(picked: &Path) -> Result<String> {
    picked
        .to_str()
        .filter(|_| picked.is_absolute())
        .map(str::to_owned)
        .ok_or_else(|| Error::InvalidInput("not a folder boopis can work in".into()))
}

#[must_use]
pub(crate) fn did_not_open(why: &str, said: &impl std::fmt::Display) -> Error {
    kept(Error::Os(why.to_owned()), said.to_string())
}

pub(crate) async fn settle(after: std::time::Duration) {
    tokio::time::sleep(after).await;
    let _ = tokio::task::spawn_blocking(return_free_memory).await;
}

#[allow(unsafe_code)]
pub(crate) fn return_free_memory() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    // SAFETY: `malloc_trim` takes no pointer and locks each arena itself; it only gives unused pages back to the kernel.
    unsafe {
        libc::malloc_trim(0);
    }
}

/// Bound a notification's text.
///
/// # Errors
/// `InvalidInput` when the title or body is empty or too long.
pub fn validate_notification(title: &str, body: &str) -> Result<()> {
    if title.is_empty() || title.chars().count() > 120 || body.chars().count() > 500 {
        return Err(Error::InvalidInput(
            "a notification has a title of 1 to 120 characters and a body of at most 500".into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_web_links_open() {
        assert!(validate_external_url("https://example.com/a?b=c#d").is_ok());
        assert!(validate_external_url("http://localhost:3000").is_ok());
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,x",
            "ssh://host",
            "hermes://install?x=1",
            "https://user:pw@example.com",
            "https://",
            "not a url",
            "https://example.com/\u{0007}",
            &format!("https://example.com/{}", "a".repeat(2100)),
        ] {
            assert!(validate_external_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_picked_folder_is_handed_over_whole() {
        assert_eq!(
            picked_folder(Path::new("/home/u/projects/x")).unwrap(),
            "/home/u/projects/x"
        );
        assert_eq!(
            picked_folder(Path::new("/mnt/data/x")).unwrap(),
            "/mnt/data/x"
        );
        assert!(picked_folder(Path::new("~/projects/x")).is_err());
    }

    #[test]
    fn what_a_launcher_said_never_reaches_the_person() {
        let said = "Launcher \"gio\" \"open\" \"/home/u/x/NOTES.md\" failed with ExitStatus(512)";
        let shown = crate::error::shown(did_not_open("No app opened that file.", &said));
        assert_eq!(shown, "No app opened that file.");
    }

    #[test]
    fn notifications_are_bounded() {
        assert!(validate_notification("Done", "").is_ok());
        assert!(validate_notification("", "x").is_err());
        assert!(validate_notification(&"t".repeat(121), "").is_err());
        assert!(validate_notification("t", &"b".repeat(501)).is_err());
    }
}
