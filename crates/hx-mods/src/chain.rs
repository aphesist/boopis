use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError, Weak};
use std::time::Duration;

use serde_json::{Value as Json, json};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::Instant;

use crate::error::Result;
use crate::host::{HostError, HostRequest};
use crate::tree::validate;
use crate::types::{Answer, Budgets, Diagnostic, Render, RuntimeConfig, Tier, millis};

pub type BoxFut<T> = Pin<Box<dyn Future<Output = T> + Send + 'static>>;

pub const MAX_WORKER_FRAME: usize = 16 * 1024 * 1024;

pub trait HostSink: Send + Sync + 'static {
    fn begin(&self, request: HostRequest) -> BoxFut<BoxFut<std::result::Result<Json, HostError>>>;
    fn diagnostic(&self, diagnostic: Diagnostic);
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkerError {
    pub code: String,
    pub message: String,
    pub detail: Json,
}

impl std::fmt::Display for WorkerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for WorkerError {}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hook {
    pub id: String,
    pub event: String,
    pub has_catch: bool,
}

#[derive(Debug)]
enum FrameMsg {
    Next {
        call: String,
        e: String,
        tier: Option<String>,
    },
    Settled {
        status: String,
        value: Option<String>,
        tok: Option<String>,
        error: String,
    },
}

type Waiting = oneshot::Sender<std::result::Result<Json, WorkerError>>;

pub struct ModWorker {
    pub name: String,
    pub idx: usize,
    pub generation: u32,
    tx: mpsc::UnboundedSender<String>,
    alive: AtomicBool,
    next_id: AtomicU64,
    waiting: Mutex<HashMap<u64, Waiting>>,
    frames: Mutex<HashMap<String, mpsc::UnboundedSender<FrameMsg>>>,
    hooks: Mutex<Vec<Hook>>,
    sink: Arc<dyn HostSink>,
    kill: Box<dyn Fn() + Send + Sync>,
}

impl std::fmt::Debug for ModWorker {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ModWorker")
            .field("name", &self.name)
            .field("idx", &self.idx)
            .field("generation", &self.generation)
            .field("alive", &self.alive.load(Ordering::SeqCst))
            .finish_non_exhaustive()
    }
}

async fn read_line<R: AsyncRead + Unpin>(reader: &mut BufReader<R>, max: usize) -> Option<String> {
    let mut buf = Vec::new();
    let n = AsyncReadExt::take(&mut *reader, max as u64 + 1)
        .read_until(b'\n', &mut buf)
        .await
        .ok()?;
    if n == 0 || buf.len() > max {
        return None;
    }
    String::from_utf8(buf).ok()
}

type OnTick = Box<dyn Fn(String) + Send + Sync>;

impl ModWorker {
    pub fn attach<R, W>(
        reader: R,
        writer: W,
        info: (&str, usize, u32),
        sink: Arc<dyn HostSink>,
        kill: Box<dyn Fn() + Send + Sync>,
        on_tick: OnTick,
    ) -> Arc<Self>
    where
        R: AsyncRead + Send + Unpin + 'static,
        W: AsyncWrite + Send + Unpin + 'static,
    {
        let (tx, mut out_rx) = mpsc::unbounded_channel::<String>();
        let worker = Arc::new(Self {
            name: info.0.to_owned(),
            idx: info.1,
            generation: info.2,
            tx,
            alive: AtomicBool::new(true),
            next_id: AtomicU64::new(0),
            waiting: Mutex::default(),
            frames: Mutex::default(),
            hooks: Mutex::default(),
            sink,
            kill,
        });
        let w = worker.clone();
        tokio::spawn(async move {
            let mut writer = writer;
            while let Some(line) = out_rx.recv().await {
                if writer.write_all(line.as_bytes()).await.is_err() || writer.flush().await.is_err()
                {
                    break;
                }
            }
            w.closed();
        });
        let w = worker.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(reader);
            while let Some(line) = read_line(&mut reader, MAX_WORKER_FRAME).await {
                if let Ok(frame) = serde_json::from_str::<Json>(line.trim_end()) {
                    w.on_frame(&frame, &on_tick).await;
                }
            }
            w.closed();
        });
        worker
    }

    #[must_use]
    pub fn alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    #[must_use]
    pub fn hooks(&self) -> Vec<Hook> {
        lock(&self.hooks).clone()
    }

    pub fn kill(&self) {
        (self.kill)();
    }

    fn closed(&self) {
        self.alive.store(false, Ordering::SeqCst);
        lock(&self.frames).clear();
        let doomed: Vec<_> = lock(&self.waiting).drain().collect();
        for (_, w) in doomed {
            let _ = w.send(Err(WorkerError {
                code: "hx.mods.worker_failed".into(),
                message: "the worker stopped".into(),
                detail: Json::Null,
            }));
        }
    }

    fn write(&self, frame: &Json) -> bool {
        let mut line = frame.to_string();
        line.push('\n');
        self.tx.send(line).is_ok()
    }

    async fn on_frame(self: &Arc<Self>, frame: &Json, on_tick: &OnTick) {
        if let Some(id) = frame.get("re").and_then(Json::as_u64) {
            let waiter = lock(&self.waiting).remove(&id);
            if let Some(w) = waiter {
                let _ = w.send(match frame.get("err") {
                    Some(e) => Err(WorkerError {
                        code: e["code"].as_str().unwrap_or("hx.internal_error").to_owned(),
                        message: e["message"].as_str().unwrap_or_default().to_owned(),
                        detail: e.get("error").cloned().unwrap_or(Json::Null),
                    }),
                    None => Ok(frame.get("ok").cloned().unwrap_or(Json::Null)),
                });
            }
        } else if let Some(cid) = frame.get("call").and_then(Json::as_u64) {
            let request = HostRequest {
                plugin: self.name.clone(),
                call: frame["name"].as_str().unwrap_or_default().to_owned(),
                args: frame.get("args").cloned().unwrap_or(Json::Null),
            };
            let answer = self.sink.begin(request).await;
            let w = self.clone();
            tokio::spawn(async move {
                let reply = match answer.await {
                    Ok(v) => json!({ "ret": cid, "ok": v }),
                    Err(e) => {
                        json!({ "ret": cid, "err": { "code": e.code, "message": e.message } })
                    }
                };
                w.write(&reply);
            });
        } else if let Some(d) = frame.get("diag") {
            self.sink.diagnostic(Diagnostic {
                level: d["level"].as_str().unwrap_or("warn").to_owned(),
                plugin: self.name.clone(),
                message: d["message"].as_str().unwrap_or_default().to_owned(),
            });
        } else if let Some(ev) = frame.get("ev").and_then(Json::as_str) {
            self.on_event(ev, frame, on_tick);
        }
    }

    fn on_event(&self, ev: &str, frame: &Json, on_tick: &OnTick) {
        match ev {
            "reg" => lock(&self.hooks).push(Hook {
                id: frame["hook"].as_str().unwrap_or_default().to_owned(),
                event: frame["event"].as_str().unwrap_or_default().to_owned(),
                has_catch: false,
            }),
            "catch" => {
                let id = frame["hook"].as_str().unwrap_or_default();
                if let Some(h) = lock(&self.hooks).iter_mut().find(|h| h.id == id) {
                    h.has_catch = true;
                }
            }
            "tick" => on_tick(frame["id"].as_str().unwrap_or_default().to_owned()),
            "settled" | "next" => {
                let fid = frame["frame"].as_str().unwrap_or_default();
                let text = |k: &str| frame[k].as_str().map(str::to_owned);
                let msg = if ev == "next" {
                    FrameMsg::Next {
                        call: text("call").unwrap_or_default(),
                        e: text("e").unwrap_or_default(),
                        tier: text("tier"),
                    }
                } else {
                    FrameMsg::Settled {
                        status: text("status").unwrap_or_default(),
                        value: text("value"),
                        tok: text("tok"),
                        error: text("error").unwrap_or_default(),
                    }
                };
                let settled = matches!(msg, FrameMsg::Settled { .. });
                let mut frames = lock(&self.frames);
                if let Some(tx) = frames.get(fid) {
                    let _ = tx.send(msg);
                }
                if settled {
                    frames.remove(fid);
                }
            }
            _ => {}
        }
    }

    pub async fn request(
        &self,
        mut frame: Json,
        timeout: Duration,
    ) -> std::result::Result<Json, WorkerError> {
        let failed = |message: &str| WorkerError {
            code: "hx.mods.worker_failed".into(),
            message: message.into(),
            detail: Json::Null,
        };
        if !self.alive() {
            return Err(failed("the worker is not running"));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        frame["id"] = json!(id);
        let (done, answer) = oneshot::channel();
        lock(&self.waiting).insert(id, done);
        if !self.write(&frame) {
            lock(&self.waiting).remove(&id);
            return Err(failed("the worker's channel is closed"));
        }
        match tokio::time::timeout(timeout, answer).await {
            Ok(Ok(r)) => r,
            Ok(Err(_)) => Err(failed("the worker stopped answering")),
            Err(_) => {
                lock(&self.waiting).remove(&id);
                self.kill();
                Err(failed("the worker did not answer in time and was stopped"))
            }
        }
    }

    fn invoke(&self, frame: &str, m: &Json) -> Option<mpsc::UnboundedReceiver<FrameMsg>> {
        if !self.alive() {
            return None;
        }
        let (tx, rx) = mpsc::unbounded_channel();
        lock(&self.frames).insert(frame.to_owned(), tx);
        if !self.write(&json!({ "op": "invoke", "m": m })) {
            lock(&self.frames).remove(frame);
            return None;
        }
        Some(rx)
    }

    fn release(&self, frame: &str) {
        lock(&self.frames).remove(frame);
    }

    fn next_done(&self, frame: &str, call: &str, value: Option<&str>) {
        self.write(&json!({ "op": "next_done", "frame": frame, "call": call, "value": value }));
    }

    fn commit(&self, site: &str, ok: bool, tokens: &[String]) {
        self.write(&json!({ "op": "commit", "site": site, "ok": ok, "tokens": tokens }));
    }
}

#[derive(Debug, Clone)]
pub struct Slot {
    pub idx: usize,
    pub name: String,
    pub tier: Tier,
    pub budgets: Budgets,
    pub worker: Option<Arc<ModWorker>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RenderOutcome {
    pub render: Render,
    pub plugin: Option<String>,
}

#[derive(Clone)]
struct Entry {
    idx: usize,
    name: String,
    worker: Arc<ModWorker>,
    hook: String,
    has_catch: bool,
    tier: Tier,
    budgets: Budgets,
    kind: &'static str,
}

enum Bottom {
    Nothing,
    Render,
    Callback { handler: String, value: bool },
}

struct Run {
    id: u64,
    name: String,
    entries: Vec<Entry>,
    bottom: Bottom,
    site: Option<String>,
    tokens: Mutex<Vec<(usize, String)>>,
    answered_by: Mutex<Option<usize>>,
}

type LastDown = watch::Receiver<Option<Option<String>>>;

struct HookFrame {
    run: Arc<Run>,
    i: usize,
    e: String,
    next_called: bool,
    last_down: Option<LastDown>,
}

struct CatchCtx {
    kind: &'static str,
    message: String,
    called: bool,
    last_down: Option<LastDown>,
}

enum Outcome {
    Settled(Option<String>),
    NoMatch,
    Failed { timeout: bool, error: String },
}

struct RunResult {
    value: Option<String>,
    site: Option<String>,
    tokens: Vec<(usize, String)>,
    answered_by: Option<usize>,
}

fn tier_rank(t: Tier) -> u8 {
    match t {
        Tier::Prepend => 0,
        Tier::User => 1,
        Tier::Append => 2,
    }
}

async fn last_down_value(mut rx: LastDown) -> Option<String> {
    match rx.wait_for(Option::is_some).await {
        Ok(v) => v.clone().flatten(),
        Err(_) => None,
    }
}

pub struct Chain {
    slots: Mutex<Vec<Slot>>,
    sink: Arc<dyn HostSink>,
    config: RuntimeConfig,
    next_run: AtomicU64,
    next_frame: AtomicU64,
    me: Weak<Chain>,
}

impl Chain {
    #[must_use]
    pub fn new(sink: Arc<dyn HostSink>, config: RuntimeConfig) -> Arc<Self> {
        Arc::new_cyclic(|me| Self {
            slots: Mutex::default(),
            sink,
            config,
            next_run: AtomicU64::new(0),
            next_frame: AtomicU64::new(0),
            me: me.clone(),
        })
    }

    #[must_use]
    pub fn config(&self) -> &RuntimeConfig {
        &self.config
    }

    pub fn add_slot(&self, name: &str, tier: Tier, budgets: Budgets) -> usize {
        let mut slots = lock(&self.slots);
        let idx = slots.len();
        slots.push(Slot {
            idx,
            name: name.to_owned(),
            tier,
            budgets,
            worker: None,
        });
        idx
    }

    pub fn set_worker(&self, idx: usize, worker: Option<Arc<ModWorker>>) {
        if let Some(s) = lock(&self.slots).get_mut(idx) {
            s.worker = worker;
        }
    }

    pub fn retire(&self, idx: usize) {
        if let Some(s) = lock(&self.slots).get_mut(idx) {
            s.worker = None;
            s.name.clear();
        }
    }

    #[must_use]
    pub fn slots(&self) -> Vec<Slot> {
        lock(&self.slots).clone()
    }

    #[must_use]
    pub fn slot_named(&self, name: &str) -> Option<Slot> {
        lock(&self.slots).iter().find(|s| s.name == name).cloned()
    }

    #[must_use]
    pub fn tick_handler(&self) -> OnTick {
        let me = self.me.clone();
        Box::new(move |id: String| {
            if let Some(chain) = me.upgrade() {
                tokio::spawn(async move {
                    chain.tick(&id).await;
                });
            }
        })
    }

    fn diag(&self, plugin: &str, message: String) {
        self.sink.diagnostic(Diagnostic {
            level: "warn".into(),
            plugin: plugin.to_owned(),
            message,
        });
    }

    fn entries(&self, event: &str, only: Option<&str>) -> Vec<Entry> {
        let slots = lock(&self.slots);
        let mut out: Vec<(u8, usize, usize, Entry)> = Vec::new();
        for s in slots.iter() {
            let Some(w) = s.worker.as_ref().filter(|w| w.alive()) else {
                continue;
            };
            if only.is_some_and(|o| o != s.name) {
                continue;
            }
            for (n, h) in w.hooks().into_iter().enumerate() {
                if h.event == event {
                    out.push((
                        tier_rank(s.tier),
                        s.idx,
                        n,
                        Entry {
                            idx: s.idx,
                            name: s.name.clone(),
                            worker: w.clone(),
                            hook: h.id,
                            has_catch: h.has_catch,
                            tier: s.tier,
                            budgets: s.budgets,
                            kind: "hook",
                        },
                    ));
                }
            }
        }
        out.sort_by_key(|(rank, idx, n, _)| (*rank, *idx, *n));
        out.into_iter().map(|(_, _, _, e)| e).collect()
    }

    fn budget_for(event: &str, budgets: &Budgets) -> Duration {
        if event == "prompt.edit" {
            budgets.prompt_edit
        } else {
            budgets.event
        }
    }

    async fn run_event(
        self: &Arc<Self>,
        name: &str,
        payload: Option<&Json>,
        only: Option<&str>,
    ) -> RunResult {
        let site = (name == "ui.render").then(|| {
            let p = payload.cloned().unwrap_or(Json::Null);
            format!(
                "{}:{}",
                p["component"].as_str().unwrap_or_default(),
                p["id"].as_str().unwrap_or_default()
            )
        });
        let bottom = match name {
            "ui.render" => Bottom::Render,
            "ui.press" => Bottom::Callback {
                handler: payload.map_or_else(String::new, |p| {
                    p["handler"].as_str().unwrap_or_default().to_owned()
                }),
                value: true,
            },
            "ui.input" | "ui.select" => Bottom::Callback {
                handler: payload.map_or_else(String::new, |p| {
                    p["handler"].as_str().unwrap_or_default().to_owned()
                }),
                value: true,
            },
            "clock.tick" => Bottom::Callback {
                handler: payload.map_or_else(String::new, |p| {
                    p["id"].as_str().unwrap_or_default().to_owned()
                }),
                value: false,
            },
            _ => Bottom::Nothing,
        };
        let run = Arc::new(Run {
            id: self.next_run.fetch_add(1, Ordering::Relaxed) + 1,
            name: name.to_owned(),
            entries: self.entries(name, only),
            bottom,
            site: site.clone(),
            tokens: Mutex::default(),
            answered_by: Mutex::default(),
        });
        let e = payload.map_or_else(|| "null".to_owned(), Json::to_string);
        let value = self.dispatch_from(&run, 0, e).await;
        let tokens = lock(&run.tokens).clone();
        let answered_by = *lock(&run.answered_by);
        RunResult {
            value,
            site,
            tokens,
            answered_by,
        }
    }

    fn dispatch_from(
        self: &Arc<Self>,
        run: &Arc<Run>,
        i: usize,
        e: String,
    ) -> BoxFut<Option<String>> {
        let (this, run) = (self.clone(), run.clone());
        Box::pin(async move {
            if i >= run.entries.len() {
                return this.bottom(&run, &e).await;
            }
            this.run_hook(&run, i, e).await
        })
    }

    async fn bottom(self: &Arc<Self>, run: &Arc<Run>, e: &str) -> Option<String> {
        match &run.bottom {
            Bottom::Nothing => None,
            Bottom::Render => {
                let event: Json = serde_json::from_str(e).unwrap_or(Json::Null);
                Some(json!({ "$default": true, "event": event }).to_string())
            }
            Bottom::Callback { handler, value } => {
                let owner = handler
                    .split('.')
                    .next()
                    .and_then(|n| n.parse::<usize>().ok())
                    .and_then(|n| lock(&self.slots).get(n).cloned());
                let Some(slot) = owner.filter(|s| s.worker.as_ref().is_some_and(|w| w.alive()))
                else {
                    self.diag("", format!("handler {handler} is gone"));
                    return None;
                };
                let worker = slot.worker.clone()?;
                let arg = if *value {
                    serde_json::from_str::<Json>(e)
                        .ok()
                        .and_then(|v| v.get("value").cloned())
                } else {
                    None
                };
                let mut body = json!({ "handler": handler });
                if let Some(v) = arg {
                    body["value"] = v;
                }
                let entry = Entry {
                    idx: slot.idx,
                    name: slot.name.clone(),
                    worker,
                    hook: handler.clone(),
                    has_catch: false,
                    tier: slot.tier,
                    budgets: slot.budgets,
                    kind: "callback",
                };
                let mini = Arc::new(Run {
                    id: self.next_run.fetch_add(1, Ordering::Relaxed) + 1,
                    name: "callback".into(),
                    entries: vec![entry],
                    bottom: Bottom::Nothing,
                    site: None,
                    tokens: Mutex::default(),
                    answered_by: Mutex::default(),
                });
                self.dispatch_from(&mini, 0, body.to_string()).await
            }
        }
    }

    async fn run_hook(self: &Arc<Self>, run: &Arc<Run>, i: usize, e: String) -> Option<String> {
        let mut hf = HookFrame {
            run: run.clone(),
            i,
            e: e.clone(),
            next_called: false,
            last_down: None,
        };
        let entry = run.entries[i].clone();
        match self.exec(&mut hf, None).await {
            Outcome::Settled(v) => v,
            Outcome::NoMatch => self.dispatch_from(run, i + 1, e).await,
            Outcome::Failed { timeout, error } => {
                let what = if timeout { "timed out" } else { "threw" };
                self.diag(&entry.name, format!("{}: hook {what}: {error}", run.name));
                if entry.has_catch {
                    let ctx = CatchCtx {
                        kind: if timeout { "timeout" } else { "throw" },
                        message: error,
                        called: hf.next_called,
                        last_down: hf.last_down.clone(),
                    };
                    match self.exec(&mut hf, Some(ctx)).await {
                        Outcome::Settled(v) => return v,
                        Outcome::NoMatch => {}
                        Outcome::Failed { timeout, error } => {
                            let what = if timeout { "timed out" } else { "threw" };
                            self.diag(
                                &entry.name,
                                format!("{}: .catch handler {what}: {error}", run.name),
                            );
                        }
                    }
                }
                self.skip(&hf).await
            }
        }
    }

    async fn skip(self: &Arc<Self>, hf: &HookFrame) -> Option<String> {
        if hf.next_called {
            return match hf.last_down.clone() {
                Some(rx) => last_down_value(rx).await,
                None => None,
            };
        }
        self.dispatch_from(&hf.run, hf.i + 1, hf.e.clone()).await
    }

    async fn exec(self: &Arc<Self>, hf: &mut HookFrame, catch: Option<CatchCtx>) -> Outcome {
        let run = hf.run.clone();
        let entry = run.entries[hf.i].clone();
        let fid = format!("f{}", self.next_frame.fetch_add(1, Ordering::Relaxed) + 1);
        let budget = if catch.is_some() {
            entry.budgets.catch
        } else {
            Self::budget_for(&run.name, &entry.budgets)
        };
        let kind = if catch.is_some() { "catch" } else { entry.kind };
        let mut m = json!({
            "k": "invoke", "frame": fid, "hook": entry.hook, "kind": kind, "e": hf.e,
            "budget": millis(budget), "event": run.name, "tier": entry.tier.name(),
            "site": run.site, "run": run.id,
        });
        if let Some(c) = &catch {
            m["failure"] = json!({ "kind": c.kind, "message": c.message, "called": c.called });
        }
        let Some(mut rx) = entry.worker.invoke(&fid, &m) else {
            return Outcome::Failed {
                timeout: false,
                error: "the mod's worker is not running".into(),
            };
        };
        let limit = Instant::now() + self.config.frame_limit;
        loop {
            let Ok(msg) = tokio::time::timeout_at(limit, rx.recv()).await else {
                entry.worker.release(&fid);
                entry.worker.kill();
                return Outcome::Failed {
                    timeout: true,
                    error: "the hook did not finish in time and its worker was stopped".into(),
                };
            };
            match msg {
                None => {
                    return Outcome::Failed {
                        timeout: false,
                        error: "the mod's worker stopped".into(),
                    };
                }
                Some(FrameMsg::Next { call, e, tier }) => {
                    self.on_next(hf, &entry, catch.as_ref(), &fid, call, e, tier.as_deref());
                }
                Some(FrameMsg::Settled {
                    status,
                    value,
                    tok,
                    error,
                }) => {
                    entry.worker.release(&fid);
                    return match status.as_str() {
                        "nomatch" => Outcome::NoMatch,
                        "threw" => Outcome::Failed {
                            timeout: false,
                            error,
                        },
                        "timeout" => Outcome::Failed {
                            timeout: true,
                            error,
                        },
                        _ => {
                            if let Some(t) = tok {
                                lock(&run.tokens).push((entry.idx, t));
                            }
                            if value.is_some() {
                                lock(&run.answered_by).get_or_insert(entry.idx);
                            }
                            Outcome::Settled(value)
                        }
                    };
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn on_next(
        self: &Arc<Self>,
        hf: &mut HookFrame,
        entry: &Entry,
        catch: Option<&CatchCtx>,
        fid: &str,
        call: String,
        e: String,
        tier: Option<&str>,
    ) {
        let worker = entry.worker.clone();
        let fid = fid.to_owned();
        if let Some(c) = catch
            && c.called
        {
            let last = c.last_down.clone();
            tokio::spawn(async move {
                let v = match last {
                    Some(rx) => last_down_value(rx).await,
                    None => None,
                };
                worker.next_done(&fid, &call, v.as_deref());
            });
            return;
        }
        let mut from = hf.i + 1;
        if let Some(t) = tier.and_then(Tier::parse) {
            while from < hf.run.entries.len() && tier_rank(hf.run.entries[from].tier) < tier_rank(t)
            {
                from += 1;
            }
        }
        hf.next_called = true;
        let (tx, rx) = watch::channel(None);
        hf.last_down = Some(rx);
        let (this, run) = (self.clone(), hf.run.clone());
        tokio::spawn(async move {
            let v = this.dispatch_from(&run, from, e).await;
            let _ = tx.send(Some(v.clone()));
            worker.next_done(&fid, &call, v.as_deref());
        });
    }

    pub async fn dispatch(
        self: &Arc<Self>,
        event: &str,
        payload: &Json,
        only: Option<&str>,
    ) -> Result<Answer> {
        let r = self.run_event(event, Some(payload), only).await;
        let value = match r.value.as_deref() {
            Some(text) => serde_json::from_str(text)?,
            None => Json::Null,
        };
        Ok(Answer {
            answered: r.value.is_some(),
            value,
            answered_by: self.name_of(r.answered_by),
        })
    }

    fn name_of(&self, idx: Option<usize>) -> Option<String> {
        idx.and_then(|i| lock(&self.slots).get(i).map(|s| s.name.clone()))
            .filter(|n| !n.is_empty())
    }

    pub async fn render(
        self: &Arc<Self>,
        component: &str,
        id: Option<&str>,
        props: &Json,
    ) -> Result<RenderOutcome> {
        let mut payload = json!({ "component": component, "props": props, "surface": "desktop" });
        if let Some(id) = id {
            payload["id"] = json!(id);
        }
        let r = self.run_event("ui.render", Some(&payload), None).await;
        let site = r.site.clone().unwrap_or_default();
        let drawer = self.name_of(r.answered_by);
        let value: Json = match r.value.as_deref() {
            Some(text) => serde_json::from_str(text)?,
            None => Json::Null,
        };
        let outcome = |render: Render, plugin: Option<String>| RenderOutcome { render, plugin };
        if value.is_null() {
            return Ok(outcome(Render::Default { props: None }, None));
        }
        if value["$default"] == Json::Bool(true) {
            return Ok(outcome(
                Render::Default {
                    props: value["event"]
                        .get("props")
                        .filter(|p| !p.is_null())
                        .cloned(),
                },
                None,
            ));
        }
        if let Some(reason) = value.get("$invalid").and_then(Json::as_str) {
            self.commit(&site, &r.tokens, false);
            return Ok(outcome(
                self.skipped(component, id, reason.to_owned()),
                drawer,
            ));
        }
        let Some(tree) = value.get("$el") else {
            self.commit(&site, &r.tokens, false);
            return Ok(outcome(
                self.skipped(
                    component,
                    id,
                    "a ui.render hook must return an element tree or call next".to_owned(),
                ),
                drawer,
            ));
        };
        match validate(tree, &self.config.tree) {
            Ok(stats) => {
                self.commit(&site, &r.tokens, true);
                Ok(outcome(
                    Render::Tree {
                        tree: tree.clone(),
                        stats,
                    },
                    drawer,
                ))
            }
            Err(e) => {
                self.commit(&site, &r.tokens, false);
                Ok(outcome(self.skipped(component, id, e.to_string()), drawer))
            }
        }
    }

    fn skipped(&self, component: &str, id: Option<&str>, reason: String) -> Render {
        let site = id.map_or_else(|| component.to_owned(), |i| format!("{component} {i}"));
        self.diag("", format!("ui.render {site}: tree skipped: {reason}"));
        Render::Skipped { reason }
    }

    fn commit(&self, site: &str, tokens: &[(usize, String)], ok: bool) {
        let workers: Vec<(usize, Arc<ModWorker>)> = lock(&self.slots)
            .iter()
            .filter_map(|s| {
                s.worker
                    .as_ref()
                    .filter(|w| w.alive())
                    .map(|w| (s.idx, w.clone()))
            })
            .collect();
        for (idx, w) in workers {
            let mine: Vec<String> = tokens
                .iter()
                .filter(|(i, _)| *i == idx)
                .map(|(_, t)| t.clone())
                .collect();
            w.commit(site, ok, &mine);
        }
    }

    pub async fn callback(
        self: &Arc<Self>,
        event: &str,
        handler: &str,
        value: Option<&str>,
    ) -> Result<bool> {
        let mut payload = json!({ "handler": handler });
        if let Some(v) = value {
            payload["value"] = json!(v);
        }
        Ok(self
            .dispatch(event, &payload, None)
            .await?
            .value
            .get("handled")
            == Some(&Json::Bool(true)))
    }

    pub async fn tick(self: &Arc<Self>, timer: &str) {
        let _ = self
            .dispatch("clock.tick", &json!({ "id": timer }), None)
            .await;
    }

    pub async fn memory(&self) -> crate::types::Memory {
        let workers: Vec<Arc<ModWorker>> = lock(&self.slots)
            .iter()
            .filter_map(|s| s.worker.clone())
            .collect();
        let mut total = crate::types::Memory {
            used: 0,
            allocated: 0,
        };
        for w in workers {
            if let Ok(v) = w
                .request(json!({ "op": "memory" }), Duration::from_secs(30))
                .await
            {
                total.used += v["used"].as_i64().unwrap_or(0);
                total.allocated += v["allocated"].as_i64().unwrap_or(0);
            }
        }
        total
    }
}
