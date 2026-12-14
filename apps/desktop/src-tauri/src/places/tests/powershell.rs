//! A reader for PowerShell's single-quoted strings: what is built is read back, so a quote that ends a string early shows.

/// The strings of `script` with their quotes undone, and the script with each string cut out (a NUL where it was); an error when
/// a string is not closed or text runs on straight after one (the way an unescaped quote inside a string reads).
pub(super) fn strings(script: &str) -> Result<(Vec<String>, String), String> {
    let (mut found, mut rest) = (Vec::new(), String::new());
    let mut chars = script.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\'' {
            rest.push(c);
            continue;
        }
        let mut body = String::new();
        loop {
            match chars.next() {
                None => return Err(format!("a string is not closed: {body}")),
                Some('\'') if chars.peek() == Some(&'\'') => {
                    chars.next();
                    body.push('\'');
                }
                Some('\'') => break,
                Some(c) => body.push(c),
            }
        }
        if chars
            .peek()
            .is_some_and(|n| !(n.is_whitespace() || matches!(n, ',' | ';' | ')' | '}' | ']' | '|')))
        {
            return Err(format!("text runs on after the string '{body}'"));
        }
        rest.push('\0');
        found.push(body);
    }
    Ok((found, rest))
}

#[test]
fn the_reader_takes_a_doubled_quote_as_part_of_a_string_and_a_lone_one_as_its_end() {
    let (found, rest) = strings("a 'it''s' b, 'two'; c").unwrap();
    assert_eq!(found, ["it's", "two"]);
    assert_eq!(rest, "a \0 b, \0; c");
    assert!(
        strings("'$e = 'Stop'; x'").is_err(),
        "a quote inside, not doubled"
    );
    assert!(strings("'open").is_err());
}
