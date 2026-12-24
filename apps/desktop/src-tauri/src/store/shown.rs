use super::home_deletes::DELETES;
use super::types::{FindingLevel, ScanFinding};

const NOT_SHOWN: [&str; 2] = [" more finding is not shown", " more findings are not shown"];

fn line(level: FindingLevel, text: String) -> ScanFinding {
    ScanFinding {
        level,
        text,
        path: None,
    }
}

pub(super) fn caution(text: &str, file: &str) -> ScanFinding {
    ScanFinding {
        path: Some(file.to_owned()),
        ..line(FindingLevel::Caution, text.to_owned())
    }
}

pub(super) fn script(file: &str) -> Option<ScanFinding> {
    let runs =
        file.starts_with("scripts/") || [".sh", ".py", ".js"].iter().any(|end| file.ends_with(end));
    runs.then(|| ScanFinding {
        level: FindingLevel::Info,
        ..caution("is a script that can run once the item is active", file)
    })
}

pub(super) fn compiled(head: &[u8]) -> bool {
    const MAGIC: [&[u8]; 7] = [
        b"\x7fELF",
        b"MZ",
        b"\xCA\xFE\xBA\xBE",
        b"\xFE\xED\xFA\xCE",
        b"\xFE\xED\xFA\xCF",
        b"\xCE\xFA\xED\xFE",
        b"\xCF\xFA\xED\xFE",
    ];
    MAGIC.iter().any(|m| head.starts_with(m))
}

fn not_shown(n: usize) -> ScanFinding {
    line(
        FindingLevel::Info,
        format!("{n}{}", NOT_SHOWN[usize::from(n != 1)]),
    )
}

pub(super) fn shown(mut all: Vec<ScanFinding>, unread: usize, most: usize) -> Vec<ScanFinding> {
    all.sort_by_key(|f| std::cmp::Reverse(f.level as u8));
    let (mut kept, mut rest): (Vec<_>, Vec<_>) =
        all.into_iter().partition(|f| f.text.contains(DELETES));
    if unread > 0 {
        let files = if unread == 1 {
            "1 file was".to_owned()
        } else {
            format!("{unread} files were")
        };
        kept.push(line(
            FindingLevel::Caution,
            format!("{files} not checked to the end"),
        ));
    }
    if rest.len() > most {
        kept.push(not_shown(rest.len() - most));
        rest.truncate(most);
    }
    kept.extend(rest);
    kept
}

pub(super) fn joined(a: &[ScanFinding], b: &[ScanFinding]) -> Vec<ScanFinding> {
    let mut hidden = 0;
    let mut out: Vec<ScanFinding> = Vec::new();
    for f in a.iter().chain(b) {
        let count = NOT_SHOWN
            .iter()
            .find_map(|end| f.text.strip_suffix(end)?.parse::<usize>().ok());
        if let Some(n) = count {
            hidden += n;
        } else if !out.contains(f) {
            out.push(f.clone());
        }
    }
    let (mut first, rest): (Vec<_>, Vec<_>) =
        out.into_iter().partition(|f| f.text.contains(DELETES));
    if hidden > 0 {
        first.push(not_shown(hidden));
    }
    first.extend(rest);
    first
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_checks_joined_keep_every_deletion_first_and_add_up_what_each_left_out() {
        let deletes = |f: &str| caution(&format!("this file {DELETES}~/.config/{f}"), f);
        let many = |n: usize, tag: &str| -> Vec<ScanFinding> {
            let mut all: Vec<_> = (0..n)
                .map(|i| caution(&format!("{tag} {i}"), "f"))
                .collect();
            all.push(deletes(tag));
            all
        };
        let (host, plugin) = (
            shown(many(53, "host"), 2, 50),
            shown(many(140, "plugin"), 2, 20),
        );
        let both = joined(&host, &plugin);
        let texts: Vec<&str> = both.iter().map(|f| f.text.as_str()).collect();
        assert_eq!(both[..2], [deletes("host"), deletes("plugin")]);
        assert_eq!(texts[2], "123 more findings are not shown");
        let unread = texts.iter().filter(|t| t.ends_with("checked to the end"));
        assert_eq!(unread.count(), 1);
        assert_eq!(both.len(), 2 + 1 + 1 + 50 + 20);
        assert_eq!(not_shown(1).text, "1 more finding is not shown");
    }
}
