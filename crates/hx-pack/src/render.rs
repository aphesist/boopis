use crate::types::{ITEM_OVERHEAD, clip_line};

pub(crate) const SEP_MATCH: char = ':';
pub(crate) const SEP_CONTEXT: char = '-';
pub(crate) const SEP_SOURCE: char = '|';

pub(crate) fn digits(n: usize) -> usize {
    n.checked_ilog10().map_or(1, |d| d as usize + 1)
}

pub(crate) fn line_cost(n: usize, text_len: usize) -> usize {
    digits(n) + 1 + text_len + 1
}

pub(crate) fn block_overhead(path: &str) -> usize {
    ITEM_OVERHEAD + path.len()
}

pub(crate) fn push_line(out: &mut String, n: usize, sep: char, text: &str) {
    out.push_str(&n.to_string());
    out.push(sep);
    out.push_str(text);
    out.push('\n');
}

#[derive(Debug, Clone)]
pub(crate) struct Line {
    pub n: usize,
    pub text: String,
    pub is_match: bool,
}

impl Line {
    pub(crate) fn new(n: usize, raw: &str, max: usize, is_match: bool) -> (Self, bool) {
        let (text, clipped) = clip_line(raw, max);
        (Self { n, text, is_match }, clipped)
    }

    pub(crate) fn cost(&self) -> usize {
        line_cost(self.n, self.text.len())
    }
}
