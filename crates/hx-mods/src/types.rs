use std::time::Duration;

use serde_json::Value as Json;

use crate::tree::{TreeLimits, TreeStats};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Tier {
    Prepend,
    #[default]
    User,
    Append,
}

impl Tier {
    #[must_use]
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "prepend" => Some(Self::Prepend),
            "user" => Some(Self::User),
            "append" => Some(Self::Append),
            _ => None,
        }
    }

    #[must_use]
    pub const fn name(self) -> &'static str {
        match self {
            Self::Prepend => "prepend",
            Self::User => "user",
            Self::Append => "append",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Budgets {
    pub event: Duration,
    pub prompt_edit: Duration,
    pub catch: Duration,
}

impl Default for Budgets {
    fn default() -> Self {
        Self {
            event: Duration::from_secs(10),
            prompt_edit: Duration::from_millis(50),
            catch: Duration::from_secs(1),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RuntimeConfig {
    pub budgets: Budgets,
    pub memory_limit: usize,
    pub stack_limit: usize,
    pub tree: TreeLimits,
    pub host_timeout: Duration,
    pub min_timer: Duration,
    pub frame_limit: Duration,
}

impl Default for RuntimeConfig {
    fn default() -> Self {
        Self {
            budgets: Budgets::default(),
            memory_limit: 64 * 1024 * 1024,
            stack_limit: 512 * 1024,
            tree: TreeLimits::default(),
            host_timeout: Duration::from_mins(10),
            min_timer: Duration::from_millis(50),
            frame_limit: Duration::from_mins(30),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub level: String,
    pub plugin: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoadedPlugin {
    pub name: String,
    pub tier: Tier,
    pub modules: Vec<String>,
    pub hooks: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Answer {
    pub answered: bool,
    pub value: Json,
    pub answered_by: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Render {
    Tree { tree: Json, stats: TreeStats },
    Default { props: Option<Json> },
    Skipped { reason: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Memory {
    pub used: i64,
    pub allocated: i64,
}

#[must_use]
pub fn millis(d: Duration) -> f64 {
    d.as_secs_f64() * 1000.0
}
