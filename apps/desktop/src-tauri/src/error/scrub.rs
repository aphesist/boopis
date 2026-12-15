//! The one scrubber of raw text (Diagnostics and its log line, the local API's engine words): it removes secret shapes
//! (bearer tokens, tickets, values after `token=`, `"refresh_token":`, `?key=`, key prefixes, long opaque strings) and exact values.

/// What replaces a removed value.
pub const MASK: &str = "[removed]";

/// Words whose value, the next word, is removed (`token=abc`, `password: abc`, `Authorization: Bearer abc`).
const KEYWORDS: [&str; 17] = [
    "token",
    "secret",
    "password",
    "passwd",
    "pwd",
    "apikey",
    "api_key",
    "api-key",
    "authorization",
    "bearer",
    "credential",
    "credentials",
    "ticket",
    "private_key",
    "access_key",
    "auth",
    "device_code",
];

/// Prefixes of well-known key shapes.
const PREFIXES: [&str; 14] = [
    "sk-",
    "sk_",
    "ghp_",
    "gho_",
    "ghs_",
    "ghu_",
    "github_pat_",
    "xox",
    "akia",
    "aiza",
    "eyj",
    "hermes-gateway-ticket",
    "pk_live",
    "rk_live",
];

fn is_word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '+' | '=' | '~' | '$')
}

fn opaque(word: &str) -> bool {
    let lower = word.to_ascii_lowercase();
    if PREFIXES.iter().any(|p| lower.starts_with(p)) && word.len() >= 12 {
        return true;
    }
    if word.len() < 32 {
        return false;
    }
    // A full git object name is not a secret and shows up in commands.
    if word.len() == 40 && word.bytes().all(|b| b.is_ascii_hexdigit()) {
        return false;
    }
    let digits = word.bytes().any(|b| b.is_ascii_digit());
    let lowers = word.bytes().any(|b| b.is_ascii_lowercase());
    let uppers = word.bytes().any(|b| b.is_ascii_uppercase());
    digits && (lowers || uppers) && (u8::from(lowers) + u8::from(uppers) + u8::from(digits)) >= 2
}

/// The text with every secret-shaped value removed.
#[must_use]
pub fn scrub(text: &str, exact: &[&str]) -> String {
    let mut text = text.to_owned();
    for value in exact.iter().filter(|v| v.len() >= 8) {
        text = text.replace(value, MASK);
    }
    let mut out = String::with_capacity(text.len());
    let mut chars = text.char_indices().peekable();
    let mut mask_next = false;
    while let Some((start, c)) = chars.next() {
        if !is_word_char(c) {
            out.push(c);
            continue;
        }
        let mut end = start + c.len_utf8();
        while let Some(&(i, n)) = chars.peek() {
            if !is_word_char(n) {
                break;
            }
            end = i + n.len_utf8();
            chars.next();
        }
        let word = &text[start..end];
        // `key=value`, `key:value` and a bare `=value` split on the sign: judge both sides.
        if let Some((key, value)) = word.split_once('=')
            && !value.is_empty()
            && (keyword(key) || key.eq_ignore_ascii_case("key") || opaque(value))
        {
            out.push_str(key);
            out.push('=');
            out.push_str(MASK);
            continue;
        }
        if mask_next && word.len() >= 4 {
            // `Authorization: Bearer <token>`: the scheme word is not the secret, the word after it is.
            if ["bearer", "basic", "token"]
                .iter()
                .any(|s| word.eq_ignore_ascii_case(s))
            {
                out.push_str(word);
                continue;
            }
            out.push_str(MASK);
            mask_next = false;
            continue;
        }
        // The end of a URL's path is no label: `/oauth2/token: connection refused` keeps its words.
        mask_next = word.eq_ignore_ascii_case("bearer")
            || !text[..start].ends_with('/') && keyword(word.trim_end_matches('='));
        if opaque(word) {
            out.push_str(MASK);
        } else {
            out.push_str(word);
        }
    }
    out
}

fn keyword(word: &str) -> bool {
    let lower = word.to_ascii_lowercase();
    KEYWORDS.iter().any(|k| {
        lower == *k || lower.ends_with(&format!("_{k}")) || lower.ends_with(&format!("-{k}"))
    })
}

/// The text scrubbed and cut to `max` characters (an ellipsis marks a cut).
#[must_use]
pub fn clip(text: &str, max: usize, exact: &[&str]) -> String {
    let clean = scrub(text, exact);
    let single: String = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    if single.chars().count() <= max {
        return single;
    }
    let cut: String = single.chars().take(max.saturating_sub(1)).collect();
    format!("{cut}…")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bearer_token_a_ticket_and_key_shapes_are_removed() {
        let cases = [
            "curl -H 'Authorization: Bearer abcDEF123456xyz' https://x",
            "dial hermes-gateway-ticket.AbCdEf0123456789AbCdEf",
            "export OPENAI_API_KEY=sk-proj-AbCdEf0123456789",
            "git push https://ghp_0123456789abcdefghijklmnopqrstuvwxyz0123@github.com/o/r",
            "password: hunter2hunter2",
            "token=0123456789abcdef0123456789abcdef0123",
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def",
        ];
        for case in cases {
            let got = scrub(case, &[]);
            assert!(got.contains(MASK), "{case} -> {got}");
        }
        assert!(!scrub(cases[0], &[]).contains("abcDEF123456xyz"));
        assert!(!scrub(cases[3], &[]).contains("0123456789abcdefghijkl"));
        assert!(!scrub(cases[4], &[]).contains("hunter2"));
    }

    #[test]
    fn the_hosts_own_values_are_removed_wherever_they_sit() {
        let token = "f00dfeedbeef1234";
        let got = scrub(&format!("a{token}b and {token}"), &[token]);
        assert!(!got.contains(token), "{got}");
    }

    #[test]
    fn plain_text_and_a_git_sha_are_left_alone() {
        let plain = "run `git log -1 4e1243bd22c66e76c2ba9eddc1f91394e57f9f83` in /home/x/project and then ls -la";
        assert_eq!(scrub(plain, &[]), plain);
        assert_eq!(
            scrub("rm -rf build/ && cargo test", &[]),
            "rm -rf build/ && cargo test"
        );
    }

    /// What a service answered (JSON or a Python dict) and a URL's query lose their secret values; codes, statuses and hosts stay.
    #[test]
    fn named_values_and_query_keys_go_and_what_helps_stays() {
        let json = r#"HTTP 400: {"error":"invalid_grant","refresh_token":"rt-x","device_code": "dc-fake-1"}"#;
        assert_eq!(
            scrub(json, &[]),
            format!(
                r#"HTTP 400: {{"error":"invalid_grant","refresh_token":"{MASK}","device_code": "{MASK}"}}"#
            )
        );
        let dict = "{'api_key': 'shortfake', 'code': 'hx.provider.signin_failed'}";
        assert_eq!(
            scrub(dict, &[]),
            format!("{{'api_key': '{MASK}', 'code': 'hx.provider.signin_failed'}}")
        );
        let url =
            "https://api.example/v1/models?key=fake1&sig=0aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV: 503";
        assert_eq!(
            scrub(url, &[]),
            format!("https://api.example/v1/models?key={MASK}&sig={MASK}: 503")
        );
        for plain in [
            "hx.provider.unreachable: https://auth.x.ai/oauth2/token: connection refused (os error 111)",
            "OpenAI's ID token was not accepted: another issuer",
        ] {
            assert_eq!(scrub(plain, &[]), plain);
        }
        assert_eq!(scrub("--token Ab12cd34", &[]), format!("--token {MASK}"));
    }

    #[test]
    fn a_clip_is_one_line_scrubbed_and_cut() {
        let got = clip("line one\n  Bearer abcdefgh12345678\nlast", 200, &[]);
        assert_eq!(got, format!("line one Bearer {MASK} last"));
        let long = "word ".repeat(100);
        let cut = clip(&long, 20, &[]);
        assert_eq!(cut.chars().count(), 20);
        assert!(cut.ends_with('…'));
    }
}
