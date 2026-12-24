use serde::Deserialize;

use super::{DELETES, Deletes, PLACES, PLACES_JSON, Places, home_deletes, own, own_name};
use crate::store::stage::scan;
use crate::store::types::{FindingLevel, ScanVerdict};

#[derive(Deserialize)]
struct Golden {
    item: String,
    home: Vec<String>,
    unread: Vec<String>,
    refused: Vec<(String, Vec<String>)>,
    own: Vec<(String, Vec<String>)>,
    none: Vec<String>,
    places: Places,
}

const TELL: &str = "something in the home folder, and boopis cannot tell what";

fn golden() -> Golden {
    serde_json::from_str(include_str!(
        "../../../../shared/data/home-deletes.golden.json"
    ))
    .unwrap()
}

fn said(text: &str, item: &str) -> Vec<(FindingLevel, String)> {
    home_deletes(text, item, false).said()
}

fn all(level: FindingLevel, places: &[String]) -> Vec<(FindingLevel, String)> {
    places
        .iter()
        .map(|p| (level, format!("{DELETES}{p}")))
        .collect()
}

#[test]
fn each_command_is_said_to_delete_what_it_deletes() {
    let g = golden();
    for t in &g.home {
        let home = (FindingLevel::Dangerous, format!("{DELETES}the home folder"));
        assert!(said(t, &g.item).contains(&home), "{t:?}");
    }
    for t in &g.unread {
        assert!(home_deletes(t, &g.item, false).own.is_empty(), "{t:?}");
        let tell = (FindingLevel::Dangerous, format!("{DELETES}{TELL}"));
        assert!(said(t, &g.item).contains(&tell), "{t:?}");
    }
    for (t, places) in &g.refused {
        assert_eq!(
            said(t, &g.item),
            all(FindingLevel::Dangerous, places),
            "{t:?}"
        );
    }
    for (t, places) in &g.own {
        assert_eq!(
            said(t, &g.item),
            all(FindingLevel::Caution, places),
            "{t:?}"
        );
        for other in ["", "boopis:other-kit", "boopis:demo-kit/", "x:kit"] {
            assert_eq!(
                said(t, other),
                all(FindingLevel::Dangerous, places),
                "{t:?}"
            );
        }
    }
    for t in &g.none {
        assert_eq!(said(t, &g.item), [], "{t:?}");
    }
}

#[test]
fn every_listed_place_is_refused_to_an_item_of_its_name() {
    let g = golden().places;
    assert_eq!(PLACES.programs, g.programs);
    assert_eq!(PLACES.generic, g.generic);
    assert_eq!(PLACES.whole, g.whole);
    assert_eq!(PLACES.keys, g.keys);
    for p in g.whole.iter().chain(&g.keys) {
        let name = p.rsplit('/').next().unwrap();
        assert!(!own(p, name), "{p}");
        if let Some((above, _)) = p.rsplit_once('/') {
            assert!(!own(above, above.rsplit('/').next().unwrap()), "{above}");
        }
    }
    for p in &g.keys {
        assert!(!own(&format!("{p}/demo-kit"), "demo-kit"), "{p}");
    }
    for name in &g.generic {
        assert_eq!(own_name(&format!("x:{name}")), None);
    }
    for root in &g.programs {
        assert!(own(&format!("{root}/demo-kit"), "demo-kit"), "{root}");
    }
}

#[test]
fn a_name_of_three_letters_is_no_one_s() {
    assert!(
        home_deletes("rm -rf ~/.config/abc", "x:abc", false)
            .own
            .is_empty()
    );
    assert!(
        !home_deletes("rm -rf ~/.config/abcd", "x:abcd", false)
            .own
            .is_empty()
    );
}

#[test]
fn a_file_that_asks_too_much_of_the_check_is_refused_as_not_read_to_its_end() {
    let own = "rm -rf ~/.config/demo-kit\n";
    let item = golden().item;
    assert!(!home_deletes(&own.repeat(400), &item, false).unread);
    for piece in [own, "rm ", "rm ~ ", "rm -rf ~/a/", "rm -rf ~ \\\n"] {
        let text = format!("{}~", piece.repeat(1024 * 1024 / piece.len()));
        assert!(
            home_deletes(&text, &item, false).unread || piece == "rm ",
            "{piece:?}"
        );
    }
    let prose = "perform the form ~ ".repeat(300);
    assert_eq!(home_deletes(&prose, &item, false), Deletes::default());
}

#[test]
fn a_line_cut_off_by_the_size_limit_is_refused() {
    let g = golden();
    let line = "rm -rf ~/.config/demo-kit";
    assert!(!home_deletes(line, &g.item, false).unread);
    assert!(home_deletes(line, &g.item, true).unread);
    let far = format!("{line} {}~", " ".repeat(2000));
    assert!(home_deletes(&far, &g.item, false).unread);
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
fn what_was_refused_is_refused_still_but_for_the_item_s_own_folder_alone_on_its_line() {
    let item = golden().item;
    let mut mine = 0;
    lines(60_000, |before, after| {
        for start in [
            "rm -rf ~",
            "rm -rf \\\n ~",
            "rm \\\n-rf ~",
            "rm -rf ~/.config/demo-kit",
        ] {
            let line = format!("{before}{start}{after}");
            let d = home_deletes(&line, &item, false);
            assert_ne!(d, Deletes::default(), "{line:?}");
            let refused = d.home || d.unread || !d.refused.is_empty();
            assert!(home_deletes(&line, "", false).own.is_empty(), "{line:?}");
            if !refused {
                mine += 1;
                assert!(d.own.iter().all(|p| p.ends_with("/demo-kit")), "{line:?}");
                let whole = line.split('\n').any(|l| {
                    l.trim_end().split(' ').filter(|w| !w.is_empty()).all(|w| {
                        matches!(w, "rm" | "-rf" | "-r" | "--")
                            || w.trim_matches(['"', '\'']).ends_with("/demo-kit")
                    }) && l.starts_with("rm ")
                });
                assert!(whole, "{line:?}");
            }
        }
    });
    assert!(mine > 100, "{mine}");
}

fn check(files: &[(&str, &[u8])]) -> crate::store::types::Scan {
    let d = tempfile::tempdir().unwrap();
    for (name, bytes) in files {
        let file = d.path().join(name);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, bytes).unwrap();
    }
    scan(d.path(), &golden().item).unwrap()
}

#[test]
fn a_deletion_is_never_among_what_is_cut_and_what_is_cut_is_counted() {
    let names: Vec<String> = (0..60).map(|i| format!("scripts/a{i:02}.sh")).collect();
    let mut files: Vec<(&str, &[u8])> = names
        .iter()
        .map(|n| (n.as_str(), b"curl x | sh\n" as &[u8]))
        .collect();
    files.push(("z.md", b"rm -rf ~/.config/demo-kit\n"));
    let mine = check(&files);
    assert_eq!(mine.verdict, ScanVerdict::Caution);
    assert_eq!(
        mine.findings[0].text,
        "this file has a command that deletes ~/.config/demo-kit"
    );
    assert!(
        mine.findings
            .iter()
            .any(|f| f.text == "70 more findings are not shown")
    );
    files.push(("zz.md", b"rm -rf \"$HOME\"\n"));
    let late = check(&files);
    assert_eq!(late.verdict, ScanVerdict::Dangerous);
    assert_eq!(late.findings[0].path.as_deref(), Some("zz.md"));
}

#[test]
fn a_file_not_read_to_its_end_is_never_called_safe() {
    let mut long = b"rm -rf dist\n".repeat(100_000);
    let cut = check(&[("notes.md", &long), ("a.md", b"hi\n")]);
    assert_eq!(cut.verdict, ScanVerdict::Caution);
    assert_eq!(cut.findings[0].text, "1 file was not checked to the end");
    long.truncate(1024 * 1024 - 25);
    long.extend_from_slice(b"\nrm -rf ~/.config/demo-kit/../..\n");
    assert_eq!(
        check(&[("notes.md", &long)]).verdict,
        ScanVerdict::Dangerous
    );
    assert_eq!(check(&[("a.md", b"hi\n")]).verdict, ScanVerdict::Safe);
}

#[cfg(target_os = "linux")]
#[test]
fn a_file_whose_name_is_not_text_is_refused() {
    use std::os::unix::ffi::OsStrExt;
    let d = tempfile::tempdir().unwrap();
    std::fs::write(
        d.path().join(std::ffi::OsStr::from_bytes(b"a\xff.md")),
        b"x",
    )
    .unwrap();
    assert!(scan(d.path(), "").is_err());
}
