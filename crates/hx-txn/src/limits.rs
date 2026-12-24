#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    pub max_edits: usize,
    pub max_file_bytes: u64,
    pub max_total_bytes: u64,
    pub snippet_lines: usize,
    pub snippet_bytes: usize,
    pub max_candidates: usize,
    pub lock_timeout: std::time::Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_edits: 1_000,
            max_file_bytes: 32 * 1024 * 1024,
            max_total_bytes: 256 * 1024 * 1024,
            snippet_lines: 40,
            snippet_bytes: 4_000,
            max_candidates: 20,
            lock_timeout: std::time::Duration::from_secs(30),
        }
    }
}
