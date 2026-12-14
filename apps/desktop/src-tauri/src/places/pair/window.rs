//! The pairing window (ADR-0067, spec 2d): an attempt lives two minutes, one at a time, and three ended attempts close the window.
//! The clock is a number of milliseconds the caller gives, so the tests need no waiting. Nothing of a code is kept here.

/// How long an attempt may start after the window opened, or after the last one ended.
pub const LIFE_MS: u64 = 120_000;
/// The ended attempts that close the window.
pub const ENDED_MAX: u8 = 3;

/// Why an attempt cannot begin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The window is closed: expired, three ended attempts, or a pair done.
    Closed,
    /// An attempt is going already (one at a time).
    Busy,
}

/// What has been tried.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    born: u64,
    ended: u8,
    state: State,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Open,
    Trying,
    Closed,
}

impl Window {
    /// A window opened at `now` (ms).
    #[must_use]
    pub const fn open(now: u64) -> Self {
        Self {
            born: now,
            ended: 0,
            state: State::Open,
        }
    }

    const fn expired(&self, now: u64) -> bool {
        now.saturating_sub(self.born) >= LIFE_MS && !matches!(self.state, State::Trying)
    }

    /// Whether nothing more can be tried.
    #[must_use]
    pub const fn closed(&self, now: u64) -> bool {
        matches!(self.state, State::Closed) || self.expired(now)
    }

    /// Attempts that ended without a pair (a mismatch, a no, a cancel, a peer that left).
    #[must_use]
    pub const fn ended(&self) -> u8 {
        self.ended
    }

    /// Begin the one attempt at a time.
    #[allow(clippy::missing_errors_doc)] // [`Refusal::Closed`] or [`Refusal::Busy`].
    pub fn begin(&mut self, now: u64) -> Result<(), Refusal> {
        if self.closed(now) {
            self.state = State::Closed;
            return Err(Refusal::Closed);
        }
        if self.state == State::Trying {
            return Err(Refusal::Busy);
        }
        self.state = State::Trying;
        Ok(())
    }

    /// The attempt ended without a pair. The window stays open for another, unless that was the third. Returns whether it is open.
    pub fn end(&mut self, now: u64) -> bool {
        self.ended = self.ended.saturating_add(1);
        if self.ended >= ENDED_MAX {
            self.state = State::Closed;
            return false;
        }
        self.born = now;
        self.state = State::Open;
        true
    }

    /// The attempt went away before it reached the code (a connection that said nothing worth hearing): it is not counted, the
    /// window keeps its age, and the next may begin.
    pub fn release(&mut self) {
        if self.state == State::Trying {
            self.state = State::Open;
        }
    }

    /// The attempt worked: the window closes.
    pub fn succeed(&mut self) {
        self.state = State::Closed;
    }

    /// Close the window now (the lend screen was closed).
    pub fn close(&mut self) {
        self.state = State::Closed;
    }
}
