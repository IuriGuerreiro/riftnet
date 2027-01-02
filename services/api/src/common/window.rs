use std::borrow::Borrow;
use std::collections::HashMap;
use std::hash::Hash;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub struct Windows<K>(Mutex<HashMap<K, (Instant, u32)>>);

impl<K> Default for Windows<K> {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

impl<K: Eq + Hash> Windows<K> {
    pub fn hit(&self, key: K, now: Instant, window: Duration) -> u32 {
        let mut windows = self.0.lock().expect("window mutex poisoned");
        if windows.len() > 10_000 {
            windows.retain(|_, (start, _)| now.saturating_duration_since(*start) < window);
        }
        let entry = windows.entry(key).or_insert((now, 0));
        if now.saturating_duration_since(entry.0) >= window {
            *entry = (now, 0);
        }
        entry.1 += 1;
        entry.1
    }

    pub fn count<Q>(&self, key: &Q, now: Instant, window: Duration) -> u32
    where
        K: Borrow<Q>,
        Q: Eq + Hash + ?Sized,
    {
        match self.0.lock().expect("window mutex poisoned").get(key) {
            Some((start, count)) if now.saturating_duration_since(*start) < window => *count,
            _ => 0,
        }
    }
}
