use serde_json::{Value, json};

use super::catalog;
use super::plan::{Fields, SourceKind, invalid};
use crate::error::Result;
use crate::setup::Form;

const NAME_PATTERN: &str = "^[a-z0-9][a-z0-9_-]{0,47}$";
const NAME_ERROR: &str =
    "Use lowercase letters, digits, - and _, up to 48, starting with a letter or digit";

fn text_field(title: &str, description: &str) -> Value {
    json!({"type": "string", "title": title, "description": description})
}

pub(crate) fn inputs_form(source: SourceKind, entry: Option<(&str, &str)>) -> Result<Form> {
    let mut props = Fields::default();
    let (id, title, body, required): (String, String, String, Vec<&str>);
    match source {
        SourceKind::Url => {
            props.insert("name".into(), json!({"type": "string", "title": "Name", "description": "How it appears in Connectors and in tool names.", "pattern": NAME_PATTERN, "x-error": NAME_ERROR, "x-mono": true}));
            props.insert("url".into(), json!({"type": "string", "format": "uri", "title": "URL", "description": "The server's MCP address. https only (plain http only for this computer).", "placeholder": "https://mcp.example.com/mcp", "x-mono": true}));
            props.insert("auth".into(), json!({"type": "string", "title": "Sign-in", "enum": ["none", "key", "oauth"], "enumNames": ["None", "An API key or token", "Sign in with OAuth"], "default": "none"}));
            props.insert("key_header".into(), text_field("Header for the key", "Only for an API key. Authorization sends it as a Bearer token. You paste the key on the next step."));
            props.insert("headers".into(), json!({"type": "string", "title": "Other headers", "description": "One per line, as Name: value. Not for keys: a key has its own option, so it goes to your keychain.", "x-multiline": true, "x-mono": true}));
            props.insert(
                "client_id".into(),
                text_field(
                    "OAuth client ID",
                    "Only for OAuth, and only when the server does not register clients by itself.",
                ),
            );
            id = "connector.url".into();
            title = "Add a connector by URL".into();
            body = "A remote MCP server. boopis shows exactly what will be added before it adds anything.".into();
            required = vec!["name", "url"];
        }
        SourceKind::Command => {
            props.insert("name".into(), json!({"type": "string", "title": "Name", "description": "How it appears in Connectors and in tool names.", "pattern": NAME_PATTERN, "x-error": NAME_ERROR, "x-mono": true}));
            props.insert("command".into(), json!({"type": "string", "title": "Command", "description": "One program, such as npx or uvx.", "x-mono": true}));
            props.insert("args".into(), json!({"type": "string", "title": "Arguments", "description": "One per line.", "x-multiline": true, "x-mono": true}));
            props.insert("env".into(), json!({"type": "string", "title": "Environment", "description": "One NAME=value per line, for values that are not keys.", "x-multiline": true, "x-mono": true}));
            props.insert(
                "key_env".into(),
                text_field(
                    "Variable for a key",
                    "Only if the program needs a key, which you paste next.",
                ),
            );
            id = "connector.command".into();
            title = "Add a connector by command".into();
            body = "It runs on this computer as you.".into();
            required = vec!["name", "command"];
        }
        SourceKind::Catalog => {
            let (cid, vid) =
                entry.ok_or_else(|| invalid("pick a connector from the collection"))?;
            let cat = catalog::load()?;
            let conn = cat
                .connectors
                .iter()
                .find(|c| c.id == cid)
                .ok_or_else(|| invalid("that connector is not in the collection"))?;
            let variant = conn
                .variant(vid)
                .ok_or_else(|| invalid("that way of running it is not in the collection"))?;
            props.insert("name".into(), json!({"type": "string", "title": "Name", "description": "How it appears in Connectors and in tool names.", "default": conn.id, "pattern": NAME_PATTERN, "x-error": NAME_ERROR, "x-mono": true}));
            if let Some(auth) = &variant.auth {
                let (mut vals, mut names) = (
                    vec!["oauth"],
                    vec![format!("Sign in with {}", conn.publisher)],
                );
                if auth.alternative.is_some() {
                    vals.push("key");
                    names.push("An API key, or no account".to_owned());
                }
                props.insert("auth".into(), json!({"type": "string", "title": "Sign-in", "enum": vals, "enumNames": names, "default": "oauth"}));
            }
            let mut req = vec!["name"];
            for s in &variant.setup {
                let mut f = json!({"type": "string", "title": s.title, "description": s.description, "x-mono": true});
                if let Some(fmt) = &s.format {
                    f["format"] = json!(fmt);
                }
                props.insert(s.env.clone(), f);
                if s.required {
                    req.push(&s.env);
                }
            }
            id = format!("connector.catalog.{cid}.{vid}");
            title = format!("Add {} ({})", conn.name, variant.label);
            body = variant.summary.clone();
            required = req;
        }
    }
    let schema = json!({"type": "object", "properties": props.0, "required": required});
    let mut f = Form::new(&id, "connector", &title, &body, schema);
    f.submit = crate::commands::Json(json!({"label": "Review", "hold": false}));
    Ok(f)
}
