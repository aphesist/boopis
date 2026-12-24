use std::sync::OnceLock;

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::jsonrpc::RpcError;

pub mod codes {
    include!(concat!(env!("OUT_DIR"), "/codes.rs"));
}

pub const APPLICATION_ERROR: i64 = -32000;

pub const CATALOG_JSON: &str = include_str!("../errors.json");

#[derive(Debug, Clone, Deserialize)]
pub struct CatalogEntry {
    pub code: String,
    pub rpc_code: i64,
    pub description: String,
}

#[derive(Debug, Deserialize)]
struct Catalog {
    errors: Vec<CatalogEntry>,
}

fn catalog() -> &'static [CatalogEntry] {
    static CATALOG: OnceLock<Vec<CatalogEntry>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        serde_json::from_str::<Catalog>(CATALOG_JSON)
            .map(|c| c.errors)
            .unwrap_or_default()
    })
}

#[must_use]
pub fn entries() -> &'static [CatalogEntry] {
    catalog()
}

#[must_use]
pub fn rpc_code_for(code: &str) -> i64 {
    catalog()
        .iter()
        .find(|e| e.code == code)
        .map_or(-32603, |e| e.rpc_code)
}

#[derive(Debug, Clone, PartialEq)]
pub struct AppError {
    pub code: &'static str,
    pub message: String,
    pub details: Map<String, Value>,
}

impl AppError {
    #[must_use]
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: Map::new(),
        }
    }

    #[must_use]
    pub fn with(mut self, key: &str, value: impl Into<Value>) -> Self {
        self.details.insert(key.to_owned(), value.into());
        self
    }

    #[must_use]
    pub fn invalid_params(message: impl Into<String>) -> Self {
        Self::new(codes::HX_INVALID_PARAMS, message)
    }

    #[must_use]
    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(codes::HX_INTERNAL_ERROR, message)
    }

    #[must_use]
    pub fn cancelled() -> Self {
        Self::new(codes::HX_CANCELLED, "request cancelled")
    }

    #[must_use]
    pub fn to_rpc_error(&self) -> RpcError {
        let mut data = Map::new();
        data.insert("code".to_owned(), Value::from(self.code));
        for (k, v) in &self.details {
            if k != "code" {
                data.insert(k.clone(), v.clone());
            }
        }
        RpcError {
            code: rpc_code_for(self.code),
            message: self.message.clone(),
            data: Some(Value::Object(data)),
        }
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_parses() {
        assert!(!entries().is_empty());
    }

    #[test]
    fn generated_constants_match_the_catalog() {
        let from_file: Vec<&str> = entries().iter().map(|e| e.code.as_str()).collect();
        assert_eq!(codes::ALL, from_file.as_slice());
    }

    #[test]
    fn codes_are_unique_namespaced_and_documented() {
        let mut seen = std::collections::HashSet::new();
        for e in entries() {
            assert!(seen.insert(&e.code), "duplicate {}", e.code);
            assert!(e.code.starts_with("hx."), "{}", e.code);
            assert!(!e.description.is_empty(), "{}", e.code);
            assert!(
                e.rpc_code == APPLICATION_ERROR || (-32700..=-32600).contains(&e.rpc_code),
                "{}",
                e.code
            );
        }
    }

    #[test]
    fn application_errors_use_32000_with_data_code() {
        let rpc = AppError::new(codes::HX_TXN_SCOPE_VIOLATION, "no")
            .with("paths", vec!["a"])
            .to_rpc_error();
        assert_eq!(rpc.code, -32000);
        assert_eq!(rpc.string_code(), Some("hx.txn.scope_violation"));
        assert_eq!(rpc.data.unwrap()["paths"][0], "a");
    }

    #[test]
    fn protocol_errors_keep_the_spec_codes() {
        assert_eq!(rpc_code_for(codes::HX_METHOD_NOT_FOUND), -32601);
        assert_eq!(rpc_code_for(codes::HX_INVALID_PARAMS), -32602);
        assert_eq!(rpc_code_for("hx.unknown"), -32603);
    }

    #[test]
    fn details_cannot_override_the_code() {
        let rpc = AppError::new(codes::HX_CANCELLED, "x")
            .with("code", "evil")
            .to_rpc_error();
        assert_eq!(rpc.string_code(), Some("hx.cancelled"));
    }
}
