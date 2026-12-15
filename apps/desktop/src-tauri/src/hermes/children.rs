//! The environment of a program of the person's that the host starts: run from an `AppImage`, the host inherits what its `AppRun`
//! set for the bundle (`PYTHONHOME`, `LD_LIBRARY_PATH`, `APPDIR` folders first in `PATH`); those go back to the person's own.

use std::collections::HashMap;
use std::ffi::OsString;

/// Lists of folders the `AppRun` (and its GTK hook) put the bundle's folders into: those entries go, the person's stay.
const LISTS: &[&str] = &[
    "PATH",
    "LD_LIBRARY_PATH",
    "PYTHONPATH",
    "XDG_DATA_DIRS",
    "PERLLIB",
    "QT_PLUGIN_PATH",
    "GST_PLUGIN_SYSTEM_PATH",
    "GST_PLUGIN_SYSTEM_PATH_1_0",
    "GSETTINGS_SCHEMA_DIR",
    "GI_TYPELIB_PATH",
    "GTK_PATH",
];

/// Single values the `AppRun` points into the bundle: removed when they do.
const SINGLE: &[&str] = &[
    "PYTHONHOME",
    "GIO_MODULE_DIR",
    "GTK_DATA_PREFIX",
    "GTK_EXE_PREFIX",
    "GTK_IM_MODULE_FILE",
    "GDK_PIXBUF_MODULE_FILE",
];

/// The `AppImage` runtime's own names for the bundle, which a person's program has no use for.
const BUNDLE: &[&str] = &["APPDIR", "APPIMAGE"];

/// The bundle's folder, when this process runs from one: an absolute `APPDIR` other than `/`, without its trailing `/`.
fn appdir_of(value: Option<&str>) -> Option<String> {
    let dir = value?.trim().trim_end_matches('/');
    (dir.starts_with('/') && dir.len() > 1).then(|| dir.to_owned())
}

/// Whether `path` is the bundle's folder or inside it (`AppRun` writes `$APPDIR/usr/...`, its hook `$APPDIR//usr/...`).
fn inside(path: &str, appdir: &str) -> bool {
    path == appdir
        || path
            .strip_prefix(appdir)
            .is_some_and(|rest| rest.starts_with('/'))
}

/// What a variable becomes for a person's program.
enum To {
    Keep,
    Remove,
    Set(String),
}

/// What the variable `name` holding `value` becomes for a person's program.
fn fix(appdir: &str, name: &str, value: &str) -> To {
    if BUNDLE.contains(&name) {
        return To::Remove;
    }
    if SINGLE.contains(&name) {
        return if inside(value, appdir) {
            To::Remove
        } else {
            To::Keep
        };
    }
    if !LISTS.contains(&name) {
        return To::Keep;
    }
    let parts: Vec<&str> = value.split(':').collect();
    let kept: Vec<&str> = parts
        .iter()
        .copied()
        .filter(|p| !inside(p, appdir))
        .collect();
    if kept.len() == parts.len() {
        return To::Keep;
    }
    // the trailing `:` an `AppRun` leaves for an unset variable is an empty entry: it goes with the bundle's
    let kept: Vec<&str> = kept.into_iter().filter(|p| !p.is_empty()).collect();
    if kept.is_empty() {
        To::Remove
    } else {
        To::Set(kept.join(":"))
    }
}

/// The changes a person's program needs, from this process's `appdir` and the values it would get (`vars`).
#[must_use]
#[allow(clippy::implicit_hasher)] // the host builds these maps itself
pub fn changes(
    appdir: Option<&str>,
    vars: &HashMap<String, String>,
) -> Vec<(String, Option<String>)> {
    let Some(appdir) = appdir_of(appdir) else {
        return Vec::new();
    };
    let mut out: Vec<(String, Option<String>)> = vars
        .iter()
        .filter_map(|(k, v)| match fix(&appdir, k, v) {
            To::Keep => None,
            To::Remove => Some((k.clone(), None)),
            To::Set(to) => Some((k.clone(), Some(to))),
        })
        .collect();
    out.sort();
    out
}

/// What `cmd` sets itself (for a command that clears the environment, all it hands its program).
fn set_on(cmd: &std::process::Command) -> HashMap<String, String> {
    cmd.get_envs()
        .filter_map(|(k, v)| Some((k.to_str()?.to_owned(), v?.to_str()?.to_owned())))
        .collect()
}

/// What `cmd` would hand its program: this process's variables with the ones `cmd` sets or removes itself over them.
fn would_get(cmd: &std::process::Command) -> HashMap<String, String> {
    let mut vars: HashMap<String, String> = std::env::vars_os()
        .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
        .collect();
    for (k, v) in cmd.get_envs() {
        let Some(k) = k.to_str() else { continue };
        match v.and_then(|v| v.to_str()) {
            Some(v) => vars.insert(k.to_owned(), v.to_owned()),
            None => vars.remove(k),
        };
    }
    vars
}

/// This process's variables as a person's program should get them: what to start an allowlist from.
pub fn vars_os() -> impl Iterator<Item = (OsString, OsString)> {
    let vars: HashMap<String, String> = std::env::vars_os()
        .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
        .collect();
    let appdir = std::env::var("APPDIR").ok();
    let fixed: HashMap<String, Option<String>> =
        changes(appdir.as_deref(), &vars).into_iter().collect();
    std::env::vars_os().filter_map(move |(k, v)| match k.to_str().and_then(|n| fixed.get(n)) {
        None => Some((k, v)),
        Some(None) => None,
        Some(Some(to)) => Some((k, OsString::from(to))),
    })
}

fn apply(cmd: &mut std::process::Command, cleared: bool) {
    let appdir = std::env::var("APPDIR").ok();
    let vars = if cleared { set_on(cmd) } else { would_get(cmd) };
    for (name, to) in changes(appdir.as_deref(), &vars) {
        match to {
            Some(v) => cmd.env(&name, OsString::from(v)),
            None => cmd.env_remove(&name),
        };
    }
}

/// `cmd`, a program of the person's, with the person's own environment where an `AppImage` changed it.
pub fn person(cmd: &mut std::process::Command) -> &mut std::process::Command {
    apply(cmd, false);
    cmd
}

/// [`person`] for an asynchronous command.
pub fn person_async(cmd: &mut tokio::process::Command) -> &mut tokio::process::Command {
    apply(cmd.as_std_mut(), false);
    cmd
}

/// [`person_async`] for a command that cleared its environment: only what it sets itself is looked at.
pub fn person_cleared_async(cmd: &mut tokio::process::Command) -> &mut tokio::process::Command {
    apply(cmd.as_std_mut(), true);
    cmd
}

#[cfg(test)]
mod tests {
    use super::*;

    const APPDIR: &str = "/tmp/.mount_boopisXy12";

    fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect()
    }

    #[test]
    fn what_the_apprun_set_for_the_bundle_goes_and_the_persons_own_stays() {
        // the shipped AppRun's values (squashfs-root/AppRun.wrapped and apprun-hooks/linuxdeploy-plugin-gtk.sh)
        let vars = env(&[
            ("APPDIR", APPDIR),
            ("APPIMAGE", "/home/o/boopis.AppImage"),
            ("PYTHONHOME", &format!("{APPDIR}/usr/")),
            ("PYTHONPATH", &format!("{APPDIR}/usr/share/pyshared/:")),
            (
                "LD_LIBRARY_PATH",
                &format!("{APPDIR}/usr/lib/:{APPDIR}/lib64/:/opt/cuda/lib64"),
            ),
            (
                "PATH",
                &format!("{APPDIR}/usr/bin/:{APPDIR}/usr/sbin/:/home/o/.local/bin:/usr/bin"),
            ),
            (
                "XDG_DATA_DIRS",
                &format!("{APPDIR}//usr/share:/usr/share:/usr/local/share"),
            ),
            (
                "GDK_PIXBUF_MODULE_FILE",
                &format!("{APPDIR}//usr/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache"),
            ),
            ("GTK_EXE_PREFIX", &format!("{APPDIR}//usr")),
            ("HOME", "/home/o"),
            ("PYTHONDONTWRITEBYTECODE", "1"),
        ]);
        let got: HashMap<String, Option<String>> =
            changes(Some(APPDIR), &vars).into_iter().collect();
        assert_eq!(got["APPDIR"], None);
        assert_eq!(got["APPIMAGE"], None);
        assert_eq!(got["PYTHONHOME"], None);
        assert_eq!(got["PYTHONPATH"], None);
        assert_eq!(got["LD_LIBRARY_PATH"].as_deref(), Some("/opt/cuda/lib64"));
        assert_eq!(got["PATH"].as_deref(), Some("/home/o/.local/bin:/usr/bin"));
        assert_eq!(
            got["XDG_DATA_DIRS"].as_deref(),
            Some("/usr/share:/usr/local/share")
        );
        assert_eq!(got["GDK_PIXBUF_MODULE_FILE"], None);
        assert_eq!(got["GTK_EXE_PREFIX"], None);
        assert!(!got.contains_key("HOME") && !got.contains_key("PYTHONDONTWRITEBYTECODE"));
    }

    #[test]
    fn without_an_appimage_nothing_changes() {
        let vars = env(&[
            ("PYTHONHOME", "/usr"),
            ("PATH", "/usr/bin"),
            ("LD_LIBRARY_PATH", "/opt/x"),
        ]);
        assert!(changes(None, &vars).is_empty());
        // an APPDIR that names no bundle is not trusted to strip anything
        assert!(changes(Some("/"), &vars).is_empty());
        assert!(changes(Some("relative/dir"), &vars).is_empty());
    }

    #[test]
    fn a_folder_that_only_begins_like_the_bundle_is_the_persons() {
        let vars = env(&[("PATH", &format!("{APPDIR}-tools/bin:{APPDIR}/usr/bin"))]);
        assert_eq!(
            changes(Some(APPDIR), &vars),
            [("PATH".to_owned(), Some(format!("{APPDIR}-tools/bin")))]
        );
        // a person's value of a single variable outside the bundle stays
        assert!(changes(Some(APPDIR), &env(&[("PYTHONHOME", "/usr")])).is_empty());
    }

    #[test]
    fn a_cleared_command_is_given_nothing_it_did_not_set() {
        let mut cmd = std::process::Command::new("true");
        cmd.env_clear()
            .env("PATH", format!("{APPDIR}/usr/bin:/usr/bin"));
        assert_eq!(
            changes(Some(APPDIR), &set_on(&cmd)),
            [("PATH".to_owned(), Some("/usr/bin".to_owned()))]
        );
    }

    #[test]
    fn what_a_command_sets_itself_is_what_is_cleaned() {
        let mut cmd = std::process::Command::new("true");
        cmd.env("LD_LIBRARY_PATH", format!("{APPDIR}/usr/lib:/opt/mine"));
        let vars = would_get(&cmd);
        let got = changes(Some(APPDIR), &vars);
        assert!(
            got.contains(&("LD_LIBRARY_PATH".to_owned(), Some("/opt/mine".to_owned()))),
            "{got:?}"
        );
    }

    /// Files that start a program without this module, each for its reason; any other file that starts one goes through it.
    const OWN: &[(&str, &str)] = &[
        (
            "hermes/cli.rs",
            "the bundled engine: a cleared environment and its allowlist",
        ),
        (
            "house/mod.rs",
            "this app's own binary, a program of the bundle",
        ),
        (
            "gpu.rs",
            "busctl with a cleared environment: nothing is inherited",
        ),
        ("secrets/channel.rs", "a test's own child"),
        ("secrets/peer.rs", "a test's own child"),
        ("hermes/children.rs", "this module's tests"),
    ];

    #[test]
    fn every_program_the_host_starts_goes_through_here_or_is_the_bundles() {
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut stack = vec![src.clone()];
        let mut missing = Vec::new();
        while let Some(dir) = stack.pop() {
            for e in std::fs::read_dir(&dir).unwrap().flatten() {
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                    continue;
                }
                let rel = p
                    .strip_prefix(&src)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                let name = p.file_name().unwrap().to_string_lossy();
                let rust = p.extension().is_some_and(|e| e == "rs");
                if !rust || name.ends_with("tests.rs") || rel.contains("/tests/") {
                    continue;
                }
                let text = std::fs::read_to_string(&p).unwrap();
                let body = text.split("#[cfg(test)]").next().unwrap_or_default();
                if body.contains("Command::new(")
                    && !body.contains("children::")
                    && !OWN.iter().any(|(f, _)| *f == rel)
                {
                    missing.push(rel);
                }
            }
        }
        assert!(
            missing.is_empty(),
            "programs started without the person's environment: {missing:?}"
        );
    }
}
