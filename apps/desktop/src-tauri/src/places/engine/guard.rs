//! H7 on every connect: a server's `approvals.mode` is checked before each link to it, the first and every redial, whatever key
//! the link was asked for (`server-x` or `server-x/bot`).

use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;

use crate::endpoint::{Endpoint, EndpointKind};
use crate::error::Result;
use crate::gateway::link::GatewayConn;
use crate::places::Places;

/// An endpoint that asks the server's H7 check first.
pub struct Guarded {
    places: Arc<Places>,
    root: PathBuf,
    id: String,
    inner: Arc<dyn Endpoint>,
}

impl Guarded {
    /// `inner`, for the server `id` of the record under `root`.
    #[must_use]
    pub fn wrap(
        places: Arc<Places>,
        root: PathBuf,
        id: &str,
        inner: Arc<dyn Endpoint>,
    ) -> Arc<dyn Endpoint> {
        Arc::new(Self {
            places,
            root,
            id: id.to_owned(),
            inner,
        })
    }
}

#[async_trait]
impl Endpoint for Guarded {
    fn kind(&self) -> EndpointKind {
        self.inner.kind()
    }

    async fn connect(&self) -> Result<GatewayConn> {
        self.places.engine_guard(&self.root, &self.id).await?;
        self.inner.connect().await
    }
}
