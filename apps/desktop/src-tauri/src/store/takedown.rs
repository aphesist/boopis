use super::Store;
use super::types::{Removed, StoreItem};
use crate::error::Result;

impl Store {
    pub(super) fn removed_since(&self, reviewed: &StoreItem) -> Result<Option<Removed>> {
        let listed = self
            .kill_list()
            .into_iter()
            .find(|(id, _)| *id == reviewed.id);
        if let Some((_, r)) = listed {
            return Ok(Some(r));
        }
        self.mem.whole(&reviewed.source)?;
        let item = match self.find(&reviewed.id) {
            Ok(e) => e.item,
            Err(e) if e.code() == "hx.store.not_found" => reviewed.clone(),
            Err(e) => return Err(e),
        };
        Ok(self.with_kill_list(item).removed)
    }
}
