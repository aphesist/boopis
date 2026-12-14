//! The code's window (ADR-0067, spec 2d): a code lives two minutes, serves one try, and three wrong tries close the window.
//! The clock is a number of milliseconds the caller gives, so the tests need no waiting. Nothing here is stored.

/// How long a code lives.
pub const LIFE_MS: u64 = 120_000;
/// The wrong tries that close the window.
pub const WRONG_MAX: u8 = 3;

/// Why a try cannot begin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The window is closed: expired, three wrong tries, or a pair done.
    Closed,
    /// The code is in a try already (one try per code).
    Busy,
}

/// The code on show and what has been tried against it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    code: String,
    born: u64,
    wrong: u8,
    state: State,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Open,
    Trying,
    Closed,
}

/// Six random digits, every one equally likely.
#[allow(clippy::missing_errors_doc)] // The system's random source failed.
pub fn new_code() -> Result<String, String> {
    loop {
        let mut b = [0u8; 4];
        getrandom::fill(&mut b).map_err(|e| e.to_string())?;
        let n = u32::from_be_bytes(b);
        // 4_294 * 10^6 is the largest multiple of a million below 2^32: a higher draw is thrown away, so no digit is likelier
        if n < 4_294_000_000 {
            return Ok(format!("{:06}", n % 1_000_000));
        }
    }
}

/// The code as the person typed it: digits only, six of them.
#[must_use]
pub fn clean(typed: &str) -> Option<String> {
    let d: String = typed.chars().filter(|c| !c.is_whitespace()).collect();
    (d.len() == 6 && d.bytes().all(|b| b.is_ascii_digit())).then_some(d)
}

impl Window {
    /// A window with `code`, born at `now` (ms).
    #[must_use]
    pub fn open(now: u64, code: String) -> Self {
        Self {
            code,
            born: now,
            wrong: 0,
            state: State::Open,
        }
    }

    fn expired(&self, now: u64) -> bool {
        now.saturating_sub(self.born) >= LIFE_MS
    }

    /// Whether nothing more can be tried.
    #[must_use]
    pub fn closed(&self, now: u64) -> bool {
        self.state == State::Closed || self.expired(now)
    }

    /// The code to show: none once the window is closed.
    #[must_use]
    pub fn code(&self, now: u64) -> Option<&str> {
        (!self.closed(now)).then_some(self.code.as_str())
    }

    /// Wrong tries so far.
    #[must_use]
    pub const fn wrong(&self) -> u8 {
        self.wrong
    }

    /// Begin the one try this code serves; the code is the answer, and no second try can begin until this one ends.
    #[allow(clippy::missing_errors_doc)] // [`Refusal::Closed`] or [`Refusal::Busy`].
    pub fn begin(&mut self, now: u64) -> Result<String, Refusal> {
        if self.closed(now) {
            self.state = State::Closed;
            return Err(Refusal::Closed);
        }
        if self.state == State::Trying {
            return Err(Refusal::Busy);
        }
        self.state = State::Trying;
        Ok(self.code.clone())
    }

    /// The try failed (a wrong code, a peer that left, a no): the code is spent. A fresh one is made unless this was the
    /// third wrong try, which closes the window. Returns whether the window is still open.
    pub fn fail(&mut self, now: u64, fresh: String) -> bool {
        self.wrong = self.wrong.saturating_add(1);
        if self.wrong >= WRONG_MAX || self.expired(now) {
            self.state = State::Closed;
            return false;
        }
        self.code = fresh;
        self.born = now;
        self.state = State::Open;
        true
    }

    /// The try worked: the window closes, and the code is not kept.
    pub fn succeed(&mut self) {
        self.state = State::Closed;
        self.code.clear();
    }

    /// Close the window now (the lend screen was closed).
    pub fn close(&mut self) {
        self.state = State::Closed;
        self.code.clear();
    }
}
