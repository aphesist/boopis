//! The admin password of a bare server: held in a buffer that is overwritten when it is dropped, shown by nothing, and
//! written to nothing but the open SSH session's input.

use zeroize::{Zeroize, Zeroizing};

use crate::error::{Error, Result};

/// The longest password boopis takes.
const MAX: usize = 1024;

/// The password, once. No `Display`, no `Serialize`, and a `Debug` that says nothing.
pub struct Password(Zeroizing<Vec<u8>>);

impl std::fmt::Debug for Password {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Password(..)")
    }
}

impl Password {
    /// Take `text` (and overwrite it): one line, not empty, no NUL.
    #[allow(clippy::missing_errors_doc)] // `InvalidInput` for a password `sudo` could not read from a line
    pub fn take(mut text: String) -> Result<Self> {
        let ok = !text.is_empty() && text.len() <= MAX && !text.contains(['\n', '\r', '\0']);
        let kept = Zeroizing::new(text.as_bytes().to_vec());
        text.zeroize();
        if ok {
            Ok(Self(kept))
        } else {
            Err(Error::InvalidInput(
                "That password cannot be typed on a line.".to_owned(),
            ))
        }
    }

    /// The bytes `sudo -S` reads: the password and a newline, in a buffer that is overwritten too.
    #[must_use]
    pub fn line(&self) -> Zeroizing<Vec<u8>> {
        let mut out = Zeroizing::new(Vec::with_capacity(self.0.len() + 1));
        out.extend_from_slice(&self.0);
        out.push(b'\n');
        out
    }

    /// The password as text for the one in-process login that needs a `String`; overwritten when dropped (what the client
    /// copies from it is its own).
    #[must_use]
    pub fn reveal(&self) -> Zeroizing<String> {
        Zeroizing::new(String::from_utf8_lossy(&self.0).into_owned())
    }

    /// Whether `text` holds the password: what a log, an event or a line from the server must never do.
    #[must_use]
    pub fn is_in(&self, text: &str) -> bool {
        let needle = &self.0[..];
        !needle.is_empty() && text.as_bytes().windows(needle.len()).any(|w| w == needle)
    }

    /// `text` with the password (if it is there) taken out, for what a failed run says about itself.
    #[must_use]
    pub fn scrub(&self, text: &str) -> String {
        match std::str::from_utf8(&self.0) {
            Ok(p) if !p.is_empty() => text.replace(p, "***"),
            _ => text.to_owned(),
        }
    }
}
