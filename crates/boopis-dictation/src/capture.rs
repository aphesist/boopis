use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, SyncSender, TrySendError};
use std::sync::{Arc, mpsc};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, FromSample, Sample, SampleFormat, SizedSample};

use crate::audio::{AudioSource, Read, downmix};
use crate::{Error, Result};

pub trait Microphone: Send + Sync + 'static {
    fn open(&self) -> Result<Box<dyn AudioSource>>;
}

#[derive(Debug, Clone, Copy, Default)]
pub struct SystemMicrophone;

const QUEUE: usize = 1024;
const OPEN_WAIT: Duration = Duration::from_secs(10);

enum Message {
    Samples(Vec<f32>),
    Failed(Error),
}

impl Microphone for SystemMicrophone {
    fn open(&self) -> Result<Box<dyn AudioSource>> {
        #[cfg(target_os = "macos")]
        access::ensure()?;
        let (ready_tx, ready_rx) = mpsc::channel::<Result<u32>>();
        let (audio_tx, audio_rx) = mpsc::sync_channel::<Message>(QUEUE);
        let (close_tx, close_rx) = mpsc::channel::<()>();
        std::thread::Builder::new()
            .name("boopis-microphone".into())
            .spawn(move || hold(&ready_tx, audio_tx, &close_rx))
            .map_err(|e| Error::Failed(format!("starting the microphone thread: {e}")))?;
        match ready_rx.recv_timeout(OPEN_WAIT) {
            Ok(Ok(rate)) => Ok(Box::new(Open {
                rate,
                audio: audio_rx,
                failed: None,
                _close: close_tx,
            })),
            Ok(Err(e)) => Err(e),
            Err(_) => Err(Error::Failed(
                "the microphone did not open in time".to_owned(),
            )),
        }
    }
}

#[cfg(target_os = "macos")]
mod access {
    use std::sync::{Mutex, mpsc};
    use std::time::Duration;

    use block2::RcBlock;
    use objc2::runtime::Bool;
    use objc2_av_foundation::{AVAuthorizationStatus, AVCaptureDevice, AVMediaTypeAudio};
    use objc2_foundation::{NSBundle, NSString};

    use crate::{Error, Result};

    const ANSWER_WAIT: Duration = Duration::from_mins(5);

    #[allow(unsafe_code)]
    pub(super) fn ensure() -> Result<()> {
        // SAFETY: a constant string AVFoundation exports, set when the framework is loaded and never written after.
        let Some(audio) = (unsafe { AVMediaTypeAudio }) else {
            return Ok(());
        };
        // SAFETY: a class method that reads the authorization of this process for one of the two media types it takes,
        // and returns an integer. Callable from any thread; nothing is retained.
        let status = unsafe { AVCaptureDevice::authorizationStatusForMediaType(audio) };
        if status == AVAuthorizationStatus::Authorized {
            return Ok(());
        }
        if status == AVAuthorizationStatus::Denied || status == AVAuthorizationStatus::Restricted {
            return Err(Error::PermissionDenied(format!(
                "the system's microphone authorization is {}",
                if status == AVAuthorizationStatus::Denied {
                    "denied"
                } else {
                    "restricted"
                }
            )));
        }
        // HAZARD: macOS ends a process that asks for the microphone without this sentence in its bundle.
        let reason = NSString::from_str("NSMicrophoneUsageDescription");
        if NSBundle::mainBundle()
            .objectForInfoDictionaryKey(&reason)
            .is_none()
        {
            return Ok(());
        }
        let (answered, answer) = mpsc::channel::<bool>();
        let answered = Mutex::new(answered);
        let handler = RcBlock::new(move |granted: Bool| {
            if let Ok(answered) = answered.lock() {
                let _ = answered.send(granted.as_bool());
            }
        });
        tracing::info!("asking the system for the microphone; waiting for the person's answer");
        // SAFETY: the media type is valid, and the block owns what it captures (a sender behind a mutex), is `'static`
        // and may be called on any queue, once; AVFoundation copies it and keeps it until then.
        unsafe { AVCaptureDevice::requestAccessForMediaType_completionHandler(audio, &handler) };
        match answer.recv_timeout(ANSWER_WAIT) {
            Ok(true) => Ok(()),
            Ok(false) => Err(Error::PermissionDenied(
                "the person answered the system's question with no".to_owned(),
            )),
            Err(_) => Err(Error::Failed(
                "the system's question about the microphone was not answered".to_owned(),
            )),
        }
    }
}

fn hold(ready: &Sender<Result<u32>>, audio: SyncSender<Message>, close: &Receiver<()>) {
    match start(audio) {
        Ok((stream, rate)) => {
            if ready.send(Ok(rate)).is_ok() {
                let _ = close.recv();
            }
            drop(stream);
            tracing::debug!("the microphone is closed");
        }
        Err(e) => {
            let _ = ready.send(Err(e));
        }
    }
}

fn start(audio: SyncSender<Message>) -> Result<(cpal::Stream, u32)> {
    let device = cpal::default_host()
        .default_input_device()
        .ok_or_else(|| Error::NoMicrophone("the system has no default input device".to_owned()))?;
    let supported = device.default_input_config().map_err(|e| classify(&e))?;
    let format = supported.sample_format();
    let config = supported.config();
    let (rate, channels) = (config.sample_rate, usize::from(config.channels));
    let stream = match format {
        SampleFormat::F32 => listen::<f32>(&device, config, channels, audio),
        SampleFormat::I16 => listen::<i16>(&device, config, channels, audio),
        SampleFormat::U16 => listen::<u16>(&device, config, channels, audio),
        SampleFormat::I32 => listen::<i32>(&device, config, channels, audio),
        SampleFormat::I24 => listen::<cpal::I24>(&device, config, channels, audio),
        SampleFormat::I8 => listen::<i8>(&device, config, channels, audio),
        SampleFormat::U8 => listen::<u8>(&device, config, channels, audio),
        SampleFormat::U24 => listen::<cpal::U24>(&device, config, channels, audio),
        SampleFormat::U32 => listen::<u32>(&device, config, channels, audio),
        SampleFormat::I64 => listen::<i64>(&device, config, channels, audio),
        SampleFormat::U64 => listen::<u64>(&device, config, channels, audio),
        SampleFormat::F64 => listen::<f64>(&device, config, channels, audio),
        other => {
            return Err(Error::Failed(format!(
                "the microphone's sample format {other} is not one boopis reads"
            )));
        }
    }
    .map_err(|e| classify(&e))?;
    stream.play().map_err(|e| classify(&e))?;
    tracing::info!(rate, channels, %format, "the microphone is open");
    Ok((stream, rate))
}

fn listen<T>(
    device: &cpal::Device,
    config: cpal::StreamConfig,
    channels: usize,
    audio: SyncSender<Message>,
) -> std::result::Result<cpal::Stream, cpal::Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let errors = audio.clone();
    let lost = Arc::new(AtomicU64::new(0));
    device.build_input_stream(
        config,
        move |data: &[T], _: &cpal::InputCallbackInfo| {
            let mut mono = Vec::new();
            downmix(data, channels, f32::from_sample, &mut mono);
            if let Err(TrySendError::Full(_)) = audio.try_send(Message::Samples(mono)) {
                let n = lost.fetch_add(1, Ordering::Relaxed);
                if n.is_multiple_of(100) {
                    tracing::warn!(
                        blocks = n + 1,
                        "the dictation fell behind the microphone; audio was dropped"
                    );
                }
            }
        },
        move |e: cpal::Error| match e.kind() {
            ErrorKind::Xrun | ErrorKind::DeviceChanged | ErrorKind::RealtimeDenied => {
                tracing::debug!(error = %e, "the microphone hiccuped");
            }
            _ => {
                let _ = errors.try_send(Message::Failed(classify(&e)));
            }
        },
        None,
    )
}

fn classify(e: &cpal::Error) -> Error {
    let raw = e.to_string();
    match e.kind() {
        ErrorKind::PermissionDenied => Error::PermissionDenied(raw),
        ErrorKind::DeviceNotAvailable | ErrorKind::HostUnavailable => Error::NoMicrophone(raw),
        _ if refused_in_words(&raw) => Error::PermissionDenied(raw),
        _ => Error::Failed(format!("the microphone: {raw}")),
    }
}

fn refused_in_words(raw: &str) -> bool {
    let raw = raw.to_ascii_lowercase();
    raw.contains("0x80070005") || raw.contains("access is denied") || raw.contains("e_accessdenied")
}

struct Open {
    rate: u32,
    audio: Receiver<Message>,
    failed: Option<Error>,
    _close: Sender<()>,
}

impl AudioSource for Open {
    fn rate(&self) -> u32 {
        self.rate
    }

    fn read(&mut self, wait: Duration) -> Read {
        if let Some(e) = self.failed.take() {
            return Read::Failed(e);
        }
        let first = match self.audio.recv_timeout(wait) {
            Ok(Message::Samples(s)) => s,
            Ok(Message::Failed(e)) => return Read::Failed(e),
            Err(RecvTimeoutError::Timeout) => return Read::Idle,
            Err(RecvTimeoutError::Disconnected) => {
                return Read::Failed(Error::NoMicrophone(
                    "the microphone's stream ended".to_owned(),
                ));
            }
        };
        let mut samples = first;
        while let Ok(more) = self.audio.try_recv() {
            match more {
                Message::Samples(s) => samples.extend_from_slice(&s),
                Message::Failed(e) => {
                    self.failed = Some(e);
                    break;
                }
            }
        }
        Read::Samples(samples)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refusal_is_recognised_in_the_words_windows_uses() {
        assert!(refused_in_words("WASAPI: Access is denied. (0x80070005)"));
        assert!(refused_in_words("HRESULT(0x80070005)"));
        assert!(!refused_in_words("The device is busy"));
        assert!(matches!(
            classify(&cpal::Error::from(ErrorKind::PermissionDenied)),
            Error::PermissionDenied(_)
        ));
        assert!(matches!(
            classify(&cpal::Error::from(ErrorKind::DeviceNotAvailable)),
            Error::NoMicrophone(_)
        ));
        assert!(matches!(
            classify(&cpal::Error::from(ErrorKind::HostUnavailable)),
            Error::NoMicrophone(_)
        ));
        assert!(matches!(
            classify(&cpal::Error::from(ErrorKind::UnsupportedConfig)),
            Error::Failed(_)
        ));
    }

    #[test]
    fn the_system_microphone_opens_or_says_why_not() {
        match SystemMicrophone.open() {
            Ok(mut source) => {
                assert!(source.rate() >= 8_000, "rate {}", source.rate());
                let mut heard = 0;
                for _ in 0..20 {
                    match source.read(Duration::from_millis(50)) {
                        Read::Samples(s) => heard += s.len(),
                        Read::Idle => {}
                        Read::End => panic!("a microphone does not end"),
                        Read::Failed(e) => {
                            println!("the microphone opened and then failed: {e}");
                            return;
                        }
                    }
                }
                println!(
                    "a microphone at {} Hz gave {heard} samples in a second",
                    source.rate()
                );
            }
            Err(e) => {
                println!("no usable microphone here ({}): {e}", e.reason().as_str());
                assert!(
                    matches!(
                        e,
                        Error::NoMicrophone(_) | Error::PermissionDenied(_) | Error::Failed(_)
                    ),
                    "{e:?}"
                );
            }
        }
    }
}
