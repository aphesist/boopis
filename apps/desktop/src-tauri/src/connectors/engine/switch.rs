use super::Engine;
use crate::connectors::ops::{Installed, McpOps, TestReport};
use crate::connectors::{programs, validate};
use crate::error::{Error, Result};

pub(super) async fn off_if_failed(
    ops: &dyn McpOps,
    name: &str,
    signin_owed: bool,
    mut t: TestReport,
) -> TestReport {
    if t.ok || t.signin_needed || signin_owed {
        return t;
    }
    match ops.set_enabled(name, false).await {
        Ok(()) => t.switched_off = true,
        Err(e) => {
            tracing::warn!(error = %e, connector = name, "could not switch off a connector that failed its test");
        }
    }
    t
}

#[allow(missing_docs)]
impl Engine {
    pub async fn test(&self, name: &str) -> Result<TestReport> {
        let found = self.find(name).await?;
        let t = self.probe(&found).await?;
        if found.enabled && found.plugin.is_none() {
            return Ok(off_if_failed(self.ops.as_ref(), name, false, t).await);
        }
        Ok(t)
    }

    async fn probe(&self, found: &Installed) -> Result<TestReport> {
        if let (Some(command), None) = (&found.command, &found.plugin) {
            let own = programs::written(command);
            if own != *command {
                self.ops
                    .config_set(&format!("mcp_servers.{}.command", found.name), &own)
                    .await?;
            }
        }
        self.ops.test(&found.name).await
    }

    pub async fn set_enabled(&self, name: &str, enabled: bool) -> Result<Option<TestReport>> {
        validate::existing_name(name, true)?;
        let found = self.find(name).await?;
        if let Some(p) = &found.plugin {
            return Err(Error::Connector(
                "hx.connectors.plugin_owned",
                format!("{name} comes from the plugin {p}; switch the plugin instead"),
            ));
        }
        if !enabled {
            self.ops.set_enabled(name, false).await?;
            return Ok(None);
        }
        let t = self.probe(&found).await?;
        if t.ok || t.signin_needed {
            self.ops.set_enabled(name, true).await?;
            return Ok(Some(t));
        }
        Ok(Some(off_if_failed(self.ops.as_ref(), name, false, t).await))
    }
}
