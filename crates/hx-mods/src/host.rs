use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HostRequest {
    pub plugin: String,
    pub call: String,
    pub args: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostError {
    pub code: String,
    pub message: String,
}

pub type CallId = u64;

#[derive(Debug, Clone, PartialEq)]
pub enum HostReply {
    Ready(Result<Value, HostError>),
    Pending,
}

pub type Completion = (CallId, Result<Value, HostError>);

pub trait HostCalls: Send {
    fn call(&mut self, id: CallId, request: &HostRequest) -> HostReply;

    fn wait(&mut self, timeout: std::time::Duration) -> Option<Completion> {
        let _ = timeout;
        None
    }
}
