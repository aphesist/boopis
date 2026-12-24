use std::collections::VecDeque;

use crate::audio::{FRAME, MODEL_RATE, rms};
use crate::{Error, Event, Tuning};

#[derive(Clone, PartialEq)]
pub struct Job {
    pub id: u64,
    pub audio: Vec<f32>,
    pub prompt: String,
    pub last: bool,
    pub stretch: u64,
}

impl std::fmt::Debug for Job {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Job")
            .field("id", &self.id)
            .field("samples", &self.audio.len())
            .field("prompt_chars", &self.prompt.chars().count())
            .field("last", &self.last)
            .field("stretch", &self.stretch)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Emit(Event),
    Transcribe(Job),
    CloseSource,
    Done,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Listening,
    Finishing,
    Over,
}

#[derive(Debug, Clone, Copy)]
struct Pending {
    id: u64,
    last: bool,
    stretch: u64,
}

#[derive(Debug)]
pub struct Segmenter {
    tuning: Tuning,
    phase: Phase,
    stretch: Vec<f32>,
    frame: Vec<f32>,
    stretch_no: u64,
    speech: usize,
    quiet: usize,
    since_partial: usize,
    noise: f32,
    heard: u64,
    all_zero: bool,
    pending: VecDeque<Pending>,
    next_id: u64,
    context: String,
    last_partial: String,
    closing: Option<Error>,
    meter: Option<(usize, f32)>,
}

const LEVEL_EVERY: usize = MODEL_RATE as usize / 30;

const CONTEXT_CHARS: usize = 200;
const LEAD_IN: usize = MODEL_RATE as usize * 3 / 10;
const TAIL: usize = MODEL_RATE as usize / 5;
const NOISE_CEILING: f32 = 0.01;

#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]
fn samples(d: std::time::Duration) -> usize {
    (d.as_secs_f64() * f64::from(MODEL_RATE)).round() as usize
}

impl Segmenter {
    #[must_use]
    pub fn new(tuning: Tuning) -> Self {
        Self {
            tuning,
            phase: Phase::Listening,
            stretch: Vec::new(),
            frame: Vec::with_capacity(FRAME),
            stretch_no: 0,
            speech: 0,
            quiet: 0,
            since_partial: 0,
            noise: NOISE_CEILING,
            heard: 0,
            all_zero: true,
            pending: VecDeque::new(),
            next_id: 1,
            context: String::new(),
            last_partial: String::new(),
            closing: None,
            meter: None,
        }
    }

    #[must_use]
    pub fn metered(mut self) -> Self {
        self.meter = Some((0, 0.0));
        self
    }

    #[must_use]
    pub fn listening(&self) -> bool {
        self.phase == Phase::Listening
    }

    #[must_use]
    pub fn over(&self) -> bool {
        self.phase == Phase::Over
    }

    #[must_use]
    pub fn heard(&self) -> std::time::Duration {
        #[allow(clippy::cast_precision_loss)]
        std::time::Duration::from_secs_f64(self.heard as f64 / f64::from(MODEL_RATE))
    }

    pub fn feed(&mut self, audio: &[f32]) -> Vec<Step> {
        let mut steps = Vec::new();
        let cap = samples(self.tuning.cap) as u64;
        for sample in audio {
            if self.phase != Phase::Listening {
                break;
            }
            self.heard += 1;
            self.all_zero &= *sample == 0.0;
            self.frame.push(*sample);
            if self.frame.len() == FRAME {
                self.take_frame(&mut steps);
            }
            if self.phase == Phase::Listening && self.heard >= cap {
                self.finish(Some(Error::TooLong(self.tuning.cap)), &mut steps);
            }
        }
        if self.phase == Phase::Listening
            && self.all_zero
            && self.heard >= samples(self.tuning.silence_probe) as u64
        {
            self.finish(Some(Error::Silent), &mut steps);
        }
        steps
    }

    pub fn stop(&mut self) -> Vec<Step> {
        let mut steps = Vec::new();
        self.finish(None, &mut steps);
        steps
    }

    pub fn fail(&mut self, error: Error) -> Vec<Step> {
        let mut steps = Vec::new();
        self.finish(Some(error), &mut steps);
        steps
    }

    pub fn transcribed(&mut self, id: u64, answer: Result<String, Error>) -> Vec<Step> {
        let mut steps = Vec::new();
        if self.pending.front().is_none_or(|p| p.id != id) {
            return steps;
        }
        let Some(asked) = self.pending.pop_front() else {
            return steps;
        };
        match answer {
            Ok(text) => {
                let text = text.trim();
                if asked.last {
                    self.last_partial.clear();
                    if !text.is_empty() {
                        self.remember(text);
                        steps.push(Step::Emit(Event::Final {
                            text: text.to_owned(),
                        }));
                    }
                } else if asked.stretch == self.stretch_no
                    && self.phase == Phase::Listening
                    && !text.is_empty()
                    && text != self.last_partial
                {
                    text.clone_into(&mut self.last_partial);
                    steps.push(Step::Emit(Event::Partial {
                        text: text.to_owned(),
                    }));
                }
            }
            Err(e) if asked.last => {
                if self.phase == Phase::Listening {
                    steps.push(Step::CloseSource);
                }
                self.phase = Phase::Finishing;
                self.pending.clear();
                self.closing = Some(e);
            }
            Err(_) => {}
        }
        self.end_if_done(&mut steps);
        steps
    }

    fn take_frame(&mut self, steps: &mut Vec<Step>) {
        let level = rms(&self.frame);
        if let Some((since, peak)) = self.meter.as_mut() {
            *since += FRAME;
            *peak = peak.max(level);
            if *since >= LEVEL_EVERY {
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                let level = (peak.clamp(0.0, 1.0) * 1000.0).round() as u16;
                steps.push(Step::Emit(Event::Level { level }));
                *since = 0;
                *peak = 0.0;
            }
        }
        self.noise = if level < self.noise {
            level
        } else {
            (self.noise * 1.003).min(NOISE_CEILING)
        };
        let loud = level
            > self
                .tuning
                .speech_floor
                .max(self.noise * self.tuning.speech_ratio);
        if loud && self.speech == 0 {
            let drop = self.stretch.len().saturating_sub(LEAD_IN);
            self.stretch.drain(..drop);
        }
        self.stretch.append(&mut self.frame);
        self.since_partial += FRAME;
        if loud {
            self.speech += FRAME;
            self.quiet = 0;
        } else {
            self.quiet += FRAME;
        }
        let spoken = self.speech >= samples(self.tuning.min_speech);
        if !spoken {
            self.since_partial = 0;
            if self.quiet >= LEAD_IN * 2 {
                let drop = self.stretch.len().saturating_sub(LEAD_IN);
                self.stretch.drain(..drop);
                self.speech = 0;
            }
            return;
        }
        if self.quiet >= samples(self.tuning.pause)
            || self.stretch.len() >= samples(self.tuning.max_stretch)
        {
            self.cut(steps);
        } else if self.pending.is_empty()
            && self.quiet < TAIL
            && self.since_partial >= samples(self.tuning.partial_every)
        {
            self.since_partial = 0;
            self.ask(false, self.stretch.clone(), steps);
        }
    }

    fn cut(&mut self, steps: &mut Vec<Step>) {
        let keep = self
            .stretch
            .len()
            .saturating_sub(self.quiet.saturating_sub(TAIL));
        let mut audio = std::mem::take(&mut self.stretch);
        audio.truncate(keep);
        self.ask(true, audio, steps);
        self.stretch_no += 1;
        self.speech = 0;
        self.quiet = 0;
        self.since_partial = 0;
    }

    fn ask(&mut self, last: bool, audio: Vec<f32>, steps: &mut Vec<Step>) {
        let id = self.next_id;
        self.next_id += 1;
        self.pending.push_back(Pending {
            id,
            last,
            stretch: self.stretch_no,
        });
        steps.push(Step::Transcribe(Job {
            id,
            audio,
            prompt: self.context.clone(),
            last,
            stretch: self.stretch_no,
        }));
    }

    fn finish(&mut self, closing: Option<Error>, steps: &mut Vec<Step>) {
        if self.phase != Phase::Listening {
            return;
        }
        self.phase = Phase::Finishing;
        self.closing = closing;
        steps.push(Step::CloseSource);
        self.stretch.append(&mut self.frame);
        if self.speech >= samples(self.tuning.min_speech) {
            self.cut(steps);
        } else {
            self.stretch.clear();
        }
        self.end_if_done(steps);
    }

    fn end_if_done(&mut self, steps: &mut Vec<Step>) {
        if self.phase != Phase::Finishing || self.pending.iter().any(|p| p.last) {
            return;
        }
        self.phase = Phase::Over;
        self.pending.clear();
        if let Some(e) = self.closing.take() {
            steps.push(Step::Emit(e.event()));
        }
        steps.push(Step::Emit(Event::Ended));
        steps.push(Step::Done);
    }

    fn remember(&mut self, text: &str) {
        if !self.context.is_empty() {
            self.context.push(' ');
        }
        self.context.push_str(text);
        let chars = self.context.chars().count();
        if chars > CONTEXT_CHARS {
            self.context = self.context.chars().skip(chars - CONTEXT_CHARS).collect();
        }
    }
}

#[cfg(test)]
#[allow(
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss
)]
mod tests {
    use std::time::Duration;

    use super::*;
    use crate::Reason;

    const RATE: usize = MODEL_RATE as usize;

    fn tuning() -> Tuning {
        Tuning {
            cap: Duration::from_mins(5),
            pause: Duration::from_millis(700),
            partial_every: Duration::from_millis(1500),
            max_stretch: Duration::from_secs(24),
            min_speech: Duration::from_millis(160),
            silence_probe: Duration::from_secs(3),
            speech_floor: 0.003,
            speech_ratio: 3.0,
            ..Tuning::default()
        }
    }

    fn speech(seconds: f64) -> Vec<f32> {
        (0..(seconds * RATE as f64) as usize)
            .map(|i| {
                (0.2 * (2.0 * std::f64::consts::PI * 200.0 * i as f64 / RATE as f64).sin()) as f32
            })
            .collect()
    }

    fn room(seconds: f64) -> Vec<f32> {
        (0..(seconds * RATE as f64) as usize)
            .map(|i| if i % 2 == 0 { 0.0004 } else { -0.0004 })
            .collect()
    }

    fn jobs(steps: &[Step]) -> Vec<&Job> {
        steps
            .iter()
            .filter_map(|s| match s {
                Step::Transcribe(j) => Some(j),
                _ => None,
            })
            .collect()
    }

    fn events(steps: &[Step]) -> Vec<Event> {
        steps
            .iter()
            .filter_map(|s| match s {
                Step::Emit(e) => Some(e.clone()),
                _ => None,
            })
            .collect()
    }

    fn seconds(job: &Job) -> f64 {
        job.audio.len() as f64 / RATE as f64
    }

    #[test]
    fn a_pause_ends_a_stretch_and_its_words_are_final() {
        let mut s = Segmenter::new(tuning());
        assert!(s.feed(&room(0.5)).is_empty());
        assert!(s.feed(&speech(1.0)).is_empty());
        let steps = s.feed(&room(1.0));
        let asked = jobs(&steps);
        assert_eq!(asked.len(), 1, "{steps:?}");
        assert!(asked[0].last);
        assert!(
            (1.2..1.7).contains(&seconds(asked[0])),
            "{}",
            seconds(asked[0])
        );
        assert_eq!(
            events(&s.transcribed(asked[0].id, Ok("  hello there ".into()))),
            vec![Event::Final {
                text: "hello there".into()
            }]
        );
        assert!(s.listening(), "a pause does not end the dictation");

        let _ = s.feed(&speech(1.0));
        let steps = s.feed(&room(1.0));
        assert_eq!(jobs(&steps)[0].prompt, "hello there");
    }

    #[test]
    fn partials_come_while_speaking_and_never_queue_up() {
        let mut s = Segmenter::new(tuning());
        let steps = s.feed(&speech(1.8));
        let first = jobs(&steps);
        assert_eq!(first.len(), 1);
        assert!(!first[0].last);
        let first_id = first[0].id;

        assert!(jobs(&s.feed(&speech(6.0))).is_empty(), "partials queued");
        assert_eq!(
            events(&s.transcribed(first_id, Ok("and so".into()))),
            vec![Event::Partial {
                text: "and so".into()
            }]
        );
        let steps = s.feed(&speech(0.1));
        let second = jobs(&steps);
        assert_eq!(second.len(), 1);
        assert!(
            (7.8..7.95).contains(&seconds(second[0])),
            "{}",
            seconds(second[0])
        );
        let second_id = second[0].id;
        let _ = s.transcribed(second_id, Ok("and so".into()));
        let steps = s.feed(&speech(1.6));
        let third = jobs(&steps)[0].id;
        assert!(events(&s.transcribed(third, Ok("and so".into()))).is_empty());
    }

    #[test]
    fn a_partial_of_a_stretch_that_has_ended_is_dropped() {
        let mut s = Segmenter::new(tuning());
        let steps = s.feed(&speech(1.8));
        let partial = jobs(&steps)[0].id;
        let steps = s.feed(&room(1.0));
        let last = jobs(&steps)[0].id;
        assert!(jobs(&steps)[0].last);
        assert!(events(&s.transcribed(partial, Ok("and".into()))).is_empty());
        assert_eq!(
            events(&s.transcribed(last, Ok("and so my fellow Americans".into()))),
            vec![Event::Final {
                text: "and so my fellow Americans".into()
            }]
        );
        assert!(s.transcribed(last, Ok("again".into())).is_empty());
        assert!(s.transcribed(999, Ok("never asked".into())).is_empty());
    }

    #[test]
    fn stop_writes_down_what_is_left_and_then_ends() {
        let mut s = Segmenter::new(tuning());
        let _ = s.feed(&speech(1.0));
        let steps = s.stop();
        assert_eq!(steps[0], Step::CloseSource);
        let asked = jobs(&steps);
        assert_eq!(asked.len(), 1);
        assert!(asked[0].last);
        assert!(!s.over() && !s.listening());
        assert!(s.feed(&speech(1.0)).is_empty());
        assert!(s.stop().is_empty(), "a second stop is nothing");
        let steps = s.transcribed(asked[0].id, Ok("ask not".into()));
        assert_eq!(
            steps,
            vec![
                Step::Emit(Event::Final {
                    text: "ask not".into()
                }),
                Step::Emit(Event::Ended),
                Step::Done
            ]
        );
        assert!(s.over());
    }

    #[test]
    fn stop_does_not_wait_for_a_partial_and_ends_at_once_when_nothing_was_said() {
        let mut s = Segmenter::new(tuning());
        let _ = s.feed(&room(2.0));
        assert_eq!(
            s.stop(),
            vec![Step::CloseSource, Step::Emit(Event::Ended), Step::Done],
            "quiet is never sent to the model"
        );

        let mut s = Segmenter::new(tuning());
        let steps = s.feed(&speech(1.8));
        let partial = jobs(&steps)[0].id;
        let steps = s.stop();
        let last = jobs(&steps)[0].id;
        assert!(
            s.transcribed(partial, Err(Error::Failed("given up".into())))
                .is_empty()
        );
        assert!(!s.over());
        let steps = s.transcribed(last, Ok("the words".into()));
        assert_eq!(steps.last(), Some(&Step::Done));
    }

    #[test]
    fn a_noise_and_silence_ask_for_nothing() {
        let mut s = Segmenter::new(tuning());
        let mut all = Vec::new();
        all.extend(s.feed(&room(1.0)));
        all.extend(s.feed(&speech(0.06)));
        all.extend(s.feed(&room(3.0)));
        assert!(jobs(&all).is_empty(), "{all:?}");
        assert!(
            s.stretch.len() <= LEAD_IN * 2 + FRAME,
            "{}",
            s.stretch.len()
        );
    }

    #[test]
    fn a_long_stretch_without_a_pause_is_cut() {
        let tuning = Tuning {
            max_stretch: Duration::from_secs(5),
            ..tuning()
        };
        let mut s = Segmenter::new(tuning);
        let mut finals = Vec::new();
        for _ in 0..120 {
            for step in s.feed(&speech(0.1)) {
                if let Step::Transcribe(j) = step {
                    if j.last {
                        finals.push(seconds(&j));
                    }
                    let _ = s.transcribed(j.id, Ok("words".into()));
                }
            }
        }
        assert_eq!(finals.len(), 2, "{finals:?}");
        assert!(finals.iter().all(|f| (4.9..5.1).contains(f)), "{finals:?}");
    }

    #[test]
    fn the_cap_stops_it_with_the_words_first_and_the_reason_after() {
        let tuning = Tuning {
            cap: Duration::from_secs(3),
            ..tuning()
        };
        let mut s = Segmenter::new(tuning);
        let mut steps = Vec::new();
        for _ in 0..40 {
            steps.extend(s.feed(&speech(0.1)));
        }
        assert!(steps.contains(&Step::CloseSource));
        assert!(
            (s.heard().as_secs_f64() - 3.0).abs() < 0.001,
            "nothing past the cap is heard"
        );
        let last: Vec<&Job> = jobs(&steps).into_iter().filter(|j| j.last).collect();
        assert_eq!(last.len(), 1);
        let mut said = Vec::new();
        for j in jobs(&steps) {
            said.extend(events(&s.transcribed(j.id, Ok("three seconds".into()))));
        }
        assert_eq!(said.len(), 3, "{said:?}");
        assert_eq!(
            said[0],
            Event::Final {
                text: "three seconds".into()
            }
        );
        assert!(
            matches!(&said[1], Event::Error { reason: Reason::TooLong, message, retry: true } if message == "Dictation stops after 3 seconds. Press the mic to go on."),
            "{:?}",
            said[1]
        );
        assert_eq!(said[2], Event::Ended);
    }

    #[test]
    fn a_microphone_that_gives_only_zeros_is_reported() {
        let mut s = Segmenter::new(tuning());
        assert!(s.feed(&vec![0.0; RATE * 2]).is_empty());
        let steps = s.feed(&vec![0.0; RATE]);
        assert_eq!(steps[0], Step::CloseSource);
        let said = events(&steps);
        assert!(
            matches!(&said[0], Event::Error { reason, .. } if *reason == Error::Silent.reason())
        );
        assert_eq!(said[1], Event::Ended);

        let mut s = Segmenter::new(tuning());
        assert!(s.feed(&room(4.0)).is_empty());
        assert!(s.listening());
    }

    #[test]
    fn a_source_that_fails_keeps_the_words_and_says_why() {
        let mut s = Segmenter::new(tuning());
        let _ = s.feed(&speech(1.0));
        let steps = s.fail(Error::NoMicrophone("unplugged".into()));
        let last = jobs(&steps)[0].id;
        let said = events(&s.transcribed(last, Ok("before it went".into())));
        assert_eq!(
            said[0],
            Event::Final {
                text: "before it went".into()
            }
        );
        assert!(matches!(
            &said[1],
            Event::Error {
                reason: Reason::NoMicrophone,
                ..
            }
        ));
        assert_eq!(said[2], Event::Ended);
    }

    #[test]
    fn a_final_that_cannot_be_written_down_ends_the_dictation_with_the_reason() {
        let mut s = Segmenter::new(tuning());
        let _ = s.feed(&speech(1.0));
        let steps = s.feed(&room(1.0));
        let last = jobs(&steps)[0].id;
        let steps = s.transcribed(last, Err(Error::ModelMismatch("sha".into())));
        assert_eq!(steps[0], Step::CloseSource);
        let said = events(&steps);
        assert!(matches!(
            &said[0],
            Event::Error {
                reason: Reason::ModelDownloadFailed,
                ..
            }
        ));
        assert_eq!(said.last(), Some(&Event::Ended));
        assert!(s.over());
    }

    #[test]
    fn someone_who_speaks_from_the_first_instant_is_heard() {
        let mut s = Segmenter::new(tuning());
        let _ = s.feed(&speech(0.8));
        let steps = s.stop();
        assert_eq!(jobs(&steps).len(), 1);
    }

    #[test]
    fn a_job_prints_without_the_words_or_the_audio() {
        let job = Job {
            id: 1,
            audio: vec![0.123_456; 3],
            prompt: "said aloud".into(),
            last: true,
            stretch: 0,
        };
        let text = format!("{job:?}");
        assert!(!text.contains("said") && !text.contains("0.123"), "{text}");
    }

    #[test]
    fn the_context_stays_short() {
        let mut s = Segmenter::new(tuning());
        for _ in 0..30 {
            let _ = s.feed(&speech(1.0));
            for step in s.feed(&room(1.0)) {
                if let Step::Transcribe(j) = step {
                    assert!(j.prompt.chars().count() <= CONTEXT_CHARS);
                    let _ = s.transcribed(j.id, Ok("ação e coração, twenty words or so".into()));
                }
            }
        }
        assert_eq!(s.context.chars().count(), CONTEXT_CHARS);
    }

    #[test]
    #[allow(clippy::cast_precision_loss)]
    fn a_metered_dictation_reports_its_level_thirty_times_a_second() {
        let tone: Vec<f32> = (0..MODEL_RATE as usize)
            .map(|i| 0.5 * (i as f32 * 0.05).sin())
            .collect();
        let levels = |s: &mut Segmenter| -> Vec<u16> {
            s.feed(&tone)
                .into_iter()
                .filter_map(|st| match st {
                    Step::Emit(Event::Level { level }) => Some(level),
                    _ => None,
                })
                .collect()
        };
        let mut metered = Segmenter::new(Tuning::default()).metered();
        let got = levels(&mut metered);
        assert!(
            (25..=50).contains(&got.len()),
            "{} levels in a second",
            got.len()
        );
        assert!(got.iter().all(|l| (300..=400).contains(l)), "{got:?}");
        assert!(levels(&mut Segmenter::new(Tuning::default())).is_empty());
    }
}
