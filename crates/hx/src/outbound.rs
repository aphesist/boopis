use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde::Deserialize;
use serde::de::IgnoredAny;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PeerError {
    pub code: String,
    pub message: String,
}

type Waiting = oneshot::Sender<Result<Value, PeerError>>;

#[derive(Default)]
pub struct Link {
    tx: Mutex<Option<mpsc::Sender<String>>>,
    waiting: Mutex<HashMap<String, Waiting>>,
    next: AtomicU64,
}

impl std::fmt::Debug for Link {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Link").finish_non_exhaustive()
    }
}

fn present<'de, D: serde::Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    IgnoredAny::deserialize(d).map(|_| true)
}

#[derive(Deserialize)]
struct Probe {
    #[serde(default, deserialize_with = "present")]
    method: bool,
    #[serde(default, deserialize_with = "present")]
    result: bool,
    #[serde(default, deserialize_with = "present")]
    error: bool,
}

impl Link {
    #[must_use]
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub fn bind(&self, tx: mpsc::Sender<String>) {
        *self.tx.lock().unwrap_or_else(PoisonError::into_inner) = Some(tx);
    }

    pub fn unbind(&self) {
        *self.tx.lock().unwrap_or_else(PoisonError::into_inner) = None;
        let doomed: Vec<_> = self
            .waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .drain()
            .collect();
        for (_, w) in doomed {
            let _ = w.send(Err(PeerError {
                code: "hx.mods.host_failed".to_owned(),
                message: "the connection to the plugin closed".to_owned(),
            }));
        }
    }

    fn sender(&self) -> Option<mpsc::Sender<String>> {
        self.tx
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    #[must_use]
    pub fn is_bound(&self) -> bool {
        self.sender().is_some()
    }

    pub async fn request(
        self: &Arc<Self>,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value, PeerError> {
        self.begin(method, params).await?.wait(timeout).await
    }

    pub async fn begin(self: &Arc<Self>, method: &str, params: Value) -> Result<Sent, PeerError> {
        let Some(tx) = self.sender() else {
            return Err(PeerError {
                code: "hx.mods.no_host".to_owned(),
                message: "hx is not connected to the plugin".to_owned(),
            });
        };
        let id = format!("hx-{}", self.next.fetch_add(1, Ordering::Relaxed) + 1);
        let (done, answer) = oneshot::channel();
        self.waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(id.clone(), done);
        let frame =
            json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }).to_string();
        if tx.send(frame).await.is_err() {
            self.forget(&id);
            return Err(PeerError {
                code: "hx.mods.host_failed".to_owned(),
                message: "the connection to the plugin closed".to_owned(),
            });
        }
        Ok(Sent {
            link: Arc::clone(self),
            id,
            method: method.to_owned(),
            answer,
        })
    }

    pub async fn notify(&self, method: &str, params: Value) {
        if let Some(tx) = self.sender() {
            let frame = json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string();
            let _ = tx.send(frame).await;
        }
    }

    fn forget(&self, id: &str) {
        self.waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(id);
    }

    pub fn handle_response(&self, line: &[u8]) -> bool {
        let Ok(probe) = serde_json::from_slice::<Probe>(line) else {
            return false;
        };
        if probe.method || !(probe.result || probe.error) {
            return false;
        }
        let Ok(frame) = serde_json::from_slice::<Value>(line) else {
            return false;
        };
        let Some(id) = frame.get("id").and_then(Value::as_str) else {
            return false;
        };
        let waiter = self
            .waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(id);
        let Some(waiter) = waiter else { return true };
        let outcome = match frame.get("error") {
            Some(e) => Err(PeerError {
                code: e["data"]["code"]
                    .as_str()
                    .map_or_else(|| format!("rpc.{}", e["code"]), str::to_owned),
                message: e["message"].as_str().unwrap_or_default().to_owned(),
            }),
            None => Ok(frame.get("result").cloned().unwrap_or(Value::Null)),
        };
        let _ = waiter.send(outcome);
        true
    }
}

pub struct Sent {
    link: Arc<Link>,
    id: String,
    method: String,
    answer: oneshot::Receiver<Result<Value, PeerError>>,
}

impl Sent {
    pub async fn wait(self, timeout: Duration) -> Result<Value, PeerError> {
        match tokio::time::timeout(timeout, self.answer).await {
            Ok(Ok(outcome)) => outcome,
            Ok(Err(_)) => Err(PeerError {
                code: "hx.mods.host_failed".to_owned(),
                message: "the connection to the plugin closed".to_owned(),
            }),
            Err(_) => {
                self.link.forget(&self.id);
                Err(PeerError {
                    code: "hx.mods.host_timeout".to_owned(),
                    message: format!("the plugin did not answer `{}` in time", self.method),
                })
            }
        }
    }
}
