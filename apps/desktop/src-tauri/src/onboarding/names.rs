//! The names this computer knows the person by (O-B05): the account's full name and its login, read locally and never sent
//! anywhere. Linux and the other Unix systems: the account's entry in the password database (`/etc/passwd`, else the
//! system's `getent passwd`, which also asks a directory service), its comment field's first part being the full name. macOS:
//! `id -F` and `id -un`. Windows: the signed-in account's display name, through the system's own account API, and
//! `USERNAME`. Whatever is not there is `None`.

use std::time::Duration;

/// How long a system program may take to say a name.
const WAIT: Duration = Duration::from_secs(4);

/// The full name and the login, `None` where the system has none.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
pub struct Names {
    /// The account's full name.
    pub full: Option<String>,
    /// The login name.
    pub login: Option<String>,
}

/// A name as kept: trimmed, one line, `None` when empty.
fn clean(s: &str) -> Option<String> {
    let s = s.lines().next().unwrap_or_default().trim();
    (!s.is_empty() && s.chars().count() <= 128 && !s.chars().any(char::is_control))
        .then(|| s.to_owned())
}

/// The full name in a password entry's comment field (GECOS): its first comma-separated part, with `&` read as the login,
/// capitalised, as `finger` reads it.
#[must_use]
pub fn from_gecos(gecos: &str, login: &str) -> Option<String> {
    let first = gecos.split(',').next().unwrap_or_default();
    let mut cap = login.chars();
    let login_cap = cap
        .next()
        .map(|c| c.to_uppercase().chain(cap).collect::<String>())
        .unwrap_or_default();
    clean(&first.replace('&', &login_cap))
}

/// The entry of `uid` in password-database text (`name:password:uid:gid:gecos:home:shell` lines): its login and full name.
#[must_use]
pub fn from_passwd(text: &str, uid: u32) -> Option<Names> {
    text.lines().find_map(|line| {
        let f: Vec<&str> = line.split(':').collect();
        if f.len() < 7 || f[2].parse::<u32>().ok() != Some(uid) {
            return None;
        }
        Some(Names {
            full: from_gecos(f[4], f[0]),
            login: clean(f[0]),
        })
    })
}

/// What a program prints, when it answers in time with success.
async fn output(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = tokio::process::Command::new(program);
    crate::hermes::children::person_async(&mut cmd);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: tokio's own method, as in `hermes::cli`
    let out = tokio::time::timeout(WAIT, cmd.output()).await.ok()?.ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The names of the account this app runs as.
#[cfg(target_os = "macos")]
pub async fn read() -> Names {
    Names {
        full: output("id", &["-F"]).await.as_deref().and_then(clean),
        login: output("id", &["-un"]).await.as_deref().and_then(clean),
    }
}

/// The names of the account this app runs as.
#[cfg(windows)]
pub async fn read() -> Names {
    let login = std::env::var("USERNAME").ok().as_deref().and_then(clean);
    // the signed-in account's display name, local or a domain's, through the system's own account API
    let full = output(
        "powershell",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Add-Type -AssemblyName System.DirectoryServices.AccountManagement; \
             [System.DirectoryServices.AccountManagement.UserPrincipal]::Current.DisplayName",
        ],
    )
    .await
    .as_deref()
    .and_then(clean);
    Names { full, login }
}

/// The names of the account this app runs as.
#[cfg(all(unix, not(target_os = "macos")))]
pub async fn read() -> Names {
    let login_env = || Names {
        full: None,
        login: std::env::var("USER").ok().as_deref().and_then(clean),
    };
    let uid = std::fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|s| {
            s.lines()
                .find_map(|l| l.strip_prefix("Uid:"))
                .and_then(|r| r.split_whitespace().next())
                .and_then(|u| u.parse::<u32>().ok())
        });
    let Some(uid) = uid else {
        return login_env();
    };
    if let Some(n) = std::fs::read_to_string("/etc/passwd")
        .ok()
        .and_then(|t| from_passwd(&t, uid))
    {
        return n;
    }
    output("getent", &["passwd", &uid.to_string()])
        .await
        .as_deref()
        .and_then(|t| from_passwd(t, uid))
        .unwrap_or_else(login_env)
}
