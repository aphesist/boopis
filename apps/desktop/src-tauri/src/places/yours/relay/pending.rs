//! Handshakes in progress, counted per source address: one host that opens connections and says nothing cannot hold every seat.

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, Mutex};

/// The most handshakes one source address may have going at once.
pub const PER_IP: usize = 2;

/// The addresses with a handshake going, and how many each.
#[derive(Debug, Clone, Default)]
pub struct Pending(Arc<Mutex<HashMap<IpAddr, usize>>>);

/// A seat taken by one handshake; it is given back when this is dropped.
#[derive(Debug)]
pub struct Seat {
    all: Pending,
    ip: IpAddr,
}

impl Pending {
    /// A seat for a handshake from `ip`, or `None` when it has [`PER_IP`] going already.
    #[must_use]
    pub fn take(&self, ip: IpAddr) -> Option<Seat> {
        let mut m = self
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let n = m.entry(ip).or_insert(0);
        if *n >= PER_IP {
            return None;
        }
        *n += 1;
        Some(Seat {
            all: self.clone(),
            ip,
        })
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        let mut m = self
            .all
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(n) = m.get_mut(&self.ip) {
            *n -= 1;
            if *n == 0 {
                m.remove(&self.ip);
            }
        }
    }
}
