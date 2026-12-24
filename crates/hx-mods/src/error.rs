#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error, serde::Serialize, serde::Deserialize)]
#[non_exhaustive]
pub enum Error {
    #[error("cannot read `{path}`: {message}")]
    Read { path: String, message: String },
    #[error("invalid `{file}`: {message}")]
    Manifest { file: String, message: String },
    #[error("`{0}` is not a mod: hooks/hooks.json has no `modules`")]
    NotAMod(String),
    #[error("`{0}` is already loaded")]
    AlreadyLoaded(String),
    #[error("the dependencies of `{0}` form a cycle")]
    DependencyCycle(String),
    #[error("cannot compile `{path}`: {message}")]
    Compile { path: String, message: String },
    #[error("`{path}` uses a dynamic import(), which mods may not")]
    DynamicImport { path: String },
    #[error("`{from}` cannot import `{specifier}`: {reason}")]
    Import {
        from: String,
        specifier: String,
        reason: String,
    },
    #[error("`{0}` does not export a `register` function")]
    NoRegister(String),
    #[error("`{plugin}` failed to load: {reason}")]
    LoadFailed { plugin: String, reason: String },
    #[error("script error: {0}")]
    Script(String),
    #[error("the isolate is unusable: {0}")]
    Crashed(String),
    #[error("json: {0}")]
    Json(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Self::Json(e.to_string())
    }
}
