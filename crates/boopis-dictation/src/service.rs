use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use crate::capture::Microphone;
use crate::fetch::{self, Transport};
use crate::model::ModelSpec;
use crate::session::{self, Warm, Worker};
use crate::transcribe::Recognizer;
use crate::{Error, Event, Result, Sink, Tuning};

pub struct Parts {
    pub spec: &'static ModelSpec,
    pub dir: PathBuf,
    pub tuning: Tuning,
    pub policy: fetch::Policy,
    pub microphone: Arc<dyn Microphone>,
    pub recognizer: Arc<dyn Recognizer>,
    pub transport: Arc<dyn Transport>,
}

#[derive(Clone)]
pub struct Dictation {
    inner: Arc<Inner>,
}

struct Inner {
    parts: Parts,
    active: Mutex<Option<Active>>,
    next_id: AtomicU32,
    warm: Arc<Warm>,
    fetching: Mutex<Option<Arc<Fetching>>>,
}

struct Active {
    id: u32,
    stop: Arc<AtomicBool>,
    over: Arc<AtomicBool>,
}

struct Fetching {
    done: AtomicU64,
    result: Mutex<Option<Result<()>>>,
}

impl Dictation {
    #[must_use]
    pub fn new(parts: Parts) -> Self {
        Self {
            inner: Arc::new(Inner {
                parts,
                active: Mutex::new(None),
                next_id: AtomicU32::new(1),
                warm: Arc::new(Warm::default()),
                fetching: Mutex::new(None),
            }),
        }
    }

    pub fn start(&self, sink: &Sink) -> u32 {
        let id = self.inner.next_id.fetch_add(1, Ordering::Relaxed);
        let refuse = |e: Error| {
            sink(e.event());
            sink(Event::Ended);
            id
        };
        let Ok(mut active) = self.inner.active.lock() else {
            return refuse(Error::Failed("the dictation state is poisoned".to_owned()));
        };
        if active
            .as_ref()
            .is_some_and(|a| !a.over.load(Ordering::Relaxed) && !a.stop.load(Ordering::Relaxed))
        {
            drop(active);
            return refuse(Error::Busy);
        }
        let stop = Arc::new(AtomicBool::new(false));
        let over = Arc::new(AtomicBool::new(false));
        let (ended, to) = (over.clone(), sink.clone());
        let thread_sink: Sink = Arc::new(move |event| {
            if event == Event::Ended {
                ended.store(true, Ordering::Relaxed);
            }
            to(event)
        });
        let (inner, thread_stop, thread_over) = (self.inner.clone(), stop.clone(), over.clone());
        let spawned = std::thread::Builder::new()
            .name("boopis-dictation".into())
            .spawn(move || {
                inner.dictate(&thread_stop, &thread_sink);
                thread_over.store(true, Ordering::Relaxed);
            });
        match spawned {
            Ok(_) => {
                *active = Some(Active { id, stop, over });
                id
            }
            Err(e) => {
                drop(active);
                refuse(Error::Failed(format!("starting the dictation thread: {e}")))
            }
        }
    }

    pub fn stop(&self, id: u32) {
        if let Ok(active) = self.inner.active.lock()
            && let Some(a) = active.as_ref()
            && a.id == id
        {
            a.stop.store(true, Ordering::Relaxed);
        }
    }

    pub fn stop_all(&self) {
        if let Ok(active) = self.inner.active.lock()
            && let Some(a) = active.as_ref()
        {
            a.stop.store(true, Ordering::Relaxed);
        }
    }

    #[must_use]
    pub fn active(&self) -> bool {
        self.inner
            .active
            .lock()
            .is_ok_and(|a| a.as_ref().is_some_and(|a| !a.over.load(Ordering::Relaxed)))
    }

    #[must_use]
    pub fn model_loaded(&self) -> bool {
        self.inner.warm.loaded()
    }

    #[must_use]
    pub fn model(&self) -> ModelInfo {
        let spec = self.inner.parts.spec;
        let running = self
            .inner
            .fetching
            .lock()
            .ok()
            .and_then(|slot| slot.clone());
        let (fetching, failed) = match running {
            Some(f) => match f.result.lock().ok().and_then(|r| r.clone()) {
                None => (Some(f.done.load(Ordering::Relaxed)), None),
                Some(Err(e)) => (None, Some(e.sentence())),
                Some(Ok(())) => (None, None),
            },
            None => (None, None),
        };
        let state = if spec.present(&self.inner.parts.dir) {
            ModelState::Ready
        } else if let Some(done) = fetching {
            ModelState::Fetching { done }
        } else {
            ModelState::Absent
        };
        ModelInfo {
            id: spec.id,
            size: spec.size,
            state,
            failed: if state == ModelState::Absent {
                failed
            } else {
                None
            },
        }
    }

    pub fn fetch_model(&self) -> Result<()> {
        if self.inner.parts.spec.present(&self.inner.parts.dir) {
            return Ok(());
        }
        self.inner.fetching().map(|_| ())
    }

    pub fn delete_model(&self) -> Result<()> {
        if self.active() || matches!(self.model().state, ModelState::Fetching { .. }) {
            return Err(Error::Busy);
        }
        let parts = &self.inner.parts;
        for path in [
            parts.spec.path(&parts.dir),
            parts.spec.part_path(&parts.dir),
        ] {
            match std::fs::remove_file(&path) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(Error::Failed(format!("removing the speech model: {e}"))),
            }
        }
        tracing::info!(model = parts.spec.id, "the speech model was deleted");
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModelState {
    Absent,
    Fetching { done: u64 },
    Ready,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelInfo {
    pub id: &'static str,
    pub size: u64,
    pub state: ModelState,
    pub failed: Option<String>,
}

impl Inner {
    fn dictate(self: &Arc<Self>, stop: &Arc<AtomicBool>, sink: &Sink) {
        let end = |error: Option<Error>| {
            if let Some(e) = error {
                tracing::warn!(error = %e, reason = e.reason().as_str(), "the dictation did not start");
                sink(e.event());
            }
            sink(Event::Ended);
        };
        let parts = &self.parts;
        if !parts.spec.present(&parts.dir)
            && let Err(e) = self.prepare(stop, sink)
        {
            return end(Some(e));
        }
        if stop.load(Ordering::Relaxed) {
            return end(None);
        }
        let source = match parts.microphone.open() {
            Ok(source) => source,
            Err(e) => return end(Some(e)),
        };
        let worker = match Worker::start(
            parts.recognizer.clone(),
            self.warm.clone(),
            parts.tuning.model_idle,
        ) {
            Ok(worker) => worker,
            Err(e) => return end(Some(e)),
        };
        if !sink(Event::Listening) {
            stop.store(true, Ordering::Relaxed);
        }
        session::run(source, &worker, &parts.tuning, stop, sink);
    }

    fn prepare(self: &Arc<Self>, stop: &AtomicBool, sink: &Sink) -> Result<()> {
        let fetching = self.fetching()?;
        let total = self.parts.spec.size;
        let mut told = None;
        loop {
            let done = fetching.done.load(Ordering::Relaxed);
            if told != Some(done) {
                told = Some(done);
                if !sink(Event::Preparing { done, total }) {
                    stop.store(true, Ordering::Relaxed);
                    return Ok(());
                }
            }
            if let Ok(result) = fetching.result.lock()
                && let Some(result) = result.as_ref()
            {
                return result.clone();
            }
            if stop.load(Ordering::Relaxed) {
                return Ok(());
            }
            std::thread::sleep(self.parts.tuning.tick);
        }
    }

    fn fetching(self: &Arc<Self>) -> Result<Arc<Fetching>> {
        let mut slot = self
            .fetching
            .lock()
            .map_err(|_| Error::Failed("the fetch state is poisoned".to_owned()))?;
        if let Some(running) = slot.as_ref()
            && running.result.lock().is_ok_and(|r| r.is_none())
        {
            return Ok(running.clone());
        }
        let fetching = Arc::new(Fetching {
            done: AtomicU64::new(0),
            result: Mutex::new(None),
        });
        let (inner, shared) = (self.clone(), fetching.clone());
        std::thread::Builder::new()
            .name("boopis-speech-fetch".into())
            .spawn(move || {
                let parts = &inner.parts;
                tracing::info!(model = parts.spec.id, bytes = parts.spec.size, "fetching the speech model");
                let result = fetch::fetch(
                    parts.spec,
                    &parts.dir,
                    parts.transport.as_ref(),
                    &parts.policy,
                    &|done, _| shared.done.store(done, Ordering::Relaxed),
                );
                match &result {
                    Ok(()) => tracing::info!(model = parts.spec.id, "the speech model is in place"),
                    Err(e) => tracing::warn!(model = parts.spec.id, error = %e, "the speech model was not fetched"),
                }
                if let Ok(mut slot) = shared.result.lock() {
                    *slot = Some(result);
                }
            })
            .map_err(|e| Error::Failed(format!("starting the fetch thread: {e}")))?;
        *slot = Some(fetching.clone());
        Ok(fetching)
    }
}

#[cfg(test)]
mod tests;
