pub mod audio;
pub mod capture;
pub mod fetch;
pub mod model;
pub mod segment;
pub mod service;
pub mod session;
pub mod transcribe;

use std::sync::Arc;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Reason {
    NoMicrophone,
    PermissionDenied,
    ModelDownloadFailed,
    Busy,
    TooLong,
    Failed,
}

impl Reason {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NoMicrophone => "no-microphone",
            Self::PermissionDenied => "permission-denied",
            Self::ModelDownloadFailed => "model-download-failed",
            Self::Busy => "busy",
            Self::TooLong => "too-long",
            Self::Failed => "failed",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    #[error("no microphone: {0}")]
    NoMicrophone(String),
    #[error("the microphone was refused: {0}")]
    PermissionDenied(String),
    #[error("the microphone gives no sound")]
    Silent,
    #[error("the speech model could not be fetched: {0}")]
    ModelFetch(String),
    #[error("the speech model is not the expected file: {0}")]
    ModelMismatch(String),
    #[error("another dictation is listening")]
    Busy,
    #[error("the dictation reached its cap of {} s", .0.as_secs())]
    TooLong(Duration),
    #[error("this processor cannot run the speech model: {0}")]
    Processor(String),
    #[error("{0}")]
    Failed(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    #[must_use]
    pub fn reason(&self) -> Reason {
        match self {
            Self::NoMicrophone(_) => Reason::NoMicrophone,
            Self::PermissionDenied(_) => Reason::PermissionDenied,
            Self::Silent => {
                // HAZARD: with the Windows microphone setting off, the device opens and gives only zeros.
                if cfg!(target_os = "windows") {
                    Reason::PermissionDenied
                } else {
                    Reason::NoMicrophone
                }
            }
            Self::ModelFetch(_) | Self::ModelMismatch(_) => Reason::ModelDownloadFailed,
            Self::Busy => Reason::Busy,
            Self::TooLong(_) => Reason::TooLong,
            Self::Processor(_) | Self::Failed(_) => Reason::Failed,
        }
    }

    #[must_use]
    pub fn retry(&self) -> bool {
        !matches!(self, Self::Processor(_))
    }

    #[must_use]
    pub fn sentence(&self) -> String {
        match self {
            Self::NoMicrophone(_) => "boopis found no microphone. Plug one in, or choose an input in your system's sound settings, then press the mic again.".to_owned(),
            Self::PermissionDenied(_) => format!("boopis is not allowed to use the microphone. {} Then press the mic again.", where_to_allow()),
            Self::Silent => format!("boopis hears nothing from the microphone. Check that it is not muted. {}", where_to_allow()),
            Self::ModelFetch(_) => "boopis could not get its speech model, which it fetches once. Check the connection and press the mic again: it goes on from where it stopped.".to_owned(),
            Self::ModelMismatch(_) => "The speech model on this computer was not the file boopis expects, so it was deleted. Press the mic to fetch it again.".to_owned(),
            Self::Busy => "boopis is already listening for another message. Stop that dictation, then press the mic again.".to_owned(),
            Self::TooLong(cap) => format!("Dictation stops after {}. Press the mic to go on.", plain_duration(*cap)),
            Self::Processor(_) => "Dictation needs a processor with AVX2, which this computer does not have.".to_owned(),
            Self::Failed(_) => "Dictation stopped working. Press the mic to try again.".to_owned(),
        }
    }

    #[must_use]
    pub fn event(&self) -> Event {
        Event::Error {
            reason: self.reason(),
            message: self.sentence(),
            retry: self.retry(),
        }
    }
}

fn where_to_allow() -> &'static str {
    if cfg!(target_os = "macos") {
        "Allow boopis in System Settings, Privacy & Security, Microphone."
    } else if cfg!(target_os = "windows") {
        "In Windows Settings, Privacy & security, Microphone, turn on \"Let desktop apps access your microphone\"."
    } else {
        "Check the input in your system's sound settings."
    }
}

fn plain_duration(d: Duration) -> String {
    let s = d.as_secs();
    if s >= 60 && s.is_multiple_of(60) {
        let m = s / 60;
        format!("{m} minute{}", if m == 1 { "" } else { "s" })
    } else {
        format!("{s} second{}", if s == 1 { "" } else { "s" })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Preparing {
        done: u64,
        total: u64,
    },
    Listening,
    Level {
        level: u16,
    },
    Partial {
        text: String,
    },
    Final {
        text: String,
    },
    Error {
        reason: Reason,
        message: String,
        retry: bool,
    },
    Ended,
}

pub type Sink = Arc<dyn Fn(Event) -> bool + Send + Sync>;

#[derive(Debug, Clone, PartialEq)]
pub struct Tuning {
    pub cap: Duration,
    pub pause: Duration,
    pub partial_every: Duration,
    pub max_stretch: Duration,
    pub min_speech: Duration,
    pub silence_probe: Duration,
    pub speech_floor: f32,
    pub speech_ratio: f32,
    pub model_idle: Duration,
    pub tick: Duration,
}

impl Default for Tuning {
    fn default() -> Self {
        Self {
            cap: Duration::from_mins(5),
            pause: Duration::from_millis(700),
            partial_every: Duration::from_secs(2),
            max_stretch: Duration::from_secs(24),
            min_speech: Duration::from_millis(160),
            silence_probe: Duration::from_secs(3),
            speech_floor: 0.003,
            speech_ratio: 3.0,
            model_idle: Duration::from_mins(2),
            tick: Duration::from_millis(50),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_error_has_one_of_the_reasons_and_a_plain_sentence() {
        let all = [
            Error::NoMicrophone("ALSA lib pcm.c: Unknown PCM default".into()),
            Error::PermissionDenied("0x80070005".into()),
            Error::Silent,
            Error::ModelFetch("https://cdn.example/x: connection reset by peer".into()),
            Error::ModelMismatch("sha256 abc".into()),
            Error::Busy,
            Error::TooLong(Duration::from_mins(5)),
            Error::Processor("avx2".into()),
            Error::Failed("whisper_full_with_state returned 7".into()),
        ];
        let known = [
            "no-microphone",
            "permission-denied",
            "model-download-failed",
            "busy",
            "too-long",
            "failed",
        ];
        for e in &all {
            assert!(known.contains(&e.reason().as_str()), "{e:?}");
            let s = e.sentence();
            for raw in [
                "ALSA",
                "0x8007",
                "https://",
                "sha256",
                "whisper_full",
                "connection reset",
            ] {
                assert!(!s.contains(raw), "{s:?} quotes {raw:?}");
            }
            assert!(s.ends_with('.'), "{s:?}");
        }
        assert_eq!(
            Error::TooLong(Duration::from_mins(5)).sentence(),
            "Dictation stops after 5 minutes. Press the mic to go on."
        );
        assert!(!Error::Processor(String::new()).retry());
        assert!(Error::Busy.retry());
    }
}
