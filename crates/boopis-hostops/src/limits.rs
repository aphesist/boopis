use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::protocol::Class;

fn shape(class: Class) -> (f64, Duration) {
    match class {
        Class::Read => (20.0, Duration::from_millis(50)),
        Class::Change => (2.0, Duration::from_millis(500)),
        Class::Plan => (1.0, Duration::from_secs(5)),
    }
}

#[derive(Debug, Default)]
pub struct Limits {
    buckets: Mutex<HashMap<Class, (f64, Instant)>>,
}

impl Limits {
    pub fn take(&self, class: Class, now: Instant) -> bool {
        let (size, every) = shape(class);
        let mut b = self
            .buckets
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let (tokens, at) = b.entry(class).or_insert((size, now));
        let back = now.saturating_duration_since(*at).as_secs_f64() / every.as_secs_f64();
        *tokens = (*tokens + back).min(size);
        *at = now;
        if *tokens >= 1.0 {
            *tokens -= 1.0;
            true
        } else {
            false
        }
    }
}
