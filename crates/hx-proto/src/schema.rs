use schemars::JsonSchema;
use schemars::generate::{SchemaGenerator, SchemaSettings};
use serde_json::{Map, Value, json};

use crate::describe::{DescribeResult, PROTOCOL};
use crate::error::codes;
use crate::method;
use crate::txn::{
    AbortedBeforeWriteData, ApplyFailedData, ApplyParams, ApplyResult, DiscardResult, JournalData,
    JournalRef, PathsData, RecoverParams, RecoverResult, RestoreResult, ValidateParams,
    ValidateResult,
};

pub struct SchemaBuilder {
    generator: SchemaGenerator,
    methods: Map<String, Value>,
    peer_methods: Map<String, Value>,
    errors: Map<String, Value>,
}

impl Default for SchemaBuilder {
    fn default() -> Self {
        Self::new()
    }
}

impl std::fmt::Debug for SchemaBuilder {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("SchemaBuilder")
            .field("methods", &self.methods.keys().collect::<Vec<_>>())
            .finish_non_exhaustive()
    }
}

impl SchemaBuilder {
    #[must_use]
    pub fn new() -> Self {
        Self {
            generator: SchemaSettings::draft2020_12().into_generator(),
            methods: Map::new(),
            peer_methods: Map::new(),
            errors: Map::new(),
        }
    }

    pub fn method<P: JsonSchema, R: JsonSchema>(&mut self, name: &str) -> &mut Self {
        let params = self.generator.subschema_for::<P>().to_value();
        let result = self.generator.subschema_for::<R>().to_value();
        self.methods.insert(
            name.to_owned(),
            json!({ "params": params, "result": result }),
        );
        self
    }

    pub fn peer_method<P: JsonSchema, R: JsonSchema>(&mut self, name: &str) -> &mut Self {
        let params = self.generator.subschema_for::<P>().to_value();
        let result = self.generator.subschema_for::<R>().to_value();
        self.peer_methods.insert(
            name.to_owned(),
            json!({ "params": params, "result": result }),
        );
        self
    }

    pub fn method_without_params<R: JsonSchema>(&mut self, name: &str) -> &mut Self {
        let result = self.generator.subschema_for::<R>().to_value();
        self.methods
            .insert(name.to_owned(), json!({ "params": null, "result": result }));
        self
    }

    pub fn error_data<D: JsonSchema>(&mut self, code: &str) -> &mut Self {
        let data = self.generator.subschema_for::<D>().to_value();
        self.errors.insert(code.to_owned(), json!({ "data": data }));
        self
    }

    #[must_use]
    pub fn finish(mut self) -> Value {
        let defs = self.generator.take_definitions(true);
        json!({
            "$schema": "https://json-schema.org/draft/2020-12/schema",
            "title": "hx-v1",
            "protocol": PROTOCOL,
            "methods": self.methods,
            "peer_methods": self.peer_methods,
            "errors": self.errors,
            "$defs": defs,
        })
    }
}

pub fn add_core(b: &mut SchemaBuilder) {
    b.method_without_params::<DescribeResult>(method::DESCRIBE);
    b.method::<ValidateParams, ValidateResult>(method::TXN_VALIDATE);
    b.method::<ApplyParams, ApplyResult>(method::TXN_APPLY);
    b.method::<JournalRef, RestoreResult>(method::TXN_RESTORE);
    b.method::<JournalRef, DiscardResult>(method::TXN_DISCARD);
    b.method::<RecoverParams, RecoverResult>(method::TXN_RECOVER);
    b.error_data::<AbortedBeforeWriteData>(codes::HX_TXN_ABORTED_BEFORE_WRITE);
    b.error_data::<PathsData>(codes::HX_TXN_SCOPE_VIOLATION);
    b.error_data::<PathsData>(codes::HX_TXN_PROTECTED_PATH);
    b.error_data::<PathsData>(codes::HX_TXN_CHANGED_SINCE);
    b.error_data::<ApplyFailedData>(codes::HX_TXN_APPLY_FAILED);
    for code in [
        codes::HX_TXN_JOURNAL_NOT_FOUND,
        codes::HX_TXN_JOURNAL_CORRUPT,
        codes::HX_TXN_JOURNAL_BUSY,
        codes::HX_TXN_INVALID_STATE,
        codes::HX_TXN_RESTORE_FAILED,
    ] {
        b.error_data::<JournalData>(code);
    }
}

#[must_use]
pub fn core_document() -> Value {
    let mut b = SchemaBuilder::new();
    add_core(&mut b);
    b.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_method_has_params_and_result() {
        let doc = core_document();
        let methods = doc["methods"].as_object().unwrap();
        for name in [
            "hx.describe",
            "txn.validate",
            "txn.apply",
            "txn.restore",
            "txn.discard",
            "txn.recover",
        ] {
            assert!(methods[name].get("result").is_some(), "{name}");
        }
        assert!(doc["$defs"].get("Edit").is_some());
        for def in ["EditFailure", "FailureKind", "ClosestMatch"] {
            assert!(doc["$defs"].get(def).is_some(), "{def}");
        }
        assert!(doc["errors"]["hx.txn.aborted_before_write"]["data"].is_object());
        for code in doc["errors"].as_object().unwrap().keys() {
            assert!(codes::ALL.contains(&code.as_str()), "{code}");
        }
    }
}
