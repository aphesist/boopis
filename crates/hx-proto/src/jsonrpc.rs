use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, codes};

pub const JSONRPC_VERSION: &str = "2.0";

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Id {
    Num(i64),
    Str(String),
}

impl std::fmt::Display for Id {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Id::Num(n) => write!(f, "{n}"),
            Id::Str(s) => f.write_str(s),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Request {
    pub jsonrpc: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<Id>,
    pub method: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
}

impl Request {
    #[must_use]
    pub fn new(id: Id, method: impl Into<String>, params: Option<Value>) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_owned(),
            id: Some(id),
            method: method.into(),
            params,
        }
    }

    #[must_use]
    pub fn is_notification(&self) -> bool {
        self.id.is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Notification {
    pub jsonrpc: String,
    pub method: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
}

impl Notification {
    #[must_use]
    pub fn new(method: impl Into<String>, params: Option<Value>) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_owned(),
            method: method.into(),
            params,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RpcError {
    pub code: i64,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

impl RpcError {
    #[must_use]
    pub fn string_code(&self) -> Option<&str> {
        self.data.as_ref()?.get("code")?.as_str()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Response {
    pub jsonrpc: String,
    pub id: Option<Id>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<RpcError>,
}

impl Response {
    #[must_use]
    pub fn ok(id: Option<Id>, result: Value) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_owned(),
            id,
            result: Some(result),
            error: None,
        }
    }

    #[must_use]
    pub fn err(id: Option<Id>, error: &AppError) -> Self {
        Self {
            jsonrpc: JSONRPC_VERSION.to_owned(),
            id,
            result: None,
            error: Some(error.to_rpc_error()),
        }
    }

    pub fn to_frame(&self) -> Result<String, serde_json::Error> {
        serde_json::to_string(self)
    }
}

pub fn parse_request(frame: &str) -> Result<Request, (Option<Id>, AppError)> {
    let value: Value = serde_json::from_str(frame)
        .map_err(|e| (None, AppError::new(codes::HX_PARSE_ERROR, e.to_string())))?;
    let invalid = |id: Option<Id>, why: &str| (id, AppError::new(codes::HX_INVALID_REQUEST, why));
    let Value::Object(map) = &value else {
        let why = if value.is_array() {
            "batch requests are not supported"
        } else {
            "a request must be a JSON object"
        };
        return Err(invalid(None, why));
    };
    let id = map
        .get("id")
        .and_then(|v| serde_json::from_value::<Id>(v.clone()).ok());
    if map.get("jsonrpc").and_then(Value::as_str) != Some(JSONRPC_VERSION) {
        return Err(invalid(id, "jsonrpc must be \"2.0\""));
    }
    if map.get("id").is_some_and(|v| !v.is_null()) && id.is_none() {
        return Err(invalid(None, "id must be a number or a string"));
    }
    if !map.get("method").is_some_and(Value::is_string) {
        return Err(invalid(id, "method must be a string"));
    }
    serde_json::from_value::<Request>(value).map_err(|e| invalid(id, &e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn request_round_trips() {
        let req = Request::new(Id::Num(7), "txn.apply", Some(json!({"a": 1})));
        let frame = serde_json::to_string(&req).unwrap();
        assert!(!frame.contains('\n'));
        assert_eq!(parse_request(&frame).unwrap(), req);
    }

    #[test]
    fn notification_has_no_id() {
        let req =
            parse_request(r#"{"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":1}}"#)
                .unwrap();
        assert!(req.is_notification());
    }

    #[test]
    fn string_ids_are_kept() {
        let req = parse_request(r#"{"jsonrpc":"2.0","id":"abc","method":"x.y"}"#).unwrap();
        assert_eq!(req.id, Some(Id::Str("abc".into())));
    }

    #[test]
    fn bad_json_is_a_parse_error() {
        let (id, err) = parse_request("{not json").unwrap_err();
        assert_eq!(id, None);
        assert_eq!(err.code, codes::HX_PARSE_ERROR);
    }

    #[test]
    fn batches_and_scalars_are_invalid_requests() {
        for frame in ["[]", "[{}]", "42", "\"x\"", "null"] {
            let (_, err) = parse_request(frame).unwrap_err();
            assert_eq!(err.code, codes::HX_INVALID_REQUEST, "{frame}");
        }
    }

    #[test]
    fn wrong_version_keeps_the_id() {
        let (id, err) = parse_request(r#"{"jsonrpc":"1.0","id":3,"method":"a.b"}"#).unwrap_err();
        assert_eq!(id, Some(Id::Num(3)));
        assert_eq!(err.code, codes::HX_INVALID_REQUEST);
    }

    #[test]
    fn missing_method_is_invalid() {
        let (_, err) = parse_request(r#"{"jsonrpc":"2.0","id":3}"#).unwrap_err();
        assert_eq!(err.code, codes::HX_INVALID_REQUEST);
    }

    #[test]
    fn error_response_carries_the_string_code() {
        let resp = Response::err(
            Some(Id::Num(1)),
            &AppError::new(codes::HX_CANCELLED, "stop"),
        );
        let rpc = resp.error.unwrap();
        assert_eq!(rpc.code, -32000);
        assert_eq!(rpc.string_code(), Some("hx.cancelled"));
        assert!(resp.result.is_none());
    }
}
