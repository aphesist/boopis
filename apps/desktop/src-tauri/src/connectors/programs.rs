use std::ffi::{OsStr, OsString};
use std::path::PathBuf;

const LAUNCHERS: &[&str] = &["npx", "npm", "node", "uvx", "uv"];

fn path() -> Option<OsString> {
    if cfg!(test) {
        return None;
    }
    crate::hermes::children::vars_os()
        .find(|(k, _)| k.eq_ignore_ascii_case("PATH"))
        .map(|(_, v)| v)
}

fn find(command: &str, path: Option<&OsStr>) -> Option<PathBuf> {
    let endings: &[&str] = if cfg!(windows) {
        &[".exe", ".cmd", ""]
    } else {
        &[""]
    };
    endings
        .iter()
        .find_map(|e| crate::paths::which(&format!("{command}{e}"), path))
}

fn written_on(command: &str, path: Option<&OsStr>) -> String {
    LAUNCHERS
        .contains(&command)
        .then(|| find(command, path))
        .flatten()
        .and_then(|p| p.into_os_string().into_string().ok())
        .unwrap_or_else(|| command.to_owned())
}

pub(crate) fn written(command: &str) -> String {
    written_on(command, path().as_deref())
}

pub(crate) fn is_here(command: &str) -> bool {
    let p = PathBuf::from(command);
    if p.is_absolute() {
        return p.is_file();
    }
    find(command, path().as_deref()).is_some()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn a_launcher_is_written_as_the_persons_own_and_anything_else_as_it_is() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["npx", "docker"] {
            let f = dir.path().join(name);
            std::fs::write(&f, "").unwrap();
            std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let path = Some(dir.path().as_os_str());
        assert_eq!(
            written_on("npx", path),
            dir.path().join("npx").display().to_string()
        );
        assert_eq!(written_on("uvx", path), "uvx", "one that is not here");
        assert_eq!(written_on("docker", path), "docker");
        assert_eq!(written_on("/opt/npx", path), "/opt/npx");
        assert!(find("docker", path).is_some() && find("uvx", path).is_none());
    }
}
