#![cfg_attr(
    not(feature = "dev-fixtures"),
    allow(clippy::trivially_copy_pass_by_ref)
)]

pub mod edit;
pub mod engine;
pub mod error;
pub mod faults;
pub mod fsops;
pub mod handler;
pub mod held;
pub mod journal;
pub mod limits;
pub mod mac;
pub mod paths;
pub mod plan;
pub mod restore;
pub mod scope;

pub use engine::Engine;
pub use error::{Error, Result};
pub use faults::Faults;
pub use handler::TxnHandler;
pub use limits::Limits;
