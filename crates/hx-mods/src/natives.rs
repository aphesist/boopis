use std::cell::{Cell, RefCell};
use std::collections::{HashMap, VecDeque};
use std::rc::Rc;
use std::time::{Duration, Instant};

use rquickjs::function::Opt;
use rquickjs::{Ctx, Function, Object};
use serde_json::{Value, json};
use sha2::{Digest, Sha256, Sha384, Sha512};

use crate::host::{CallId, HostRequest};
use crate::types::Diagnostic;

pub struct Pending {
    pub deadline: Instant,
    pub request: HostRequest,
}

pub struct Timer {
    pub id: String,
    pub every: Duration,
    pub due: Instant,
}

pub type SendCall = Rc<dyn Fn(CallId, &HostRequest) -> bool>;

#[derive(Clone)]
pub struct NativeState {
    pub send_call: SendCall,
    pub deadline: Rc<Cell<Option<Instant>>>,
    pub diagnostics: Rc<RefCell<Vec<Diagnostic>>>,
    pub queue: Rc<RefCell<VecDeque<String>>>,
    pub pending: Rc<RefCell<HashMap<CallId, Pending>>>,
    pub timers: Rc<RefCell<Vec<Timer>>>,
    pub next_call: Rc<Cell<CallId>>,
    pub host_timeout: Duration,
    pub min_timer: Duration,
}

pub fn web_natives<'js>(ctx: &Ctx<'js>) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    o.set(
        "urlParse",
        Function::new(ctx.clone(), |href: String, base: Opt<String>| {
            url_parse(&href, base.0.as_deref().unwrap_or(""))
        })?,
    )?;
    o.set(
        "digest",
        Function::new(ctx.clone(), |alg: String, hex_in: String| {
            digest(&alg, &hex_in)
        })?,
    )?;
    o.set(
        "randomHex",
        Function::new(ctx.clone(), |n: usize| -> rquickjs::Result<String> {
            let mut buf = vec![0u8; n.min(65_536)];
            getrandom::fill(&mut buf).map_err(|_| rquickjs::Error::Unknown)?;
            Ok(hex::encode(buf))
        })?,
    )?;
    Ok(o)
}

pub fn after_reply(state: &NativeState, request: &HostRequest, ok: bool) {
    if !ok {
        return;
    }
    match request.call.as_str() {
        "clock.every" => {
            let (Some(id), Some(ms)) = (
                request.args.get("id").and_then(Value::as_str),
                request.args.get("ms").and_then(Value::as_f64),
            ) else {
                return;
            };
            let every = Duration::from_secs_f64(ms.max(0.0) / 1000.0).max(state.min_timer);
            state.timers.borrow_mut().push(Timer {
                id: id.to_owned(),
                every,
                due: Instant::now() + every,
            });
        }
        "clock.cancel" => {
            if let Some(id) = request.args.get("id").and_then(Value::as_str) {
                state.timers.borrow_mut().retain(|t| t.id != id);
            }
        }
        _ => {}
    }
}

fn host_start(state: &NativeState, request: &HostRequest) -> Value {
    let id = state.next_call.get() + 1;
    state.next_call.set(id);
    if !(state.send_call)(id, request) {
        return json!({ "err": { "code": "hx.mods.host_failed", "message": "the channel to the host is closed" } });
    }
    state.pending.borrow_mut().insert(
        id,
        Pending {
            deadline: Instant::now() + state.host_timeout,
            request: request.clone(),
        },
    );
    json!({ "pending": id })
}

pub fn agent_natives<'js>(
    ctx: &Ctx<'js>,
    state: &NativeState,
    plugin: &str,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let st = state.clone();
    let name = plugin.to_owned();
    o.set(
        "host",
        Function::new(ctx.clone(), move |call: String, args: String| -> String {
            let reply = match serde_json::from_str::<Value>(&args) {
                Ok(args) => host_start(
                    &st,
                    &HostRequest {
                        plugin: name.clone(),
                        call,
                        args,
                    },
                ),
                Err(e) => {
                    json!({ "err": { "code": "hx.invalid_params", "message": e.to_string() } })
                }
            };
            reply.to_string()
        })?,
    )?;
    let queue = state.queue.clone();
    o.set(
        "send",
        Function::new(ctx.clone(), move |json: String| {
            queue.borrow_mut().push_back(json);
        })?,
    )?;
    let sink = state.diagnostics.clone();
    let name = plugin.to_owned();
    o.set(
        "diag",
        Function::new(ctx.clone(), move |level: String, message: String| {
            sink.borrow_mut().push(Diagnostic {
                level,
                plugin: name.clone(),
                message,
            });
        })?,
    )?;
    Ok(o)
}

fn url_parse(href: &str, base: &str) -> String {
    let parsed = if base.is_empty() {
        url::Url::parse(href)
    } else {
        url::Url::parse(base).and_then(|b| b.join(href))
    };
    let Ok(u) = parsed else { return String::new() };
    let port = u.port().map(|p| p.to_string()).unwrap_or_default();
    let hostname = u.host_str().unwrap_or("").to_owned();
    let host = if port.is_empty() {
        hostname.clone()
    } else {
        format!("{hostname}:{port}")
    };
    json!({
        "href": u.as_str(),
        "origin": u.origin().ascii_serialization(),
        "protocol": format!("{}:", u.scheme()),
        "username": u.username(),
        "password": u.password().unwrap_or(""),
        "host": host,
        "hostname": hostname,
        "port": port,
        "pathname": u.path(),
        "search": u.query().filter(|q| !q.is_empty()).map(|q| format!("?{q}")).unwrap_or_default(),
        "hash": u.fragment().filter(|f| !f.is_empty()).map(|f| format!("#{f}")).unwrap_or_default(),
    })
    .to_string()
}

fn digest(algorithm: &str, hex_in: &str) -> String {
    let Ok(bytes) = hex::decode(hex_in) else {
        return String::new();
    };
    match algorithm {
        "SHA-256" => hex::encode(Sha256::digest(&bytes)),
        "SHA-384" => hex::encode(Sha384::digest(&bytes)),
        "SHA-512" => hex::encode(Sha512::digest(&bytes)),
        _ => String::new(),
    }
}
