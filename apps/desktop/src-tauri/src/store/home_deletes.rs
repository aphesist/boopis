use std::sync::LazyLock;

use serde::Deserialize;

use super::types::{FindingLevel, ScanFinding};

const PLACES_JSON: &str = include_str!("../../../../shared/data/home-places.json");
const MAX_COMMAND: usize = 1024;

#[derive(Deserialize)]
struct Places {
    whole: Vec<String>,
    keys: Vec<String>,
}

#[allow(clippy::expect_used)]
static PLACES: LazyLock<Places> =
    LazyLock::new(|| serde_json::from_str(PLACES_JSON).expect("home-places.json is valid"));

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Deletes {
    Nothing,
    Named(Vec<String>),
    Whole(String),
    Unread,
    Home,
}

impl Deletes {
    fn rank(&self) -> u8 {
        match self {
            Self::Nothing => 0,
            Self::Named(_) => 1,
            Self::Whole(_) => 2,
            Self::Unread => 3,
            Self::Home => 4,
        }
    }

    fn and(self, other: Self) -> Self {
        match (self, other) {
            (Self::Named(mut a), Self::Named(b)) => {
                for p in b {
                    if !a.contains(&p) {
                        a.push(p);
                    }
                }
                Self::Named(a)
            }
            (a, b) => {
                if b.rank() > a.rank() {
                    b
                } else {
                    a
                }
            }
        }
    }

    fn refused(&self) -> bool {
        self.rank() > 1
    }

    pub(super) fn finding(&self, file: &str) -> Option<ScanFinding> {
        Some(ScanFinding {
            level: if self.refused() {
                FindingLevel::Dangerous
            } else {
                FindingLevel::Caution
            },
            text: format!("this file {}", self.words()?),
            path: Some(file.to_owned()),
        })
    }

    fn words(&self) -> Option<String> {
        Some(match self {
            Self::Nothing => return None,
            Self::Named(places) => match places.split_last() {
                Some((last, rest)) if !rest.is_empty() => {
                    format!("deletes {} and {last}", rest.join(", "))
                }
                _ => format!("deletes {}", places.concat()),
            },
            Self::Whole(place) => format!("deletes {place}"),
            Self::Unread => {
                "deletes something in the home folder, and boopis cannot tell what".to_owned()
            }
            Self::Home => "deletes the home folder".to_owned(),
        })
    }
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

fn place(w: &Word) -> Deletes {
    if !w.text.is_empty() && !w.text.starts_with('/') {
        return Deletes::Unread;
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
    if parts.is_empty() && !w.unread {
        return Deletes::Home;
    }
    if w.glob && parts.first().is_some_and(|p| everything(p)) {
        return Deletes::Home;
    }
    if w.unread || climbed || parts.is_empty() {
        return Deletes::Unread;
    }
    let path = parts.join("/");
    let low = path.to_ascii_lowercase();
    let within = |dir: &String| low == *dir || low.starts_with(&format!("{dir}/"));
    let shown = format!("~/{path}");
    if (parts.len() == 1 && !path.starts_with('.'))
        || PLACES.whole.contains(&low)
        || PLACES.keys.iter().any(within)
    {
        return Deletes::Whole(shown);
    }
    Deletes::Named(vec![shown])
}

fn command(text: &[char], from: usize, cut: bool) -> Deletes {
    let end = text.len().min(from + MAX_COMMAND);
    let mut r = Reader {
        text,
        at: from,
        end,
    };
    let (mut recursive, mut home, mut unread, mut operands) = (false, false, false, false);
    let mut found = Deletes::Nothing;
    loop {
        while r.peek().is_some_and(|c| matches!(c, ' ' | '\t' | '\r')) {
            r.at += 1;
        }
        let Some(c) = r.peek() else {
            unread |= cut || end < text.len();
            break;
        };
        match c {
            '\n' | ';' | '|' | ')' | '#' => break,
            '&' if r.text.get(r.at + 1) != Some(&'>') => break,
            '<' => {
                unread = true;
                r.at += 1;
                continue;
            }
            '&' | '>' => {
                unread |= !r.redirect();
                continue;
            }
            _ => {}
        }
        let start = r.at;
        let w = r.word();
        let last = r.peek();
        unread |= last.is_none() && (cut || end < text.len());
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
            found = found.and(place(&w));
            if w.closed {
                break;
            }
        } else if !operands && w.text.starts_with('-') {
            operands = w.text == "--";
            unread |= w.unread;
            recursive |= w.text.to_ascii_lowercase().starts_with("--r")
                || (!w.text.starts_with("--") && w.text.contains(['r', 'R']));
        } else {
            unread = true;
        }
    }
    if !recursive || !home {
        return Deletes::Nothing;
    }
    if unread {
        found.and(Deletes::Unread)
    } else {
        found
    }
}

pub(super) fn home_deletes(text: &str, cut: bool) -> Deletes {
    let chars: Vec<char> = text.chars().collect();
    let mut found = Deletes::Nothing;
    for (i, w) in chars.windows(3).enumerate() {
        if matches!(w[0], 'r' | 'R') && matches!(w[1], 'm' | 'M') && matches!(w[2], ' ' | '\t') {
            found = found.and(command(&chars, i + 2, cut));
            if found == Deletes::Home {
                break;
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use serde::Deserialize;

    use super::{Deletes, PLACES_JSON, home_deletes};
    use crate::store::stage::scan;
    use crate::store::types::ScanVerdict;

    #[derive(Deserialize)]
    struct Golden {
        home: Vec<String>,
        unread: Vec<String>,
        whole: Vec<(String, String)>,
        named: Vec<(String, String)>,
        none: Vec<String>,
    }

    fn golden() -> Golden {
        serde_json::from_str(include_str!(
            "../../../../shared/data/home-deletes.golden.json"
        ))
        .unwrap()
    }

    #[test]
    fn each_line_is_said_to_delete_what_it_deletes() {
        let g = golden();
        for t in g.home {
            assert_eq!(home_deletes(&t, false), Deletes::Home, "{t:?}");
        }
        for t in g.unread {
            assert_eq!(home_deletes(&t, false), Deletes::Unread, "{t:?}");
        }
        for (t, place) in g.whole {
            assert_eq!(home_deletes(&t, false), Deletes::Whole(place), "{t:?}");
        }
        for (t, places) in g.named {
            let d = home_deletes(&t, false);
            assert!(!d.refused(), "{t:?}: {d:?}");
            assert_eq!(d.words(), Some(format!("deletes {places}")), "{t:?}");
        }
        for t in g.none {
            assert_eq!(home_deletes(&t, false), Deletes::Nothing, "{t:?}");
        }
    }

    #[test]
    fn a_line_cut_off_by_the_size_limit_is_refused() {
        for t in ["rm -rf ~/.cache/demo", "rm -rf ~/.cache/demo "] {
            assert!(!home_deletes(t, false).refused());
            assert_eq!(home_deletes(t, true), Deletes::Unread);
        }
        let far = format!("rm -rf ~/.cache/demo {}~", " ".repeat(2000));
        assert_eq!(home_deletes(&far, false), Deletes::Unread);
    }

    #[test]
    fn the_plugin_s_copy_of_the_places_is_the_same() {
        let copy = include_str!("../../../../../plugins/boopis/data/home-places.json");
        assert_eq!(copy, PLACES_JSON, "run scripts/sync-shared-data.sh");
    }

    fn lines(n: u64, mut each: impl FnMut(&str, &str)) {
        const PIECES: &[&str] = &[
            "a",
            ".b",
            "/",
            "/",
            "..",
            ".",
            " ",
            " ",
            "~",
            "$",
            "$HOME",
            "${HOME}",
            "{",
            "}",
            "\"",
            "'",
            "`",
            "\\",
            "*",
            "?",
            "[",
            "\n",
            ";",
            "&",
            "|",
            ">",
            "/dev/null",
            "2",
            "#",
            "(",
            ")",
            "-r",
            "--",
            "rm ",
            ",",
            ".cache/demo",
            "Documents",
        ];
        let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
        let mut next = |below: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            usize::try_from(seed % 1_000_003).unwrap() % below
        };
        for _ in 0..n {
            let mut some = |most: usize| {
                (0..next(most))
                    .map(|_| PIECES[next(PIECES.len())])
                    .collect::<String>()
            };
            let (before, after) = (some(5), some(8));
            each(&before, &after);
        }
    }

    #[test]
    fn nothing_the_old_pattern_refused_is_passed_in_silence() {
        lines(200_000, |before, after| {
            let line = format!("{before}rm -rf ~{after}");
            let d = home_deletes(&line, false);
            assert_ne!(d, Deletes::Nothing, "{line:?}");
            if let Deletes::Named(places) = d {
                for p in places {
                    assert!(p.starts_with("~/.") || p[2..].contains('/'), "{line:?}");
                    assert!(p.split('/').all(|c| c != ".."), "{line:?}");
                }
            }
        });
    }

    #[test]
    fn a_place_is_named_only_when_the_command_is_plain_to_its_end() {
        lines(200_000, |_, after| {
            let line = format!("rm -rf ~/.cache/{after}");
            if !home_deletes(&line, false).refused() {
                let ends = ['\n', ';', '|', '&', ')', '>', '#'];
                let command = line.split(ends).next().unwrap_or("");
                assert!(
                    !command
                        .replace("$HOME", "")
                        .replace("${HOME}", "")
                        .contains(['$', '`', '\\', '*', '?', '{', '(', ',']),
                    "{line:?}"
                );
            }
        });
    }

    #[test]
    fn a_delete_under_the_home_folder_is_said_as_it_is_and_a_late_danger_still_counts() {
        let check = |files: &[(&str, &[u8])]| {
            let d = tempfile::tempdir().unwrap();
            for (name, bytes) in files {
                let file = d.path().join(name);
                std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                std::fs::write(file, bytes).unwrap();
            }
            scan(d.path()).unwrap()
        };
        let own = check(&[(
            "INSTALL.md",
            b"rm -rf ~/.config/demo/skills\n\nrm -rf ~/.config/demo/old\n",
        )]);
        assert_eq!(own.verdict, ScanVerdict::Caution);
        assert_eq!(
            own.findings[0].text,
            "this file deletes ~/.config/demo/skills and ~/.config/demo/old"
        );
        let all = check(&[("INSTALL.md", b"rm -rf ~\n")]);
        assert_eq!(all.verdict, ScanVerdict::Dangerous);
        assert_eq!(all.findings[0].text, "this file deletes the home folder");
        let names: Vec<String> = (0..60).map(|i| format!("scripts/a{i:02}.sh")).collect();
        let mut many: Vec<(&str, &[u8])> = names
            .iter()
            .map(|n| (n.as_str(), b"echo hi\n" as &[u8]))
            .collect();
        many.push(("scripts/z.sh", b"rm -rf \"$HOME\"\n"));
        let late = check(&many);
        assert_eq!(late.verdict, ScanVerdict::Dangerous);
        assert_eq!(late.findings[0].path.as_deref(), Some("scripts/z.sh"));
    }
}
