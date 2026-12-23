//! Hermes: where it is, whether it is new enough, and how to reach its gateway.

pub mod attach;
pub mod children;
pub mod cli;
pub mod config_file;
pub mod control;
pub mod discover;
pub mod idle;
pub mod install;
pub mod lifecycle;
pub mod progress;
mod settings;
mod yaml_words;

pub use attach::{Dial, EndpointInfo};
pub use discover::Environment;
pub use lifecycle::{GatewayOwner, GatewayState, HermesStatus, Supervisor};
pub(crate) use settings::{Setting, typed};
