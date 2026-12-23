use serde_json::Value;

const WORDS: &[&str] = &["=", "<<", "n", "no", "off", "on", "y", "yes"];

struct Scalar {
    text: String,
    quoted: bool,
}

pub(super) fn read_the_same_by_the_engine(text: &str, tree: &Value) -> bool {
    let Some(scalars) = scalars(text) else {
        return false;
    };
    let mut quoted = 0;
    for s in scalars {
        if !same(&s.text) {
            if !s.quoted {
                return false;
            }
            quoted += 1;
        }
    }
    quoted == doubtful_strings(tree)
}

fn same(text: &str) -> bool {
    let number = |c: char| c.is_ascii_digit() || matches!(c, '+' | '-' | '.');
    if text.starts_with(number) && text.len() < 64 {
        let digits = text.trim_start_matches(['+', '-']);
        let (whole, part) = digits.split_once('.').unwrap_or((digits, "0"));
        let decimal = |t: &str| !t.is_empty() && t.bytes().all(|b| b.is_ascii_digit());
        let plain = text.len() - digits.len() <= 1
            && decimal(whole)
            && decimal(part)
            && (whole == "0" || !whole.starts_with('0'));
        let could_be_one = text
            .chars()
            .all(|c| c.is_ascii_hexdigit() || "+-._:oOxX tTzZinfINF".contains(c));
        return plain || !could_be_one;
    }
    !WORDS.iter().any(|w| text.eq_ignore_ascii_case(w))
}

fn doubtful_strings(tree: &Value) -> usize {
    match tree {
        Value::Object(m) => m
            .iter()
            .map(|(k, v)| usize::from(!same(k)) + doubtful_strings(v))
            .sum(),
        Value::Array(a) => a.iter().map(doubtful_strings).sum(),
        Value::String(s) => usize::from(!same(s)),
        _ => 0,
    }
}

fn scalars(text: &str) -> Option<Vec<Scalar>> {
    let c: Vec<char> = text.chars().collect();
    let at = |i: usize| c.get(i).copied().unwrap_or('\n');
    let ends = |i: usize| at(i).is_whitespace();
    let (mut found, mut flow, mut i) = (Vec::new(), 0_u32, 0);
    while i < c.len() {
        match c[i] {
            ch if ch.is_whitespace() => i += 1,
            '#' => {
                while at(i) != '\n' {
                    i += 1;
                }
            }
            '[' | '{' => {
                flow += 1;
                i += 1;
            }
            ']' | '}' | ',' if flow > 0 => {
                flow -= u32::from(c[i] != ',');
                i += 1;
            }
            '-' | '?' | ':' if ends(i + 1) || (c[i] == ':' && flow > 0) => i += 1,
            '&' => {
                while !ends(i) {
                    i += 1;
                }
            }
            '"' | '\'' => {
                let (quote, start) = (c[i], i + 1);
                i = start;
                loop {
                    match c.get(i)? {
                        '\\' if quote == '"' => i += 2,
                        q if *q == quote && at(i + 1) == quote && quote == '\'' => i += 2,
                        q if *q == quote => break,
                        _ => i += 1,
                    }
                }
                found.push(Scalar {
                    text: c[start..i].iter().collect(),
                    quoted: true,
                });
                i += 1;
            }
            '|' | '>' | '*' | '!' | '%' | '@' | '`' => return None,
            _ => {
                let start = i;
                while at(i) != '\n'
                    && !(at(i) == ':' && (ends(i + 1) || (flow > 0 && ",[]{}".contains(at(i + 1)))))
                    && !(ends(i) && at(i + 1) == '#')
                    && !(flow > 0 && ",[]{}".contains(at(i)))
                {
                    i += 1;
                }
                let plain: String = c[start..i].iter().collect();
                found.push(Scalar {
                    text: plain.trim_end().to_owned(),
                    quoted: false,
                });
            }
        }
    }
    (flow == 0).then_some(found)
}

#[cfg(test)]
mod tests {
    use crate::hermes::config_file::tree_of;

    #[test]
    fn a_word_the_engine_reads_as_something_else_is_left_to_the_engine() {
        for text in [
            "tools: {tool_search: {enabled: off}}",
            "tools:\n  tool_search:\n    enabled: off",
            "approvals: {approvers: [no]}",
            "approvals:\n  approvers:\n    - no",
            "x: &a off",
            "x: 010",
            "x: 1_000",
            "x: 1:30",
            "x: 1e3",
            "x: 0o17",
            "x: 0x1F",
            "x: 2026-12-23",
            "x: 2026-12-23 10:00:00",
            "x: .5",
            "x: -.inf",
            "on: 1",
            "{on: 1}",
            "x: Yes # said",
            "a: 1\n---\nb: 2",
            "x: it's\ny: off",
            "x: [a, off]\nz: 'off'",
            "x: |\n  off\n",
            "x: !!str off",
            "x: &a 'off'\nz: *a",
            "x: \"\\x6fff\"",
            "x: 'it''s'\nz: off",
        ] {
            assert_eq!(tree_of(text), None, "{text}");
        }
    }

    #[test]
    fn what_both_read_alike_is_read_here() {
        for text in [
            "",
            "# only a comment, on and off\n",
            "tools:\n  tool_search:\n    enabled: \"off\"\n",
            "tools: {tool_search: {enabled: 'off'}}",
            "'on': 1\nx: '010'\nz: \"1e3\"\nd: '2026-12-23'",
            "a: true\nb: 8\nc: 1.5\nd: -2\ne: null\nf: ~\ng: 0\nh:\n",
            "x: turn it on # or off\ny2: don't\nurl: http://127.0.0.1:80/v1\n",
            "models:\n  - claude-opus-5-6\n  - gpt-6-sol\n  - 3-way\nempty: []\nnone: {}\n",
            "path: /tmp/a b/hx\nref: secret://provider.main/api_key\n",
            "'it''s': 1\nx: \"a\\t\\\"b\"\n",
        ] {
            assert!(tree_of(text).is_some(), "{text}");
        }
    }
}
