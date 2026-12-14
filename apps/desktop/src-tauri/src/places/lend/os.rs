//! What it takes to turn SSH on, per system (spec 2d). The commands are built here and run by the installer's runner (the
//! system asks for the password in its own dialog); the tests build each list and never run one.

use crate::places::install::{Os, Step};

fn step(program: &str, args: &[&str]) -> Step {
    Step {
        program: program.to_owned(),
        args: args.iter().map(|a| (*a).to_owned()).collect(),
    }
}

/// macOS: Remote Login, through the system's administrator prompt.
const MAC: &str =
    r#"do shell script "systemsetup -setremotelogin on" with administrator privileges"#;
/// Linux: the unit is `sshd` or `ssh` by distribution; polkit asks once.
const LINUX: &str = "systemctl enable --now sshd || systemctl enable --now ssh";
/// Windows, inside the elevated shell: the optional feature, then the service started and set to start with the system.
const WINDOWS_INNER: &str = "$ErrorActionPreference = 'Stop'; Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0; Set-Service -Name sshd -StartupType Automatic; Start-Service sshd";

/// The commands that turn SSH on, in order.
#[must_use]
pub fn ssh_on(os: Os) -> Vec<Step> {
    match os {
        Os::Mac => vec![step("osascript", &["-e", MAC])],
        Os::Linux => vec![step("pkexec", &["sh", "-c", LINUX])],
        Os::Windows => {
            let outer = format!(
                "$ErrorActionPreference = 'Stop'; $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-Command','{WINDOWS_INNER}'; exit $p.ExitCode"
            );
            vec![step(
                "powershell",
                &["-NoProfile", "-NonInteractive", "-Command", &outer],
            )]
        }
    }
}

/// The administrators' keys file, in the system's shared data folder: OpenSSH reads an administrator's keys here, not in the
/// user's own folder, and refuses it unless only the system and the administrators can write it.
const ADMIN_FILE: &str = "$f = Join-Path $env:ProgramData 'ssh\\administrators_authorized_keys'; New-Item -ItemType Directory -Force (Split-Path $f) | Out-Null; if (-not (Test-Path $f)) { New-Item -ItemType File -Path $f | Out-Null }";
/// The ACL OpenSSH requires on that file: no inherited rights, full control for the system and the administrators only.
const ADMIN_ACL: &str = "icacls.exe $f /inheritance:r /grant 'NT AUTHORITY\\SYSTEM:F' /grant 'BUILTIN\\Administrators:F' | Out-Null";

fn elevated(inner: &str) -> Vec<Step> {
    let outer = format!(
        "$ErrorActionPreference = 'Stop'; $p = Start-Process powershell -Verb RunAs -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-Command','{}'; exit $p.ExitCode",
        inner.replace('\'', "''")
    );
    vec![step(
        "powershell",
        &["-NoProfile", "-NonInteractive", "-Command", &outer],
    )]
}

fn word_ok(s: &str, extra: &[char]) -> bool {
    !s.is_empty()
        && s.len() <= 4096
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(&c))
}

/// Windows, for an administrator: add the key to the administrators' file with the ACL OpenSSH requires, in one UAC step.
/// `None` for a key that is not plain base64 of a known type: nothing of a peer reaches the command otherwise.
#[must_use]
pub fn admin_add(kind: &str, blob: &str) -> Option<Vec<Step>> {
    if !word_ok(kind, &['-']) || !word_ok(blob, &['+', '/', '=']) {
        return None;
    }
    let line = super::keys::line(kind, blob);
    let tag = super::keys::tag_of(blob);
    Some(elevated(&format!(
        "$ErrorActionPreference = 'Stop'; {ADMIN_FILE}; $l = '{line}'; $keep = @(Get-Content $f | Where-Object {{ -not $_.EndsWith(' {}{tag}') }}); Set-Content -Path $f -Value ($keep + $l) -Encoding ascii; {ADMIN_ACL}",
        super::keys::MARK
    )))
}

/// Windows, for an administrator: take out the key `tag`, or every line boopis wrote; the ACL is set again.
#[must_use]
pub fn admin_remove(tag: Option<&str>) -> Option<Vec<Step>> {
    let test = match tag {
        Some(t) if word_ok(t, &[]) => format!("$_.EndsWith(' {}{t}')", super::keys::MARK),
        Some(_) => return None,
        None => format!("$_.Contains(' {}')", super::keys::MARK),
    };
    Some(elevated(&format!(
        "$ErrorActionPreference = 'Stop'; {ADMIN_FILE}; $keep = @(Get-Content $f | Where-Object {{ -not ({test}) }}); Set-Content -Path $f -Value $keep -Encoding ascii; {ADMIN_ACL}"
    )))
}

/// Whether `whoami /groups` lists the Administrators group (the user is one, even where the shell is not elevated).
#[must_use]
pub fn in_admins(text: &str) -> bool {
    text.contains("S-1-5-32-544")
}

/// `whoami /groups`, or nothing where it cannot be read.
pub async fn whoami() -> String {
    tokio::process::Command::new("whoami")
        .arg("/groups")
        .output()
        .await
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default()
}

/// The word the lent computer's system goes by in an offer.
#[must_use]
pub const fn word(os: Os) -> &'static str {
    match os {
        Os::Mac => "mac",
        Os::Windows => "windows",
        Os::Linux => "linux",
    }
}
