use std::sync::LazyLock;

use serde::Deserialize;

use super::types::{FindingLevel, ScanFinding};

const PLACES_JSON: &str = include_str!("../../../../shared/data/home-places.json");
const MAX_COMMAND: usize = 1024;
const MAX_WORK: usize = 1000;

pub(super) const DELETES: &str = "has a command that deletes ";

#[derive(Deserialize)]
struct Places {
    programs: Vec<String>,
    generic: Vec<String>,
    whole: Vec<String>,
    keys: Vec<String>,
}

#[allow(clippy::expect_used)]
static PLACES: LazyLock<Places> =
    LazyLock::new(|| serde_json::from_str(PLACES_JSON).expect("home-places.json is valid"));

#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Deletes {
    home: bool,
    unread: bool,
    refused: Vec<String>,
    own: Vec<String>,
}

fn add(to: &mut Vec<String>, from: Vec<String>) {
    for p in from {
        if !to.contains(&p) {
            to.push(p);
        }
    }
}

impl Deletes {
    fn also(&mut self, other: Self) {
        self.home |= other.home;
        self.unread |= other.unread;
        add(&mut self.refused, other.refused);
        add(&mut self.own, other.own);
    }

    fn said(&self) -> Vec<(FindingLevel, String)> {
        let mut out = Vec::new();
        let mut say = |level, what: &str| out.push((level, format!("{DELETES}{what}")));
        if self.home {
            say(FindingLevel::Dangerous, "the home folder");
        }
        for p in &self.refused {
            say(FindingLevel::Dangerous, p);
        }
        if self.unread {
            say(
                FindingLevel::Dangerous,
                "something in the home folder, and boopis cannot tell what",
            );
        }
        for p in &self.own {
            say(FindingLevel::Caution, p);
        }
        out
    }

    pub(super) fn findings(&self, file: &str) -> Vec<ScanFinding> {
        self.said()
            .into_iter()
            .map(|(level, words)| ScanFinding {
                level,
                text: format!("this file {words}"),
                path: Some(file.to_owned()),
            })
            .collect()
    }
}

fn own_name(item: &str) -> Option<String> {
    let name = item.rsplit([':', '/']).next()?.to_ascii_lowercase();
    let mut chars = name.bytes();
    let fits = name.len() >= 4
        && chars.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'));
    (fits && !PLACES.generic.contains(&name)).then_some(name)
}

fn inside(path: &str, dir: &str) -> bool {
    path.strip_prefix(dir)
        .is_some_and(|rest| rest.starts_with('/'))
}

fn own(low: &str, name: &str) -> bool {
    low.rsplit('/').next() == Some(name)
        && PLACES.programs.iter().any(|root| inside(low, root))
        && !PLACES.whole.iter().any(|p| p == low)
        && !PLACES.keys.iter().any(|p| p == low || inside(low, p))
}

#[derive(Default)]
#[allow(clippy::struct_excessive_bools)]
struct Word {
    text: String,
    home: bool,
    unread: bool,
    glob: bool,
    closed: bool,
}

struct Reader<'a> {
    text: &'a [char],
    at: usize,
    end: usize,
}

impl Reader<'_> {
    fn peek(&self) -> Option<char> {
        (self.at < self.end).then(|| self.text[self.at])
    }

    fn starts(&self, s: &str) -> bool {
        s.chars()
            .enumerate()
            .all(|(i, c)| self.at + i < self.end && self.text[self.at + i] == c)
    }

    fn variable(&mut self, w: &mut Word) {
        for name in ["${HOME}", "$HOME"] {
            if self.starts(name) {
                let after = self.text.get(self.at + name.len()).copied();
                if name.ends_with('}')
                    || !after.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
                {
                    self.at += name.len();
                    w.unread |= w.home || !w.text.is_empty();
                    w.home = true;
                    return;
                }
            }
        }
        w.home |= self.starts("${HOME")
            && !self
                .text
                .get(self.at + 6)
                .is_some_and(|c| c.is_ascii_alphanumeric() || *c == '_');
        w.unread = true;
        self.at += 1;
    }

    fn quoted(&mut self, quote: char, w: &mut Word) {
        self.at += 1;
        while let Some(c) = self.peek() {
            match c {
                '\n' => break,
                c if c == quote => {
                    self.at += 1;
                    return;
                }
                '$' if quote == '"' => self.variable(w),
                '`' | '\\' => {
                    w.unread = true;
                    self.at += 1;
                }
                c => {
                    w.unread |= !(plain(c) || c == ' ');
                    w.text.push(c);
                    self.at += 1;
                }
            }
        }
        w.unread = true;
    }

    fn word(&mut self) -> Word {
        let mut w = Word::default();
        let start = self.at;
        while let Some(c) = self.peek() {
            match c {
                ' ' | '\t' | '\r' | '\n' | ';' | '&' | '|' | ')' | '<' | '>' => break,
                '\'' | '"' => self.quoted(c, &mut w),
                '$' => self.variable(&mut w),
                '~' if self.at == start => {
                    w.home = true;
                    self.at += 1;
                    if self.closes() {
                        w.closed = true;
                        break;
                    }
                    w.unread = self.peek().is_some_and(|n| n != '/' && !ends_word(n));
                }
                c => {
                    w.glob |= matches!(c, '*' | '?' | '[' | ']' | '!' | '^');
                    w.unread |= !plain(c);
                    w.text.push(c);
                    self.at += 1;
                }
            }
        }
        w
    }

    fn closes(&self) -> bool {
        self.peek().is_some_and(|c| matches!(c, '"' | '\'' | '`'))
            && !self
                .text
                .get(self.at + 1)
                .is_some_and(|c| plain(*c) || matches!(c, '"' | '\'' | '`' | '$' | '\\'))
    }

    fn redirect(&mut self) -> bool {
        while self.peek().is_some_and(|c| matches!(c, '&' | '>')) {
            self.at += 1;
        }
        while self.peek().is_some_and(|c| matches!(c, ' ' | '\t')) {
            self.at += 1;
        }
        let w = self.word();
        !w.home && !w.unread && matches!(w.text.as_str(), "/dev/null" | "1" | "2")
    }
}

fn plain(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+' | '@' | '%' | '/')
}

fn ends_word(c: char) -> bool {
    matches!(
        c,
        ' ' | '\t' | '\r' | '\n' | ';' | '&' | '|' | ')' | '<' | '>'
    )
}

enum Path {
    Home,
    Unread,
    Named { path: String, plain: bool },
}

fn path_of(w: &Word) -> Path {
    if !w.text.is_empty() && !w.text.starts_with('/') {
        return Path::Unread;
    }
    let mut parts: Vec<&str> = Vec::new();
    let mut climbed = false;
    for part in w.text.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                climbed = true;
                parts.pop();
            }
            p => parts.push(p),
        }
    }
    let everything = |p: &str| {
        p.contains('*')
            && p.chars()
                .all(|c| matches!(c, '*' | '?' | '.' | '[' | ']' | '!' | '^'))
    };
    if (parts.is_empty() && !w.unread) || (w.glob && parts.first().is_some_and(|p| everything(p))) {
        return Path::Home;
    }
    if w.unread || climbed || parts.is_empty() {
        return Path::Unread;
    }
    let path = parts.join("/");
    let plain = w.text.strip_prefix('/') == Some(path.as_str());
    Path::Named { path, plain }
}

fn joined(text: &[char], at: usize) -> usize {
    match text.get(at..) {
        Some(['\\', '\n', ..]) => 2,
        Some(['\\', '\r', '\n', ..]) => 3,
        _ => 0,
    }
}

fn usual_flag(flag: &str) -> bool {
    matches!(flag, "--" | "--recursive" | "--force" | "--verbose")
        || flag.strip_prefix('-').is_some_and(|f| {
            !f.is_empty()
                && f.chars()
                    .all(|c| matches!(c, 'd' | 'f' | 'i' | 'I' | 'r' | 'R' | 'v'))
        })
}

fn starts_a_command(text: &[char], at: usize) -> bool {
    match &text[..at] {
        [] => true,
        [.., '\\', '\n'] | [.., '\\', '\r', '\n'] => false,
        before => before.ends_with(&['\n']),
    }
}

fn line_names_home(text: &[char], from: usize) -> bool {
    let text = &text[..text.len().min(from + MAX_COMMAND)];
    let mut at = from;
    while let Some(c) = text.get(at) {
        let join = joined(text, at);
        if join > 0 {
            at += join;
            continue;
        }
        match c {
            '\n' => return false,
            '~' => return true,
            '$' if text[at + 1..].starts_with(&['H', 'O', 'M', 'E'])
                || text[at + 1..].starts_with(&['{', 'H', 'O', 'M', 'E']) =>
            {
                return true;
            }
            _ => at += 1,
        }
    }
    false
}

fn command(text: &[char], rm: usize, cut: bool, name: Option<&str>) -> Deletes {
    let from = rm + 2;
    let end = text.len().min(from + MAX_COMMAND);
    let short = cut || end < text.len();
    let mut r = Reader {
        text,
        at: from,
        end,
    };
    let mut alone = text[rm..from] == ['r', 'm'] && starts_a_command(text, rm);
    let (mut recursive, mut home, mut operands) = (false, false, false);
    let mut found = Deletes::default();
    let mut paths: Vec<(String, bool)> = Vec::new();
    loop {
        while r.peek().is_some_and(|c| matches!(c, ' ' | '\t' | '\r')) {
            r.at += 1;
        }
        let join = joined(&text[..end], r.at);
        if join > 0 {
            r.at += join;
            alone = false;
            continue;
        }
        let Some(c) = r.peek() else {
            found.unread |= short;
            break;
        };
        match c {
            '\n' => break,
            ';' | '|' | ')' | '#' => {
                alone = false;
                break;
            }
            '&' if r.text.get(r.at + 1) != Some(&'>') => {
                alone = false;
                break;
            }
            '<' => {
                alone = false;
                found.unread = true;
                r.at += 1;
                continue;
            }
            '&' | '>' => {
                alone = false;
                found.unread |= !r.redirect();
                continue;
            }
            _ => {}
        }
        let start = r.at;
        let w = r.word();
        let last = r.peek();
        found.unread |= last.is_none() && short;
        if matches!(last, Some('>' | '<'))
            && !w.home
            && !w.text.is_empty()
            && w.text.len() == r.at - start
            && w.text.bytes().all(|b| b.is_ascii_digit())
        {
            continue;
        }
        if w.home {
            home = true;
            match path_of(&w) {
                Path::Home => found.home = true,
                Path::Unread => found.unread = true,
                Path::Named { path, plain } => paths.push((path, plain)),
            }
            if w.closed {
                break;
            }
        } else if !operands && w.text.starts_with('-') {
            operands = w.text == "--";
            found.unread |= w.unread;
            alone &= usual_flag(&w.text);
            recursive |= w.text.to_ascii_lowercase().starts_with("--r")
                || (!w.text.starts_with("--") && w.text.contains(['r', 'R']));
        } else {
            found.unread = true;
        }
    }
    if !recursive || !home {
        return Deletes::default();
    }
    let own = alone
        && !found.home
        && !found.unread
        && name.is_some_and(|n| {
            paths
                .iter()
                .all(|(p, plain)| *plain && own(&p.to_ascii_lowercase(), n))
        });
    let to = if own {
        &mut found.own
    } else {
        &mut found.refused
    };
    add(to, paths.iter().map(|(p, _)| format!("~/{p}")).collect());
    found
}

pub(super) fn home_deletes(text: &str, item: &str, cut: bool) -> Deletes {
    let chars: Vec<char> = text.chars().collect();
    let name = own_name(item);
    let mut found = Deletes::default();
    let mut work = 0;
    for (i, w) in chars.windows(3).enumerate() {
        if matches!(w[0], 'r' | 'R')
            && matches!(w[1], 'm' | 'M')
            && (matches!(w[2], ' ' | '\t') || joined(&chars, i + 2) > 0)
            && line_names_home(&chars, i + 2)
        {
            let one = command(&chars, i, cut, name.as_deref());
            work += 1 + one.refused.len() + one.own.len();
            if work > MAX_WORK {
                found.unread = true;
                break;
            }
            found.also(one);
        }
    }
    found
}

#[cfg(test)]
#[path = "home_deletes_tests.rs"]
mod tests;
