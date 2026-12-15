//! Putting a container runtime on this computer (spec `docs/specs/bots-computer.md` 2a): the system asks for the password in
//! its own dialog, and boopis passes none, reads none and keeps nothing the installer prints.

use std::time::Duration;

use async_trait::async_trait;

const INSTALL_WAIT: Duration = Duration::from_mins(45);

/// The operating systems the installer knows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Os {
    /// macOS.
    Mac,
    /// Windows.
    Windows,
    /// Linux.
    Linux,
}

impl Os {
    /// The one this build runs on.
    #[must_use]
    pub const fn here() -> Self {
        if cfg!(target_os = "macos") {
            Self::Mac
        } else if cfg!(windows) {
            Self::Windows
        } else {
            Self::Linux
        }
    }
}

/// One program to run, with its arguments (never through a shell).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Step {
    /// The program.
    pub program: String,
    /// Its arguments.
    pub args: Vec<String>,
}

fn step(program: &str, args: &[&str]) -> Step {
    Step {
        program: program.to_owned(),
        args: args.iter().map(|a| (*a).to_owned()).collect(),
    }
}

/// What boopis can do about a missing runtime on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Plan {
    /// Run these, in order; the system asks for the password.
    Run {
        /// What is being installed (`Docker`), for the person's words.
        name: &'static str,
        /// The steps.
        steps: Vec<Step>,
    },
    /// boopis cannot run it from here: what to do in one line, and a page when there is one.
    Manual {
        /// What the person installs.
        name: &'static str,
        /// One line: the command, or the thing to do.
        how: String,
        /// A page that explains the install, when there is one.
        page: Option<&'static str>,
    },
}

impl Plan {
    /// The runtime's name.
    #[must_use]
    pub const fn name(&self) -> &'static str {
        match self {
            Self::Run { name, .. } | Self::Manual { name, .. } => name,
        }
    }
}

/// What the Terminal window runs on a Mac: a fixed script, nothing put into it.
pub const MAC_TERMINAL: &str =
    "tell application \"Terminal\"\nactivate\ndo script \"brew install --cask docker\"\nend tell";

const DOCKER_PAGE: &str = "https://docs.docker.com/get-started/get-docker/";

/// The plan for `os`, given which programs are on this computer (`has`). Pure: nothing is run.
#[must_use]
pub fn plan_for(os: Os, has: &dyn Fn(&str) -> bool) -> Plan {
    match os {
        Os::Windows if has("winget") => Plan::Run {
            name: "Docker",
            steps: vec![step(
                "winget",
                &[
                    "install",
                    "--id",
                    "Docker.DockerDesktop",
                    "-e",
                    "--silent",
                    "--accept-package-agreements",
                    "--accept-source-agreements",
                ],
            )],
        },
        Os::Windows => Plan::Manual {
            name: "Docker",
            how: "Install Docker Desktop, restart if it asks, then check again.".to_owned(),
            page: Some(DOCKER_PAGE),
        },
        Os::Mac => {
            // Homebrew asks for the password on a terminal, which boopis has none of: the person gets a Terminal window with the
            // one fixed command, and boopis sees nothing of it. No release or checksum is pinned here.
            let brew = ["brew", "/opt/homebrew/bin/brew", "/usr/local/bin/brew"]
                .into_iter()
                .any(has);
            if brew {
                Plan::Run {
                    name: "Docker",
                    steps: vec![step("osascript", &["-e", MAC_TERMINAL])],
                }
            } else {
                Plan::Manual {
                    name: "Docker",
                    how: "Install Docker Desktop, or another program that runs containers, then check again.".to_owned(),
                    page: Some(DOCKER_PAGE),
                }
            }
        }
        Os::Linux => {
            // the distribution's own Docker, started now and at boot, and the person added to its group, in one elevated step
            let managers: [(&str, &str); 4] = [
                ("apt-get", "apt-get install -y docker.io"),
                ("dnf", "dnf install -y moby-engine"),
                ("pacman", "pacman -S --noconfirm docker"),
                ("zypper", "zypper --non-interactive install docker"),
            ];
            let Some((_, install)) = managers.iter().find(|(m, _)| has(m)) else {
                return Plan::Manual {
                    name: "Docker",
                    how:
                        "Install Docker with your distribution's package manager, then check again."
                            .to_owned(),
                    page: Some(DOCKER_PAGE),
                };
            };
            let script = format!(
                "{install} && systemctl enable --now docker && usermod -aG docker \"$(id -nu \"$PKEXEC_UID\")\""
            );
            if has("pkexec") {
                Plan::Run {
                    name: "Docker",
                    steps: vec![step("pkexec", &["sh", "-c", &script])],
                }
            } else {
                Plan::Manual {
                    name: "Docker",
                    how: "Install Docker and add yourself to its group, then check again."
                        .to_owned(),
                    page: Some(DOCKER_PAGE),
                }
            }
        }
    }
}

/// Where the install stands, as the person sees it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum Setup {
    /// Nothing is being done.
    #[default]
    Idle,
    /// The installer is running.
    Running,
    /// It finished and the person has to log out and in, or restart, before containers answer: what to do, in one line.
    Restart(&'static str),
    /// It stopped, in one short line.
    Failed(String),
    /// boopis could not run it: what to do (`Plan::Manual`).
    Manual {
        /// One line.
        how: String,
        /// A page, when there is one.
        page: Option<&'static str>,
    },
}

/// What installs a runtime.
#[async_trait]
pub trait Installer: Send + Sync {
    /// What boopis can do on this computer now.
    fn plan(&self) -> Plan;
    /// Run the steps in order with no input; the first that fails stops the rest.
    async fn run(&self, steps: &[Step]) -> Result<(), String>;
}

/// The real installer: this computer's programs.
#[derive(Debug, Default, Clone, Copy)]
pub struct System;

/// Whether `name --version` runs: the way a program that is an alias, not a file, is told (Windows' `winget`). Asked once a minute.
fn runs(name: &str) -> bool {
    static LAST: std::sync::Mutex<Option<(std::time::Instant, bool)>> = std::sync::Mutex::new(None);
    let mut last = LAST
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some((at, ok)) = *last
        && at.elapsed() < Duration::from_mins(1)
    {
        return ok;
    }
    let ok = crate::hermes::children::person(&mut std::process::Command::new(name))
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok_and(|s| s.success());
    *last = Some((std::time::Instant::now(), ok));
    ok
}

fn has_program(name: &str) -> bool {
    if name == "winget" {
        return runs(name);
    }
    if std::path::Path::new(name).is_absolute() {
        return std::path::Path::new(name).is_file();
    }
    std::env::var_os("PATH").is_some_and(|paths| {
        std::env::split_paths(&paths).any(|d| {
            let p = d.join(name);
            p.is_file() || p.with_extension("exe").is_file()
        })
    })
}

#[async_trait]
impl Installer for System {
    fn plan(&self) -> Plan {
        plan_for(Os::here(), &has_program)
    }

    async fn run(&self, steps: &[Step]) -> Result<(), String> {
        for s in steps {
            let mut cmd = tokio::process::Command::new(&s.program);
            crate::hermes::children::person_async(&mut cmd);
            cmd.args(&s.args)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .kill_on_drop(true);
            let done = tokio::time::timeout(INSTALL_WAIT, cmd.status())
                .await
                .map_err(|_| "The install took too long.".to_owned())?
                .map_err(|_| "The install could not start.".to_owned())?;
            if !done.success() {
                // pkexec: 126 is a dialog the person dismissed, 127 no authentication agent
                return Err(match done.code() {
                    Some(126) => "The password was not given.".to_owned(),
                    Some(127) => "The system could not ask for a password.".to_owned(),
                    _ => "The install stopped before it finished.".to_owned(),
                });
            }
        }
        Ok(())
    }
}
