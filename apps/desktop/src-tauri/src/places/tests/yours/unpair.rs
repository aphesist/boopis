//! Taking this computer's key out of a lent computer: the Unix command is run against files in a temp home, the Windows one is
//! read back, and a removal that did not happen is an error here.

use std::process::Command;

use super::super::powershell::strings;
use super::*;
use crate::places::yours::unpair::{KEY_REFUSED, command, decoded};

const TAG: &str = "0123456789abcdef";
const MINE: &str = "restrict ssh-ed25519 AAAAmine boopis:0123456789abcdef";
const OTHER: &str = "restrict ssh-ed25519 AAAAother boopis:fedcba9876543210";
const PERSON: &str = "ssh-rsa AAAAperson person@home";

/// Run the Unix command with `HOME` in a temp folder, the keys file holding `text` (`None`: no file); the exit code and what the
/// file holds after.
fn run_unix(text: Option<&str>) -> (i32, Option<String>, tempfile::TempDir) {
    let home = tempfile::tempdir().unwrap();
    let file = home.path().join(".ssh").join("authorized_keys");
    if let Some(t) = text {
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, t).unwrap();
    }
    let out = Command::new("sh")
        .arg("-c")
        .arg(command("linux", TAG).unwrap())
        .env("HOME", home.path())
        .output()
        .unwrap();
    let after = std::fs::read_to_string(&file).ok();
    (out.status.code().unwrap(), after, home)
}

#[test]
fn the_only_line_goes_and_leaves_an_empty_file() {
    let (code, after, _h) = run_unix(Some(&format!("{MINE}\n")));
    assert_eq!((code, after.as_deref()), (0, Some("")));
    let (code, after, _h) = run_unix(Some(MINE));
    assert_eq!(
        (code, after.as_deref()),
        (0, Some("")),
        "no newline at the end"
    );
}

#[test]
fn among_others_only_its_own_line_goes() {
    let text = format!("{PERSON}\n{MINE}\n{OTHER}\n");
    let (code, after, _h) = run_unix(Some(&text));
    assert_eq!(code, 0);
    assert_eq!(after.unwrap(), format!("{PERSON}\n{OTHER}\n"));
    let (_, after, _h) = run_unix(Some(&format!("{PERSON}\n{MINE}")));
    assert_eq!(
        after.unwrap(),
        format!("{PERSON}\n"),
        "the last line without a newline"
    );
}

#[test]
fn lines_ending_in_crlf_are_found_and_the_others_are_left_as_they_were() {
    let text = format!("{PERSON}\r\n{MINE}\r\n{OTHER}\r\n");
    let (code, after, _h) = run_unix(Some(&text));
    assert_eq!(code, 0);
    assert_eq!(after.unwrap(), format!("{PERSON}\r\n{OTHER}\r\n"));
    let (_, after, _h) = run_unix(Some(&format!("{MINE}  \r\n")));
    assert_eq!(after.unwrap(), "", "trailing blanks do not hide it");
}

#[test]
fn a_missing_file_or_folder_is_nothing_to_remove() {
    let (code, after, h) = run_unix(None);
    assert_eq!((code, after), (0, None));
    assert!(!h.path().join(".ssh").exists(), "nothing was made");
    let (code, after, _h) = run_unix(Some(""));
    assert_eq!((code, after.as_deref()), (0, Some("")));
}

#[cfg(unix)]
#[test]
fn the_file_keeps_its_mode_and_no_temporary_file_is_left() {
    use std::os::unix::fs::PermissionsExt;
    let home = tempfile::tempdir().unwrap();
    let dir = home.path().join(".ssh");
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("authorized_keys");
    std::fs::write(&file, format!("{PERSON}\n{MINE}\n")).unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
    let ok = Command::new("sh")
        .arg("-c")
        .arg(command("mac", TAG).unwrap())
        .env("HOME", home.path())
        .status()
        .unwrap();
    assert!(ok.success());
    assert_eq!(
        std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
        0o600
    );
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
}

#[test]
fn only_a_tag_boopis_wrote_becomes_a_command() {
    for bad in ["", "xyz", "0123'; rm -rf ~; '", "01 23"] {
        assert!(
            command("linux", bad).is_none() && command("windows", bad).is_none(),
            "{bad}"
        );
    }
}

#[test]
fn windows_runs_powershell_over_both_files_and_reads_as_built() {
    let cmd = command("windows", TAG).unwrap();
    let (head, encoded) = cmd.rsplit_once(' ').unwrap();
    assert_eq!(
        head,
        "powershell -NoProfile -NonInteractive -EncodedCommand"
    );
    assert!(
        encoded
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=')),
        "nothing a shell would read: {encoded}"
    );
    let script = decoded(&cmd).unwrap();
    let (found, shape) = strings(&script).unwrap();
    assert_eq!(found[0], "Stop");
    assert!(
        found.contains(&".ssh\\authorized_keys".to_owned()),
        "{found:?}"
    );
    assert!(
        found.contains(&"ssh\\administrators_authorized_keys".to_owned()),
        "{found:?}"
    );
    assert!(found.contains(&format!(" boopis:{TAG}")), "{found:?}");
    for want in [
        "$env:USERPROFILE",
        "$env:ProgramData",
        "ReadAllLines",
        "TrimEnd()",
        "WriteAllLines",
        "exit 1",
    ] {
        assert!(script.contains(want), "{want} in {script}");
    }
    assert!(
        !shape.contains("$HOME") && !shape.contains("grep"),
        "{shape}"
    );
    assert_eq!(
        shape.matches('{').count(),
        shape.matches('}').count(),
        "braces match: {shape}"
    );
}

async fn paired() -> (Machine, Machine) {
    let (lent, this) = pair_of();
    let at = open(&lent).await;
    drive(&lent, &this, &at, (true, true)).await.0.unwrap();
    settled(&lent, |s| s["paired"].is_string()).await;
    (lent, this)
}

#[tokio::test]
async fn a_removal_that_did_not_happen_is_reported_and_the_place_stays() {
    let (_lent, this) = paired().await;
    for (code, why) in [
        (255, "ssh: connect to host: Connection refused"),
        (1, ""),
        (2, "sh: x: Permission denied"),
    ] {
        *this.calls.1.lock().unwrap() = Some((code, why.to_owned()));
        let e = this
            .places
            .forget(&this.root, "server-mac-mini")
            .await
            .unwrap_err();
        assert!(
            e.to_string().contains("The server did not answer."),
            "{code}: {e}"
        );
        assert_eq!(
            Record::load(&this.root).servers.len(),
            1,
            "it stays, to be removed again"
        );
    }
    *this.calls.1.lock().unwrap() = None;
    this.places
        .forget(&this.root, "server-mac-mini")
        .await
        .unwrap();
    assert!(Record::load(&this.root).servers.is_empty());
}

#[tokio::test]
async fn a_computer_that_no_longer_lets_the_key_in_has_nothing_left_to_remove() {
    let (_lent, this) = paired().await;
    *this.calls.1.lock().unwrap() = Some((
        255,
        format!("kai@127.0.0.1: Permission denied {KEY_REFUSED},keyboard-interactive)."),
    ));
    this.places
        .forget(&this.root, "server-mac-mini")
        .await
        .unwrap();
    assert!(Record::load(&this.root).servers.is_empty());
}
