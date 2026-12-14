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

/// The word the lent computer's system goes by in an offer.
#[must_use]
pub const fn word(os: Os) -> &'static str {
    match os {
        Os::Mac => "mac",
        Os::Windows => "windows",
        Os::Linux => "linux",
    }
}
