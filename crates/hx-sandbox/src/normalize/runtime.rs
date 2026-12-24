use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use super::{ResolvedPath, resolve_path};
use crate::error::{Error, Result};

const SENSITIVE_IN_HOME: &[&str] = &[
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".kube",
    ".docker",
    ".pki",
    ".password-store",
    ".config/gcloud",
    ".config/gh",
    ".local/share/keyrings",
    ".netrc",
    ".npmrc",
    ".pypirc",
    ".git-credentials",
    ".cargo/credentials",
    ".cargo/credentials.toml",
];

const SENSITIVE_IN_HERMES_HOME: &[&str] = &[".env", "boopis"];

const DEFAULT_HERMES_HOME: &str = ".hermes";

const RUNTIME_PROGRAMS: &[&str] = &[
    "python", "pypy", "pip", "pipx", "uv", "poetry", "pytest", "tox", "ruff", "node", "nodejs",
    "npm", "npx", "yarn", "pnpm", "deno", "bun", "ruby", "gem", "bundle", "perl", "php",
    "composer", "java", "javac", "gradle", "mvn", "dotnet", "go", "rustc", "cargo", "rustup",
    "make", "gmake", "cmake", "ninja", "meson", "gcc", "cc", "g++", "c++", "clang", "clang++",
    "zig",
];

const PREFIX_MARKERS: &[&str] = &[
    "pyvenv.cfg",
    "lib/python*",
    "lib64/python*",
    "lib/node_modules",
    "lib/rustlib",
    "lib/ruby",
    "lib/modules",
    "toolchains/*/lib/rustlib",
    "toolchains/*/bin",
];

const MAX_ENTRIES: usize = 4096;

fn sensitive_places(home: Option<&Path>, hermes_home: Option<PathBuf>) -> Vec<PathBuf> {
    let mut places = Vec::new();
    let mut add = |path: PathBuf| {
        if let Ok(real) = std::fs::canonicalize(&path)
            && real != path
        {
            places.push(real);
        }
        places.push(path);
    };
    if let Some(home) = home {
        for rel in SENSITIVE_IN_HOME {
            add(home.join(rel));
        }
    }
    let hermes = hermes_home.or_else(|| home.map(|h| h.join(DEFAULT_HERMES_HOME)));
    if let Some(hermes) = hermes {
        for rel in SENSITIVE_IN_HERMES_HOME {
            add(hermes.join(rel));
        }
    }
    places
}

fn touches(places: &[PathBuf], root: &Path) -> Option<String> {
    places.iter().find_map(|s| {
        if root.starts_with(s) {
            Some(format!("is or lies inside {}", s.display()))
        } else if s.starts_with(root) {
            Some(format!("contains {}", s.display()))
        } else {
            None
        }
    })
}

pub(super) fn resolve_runtime_root(
    requested: &Path,
    cwd: &Path,
    home: Option<&Path>,
    hermes_home: Option<&OsStr>,
) -> Result<ResolvedPath> {
    let resolved = resolve_path(requested)?;
    let path = &resolved.path;
    let refuse = |why: &str| {
        Err(Error::invalid(format!(
            "runtime root {} (resolves to {}) {why}",
            requested.display(),
            path.display()
        )))
    };
    if !resolved.is_dir {
        return refuse("is not a directory");
    }
    if path.parent().is_none() {
        return refuse("is the file system root");
    }
    if home.is_some_and(|h| path == h || h.starts_with(path)) {
        return refuse("is the home directory or one of its parents");
    }
    if path.starts_with(cwd) {
        return refuse("is inside the working directory, which is granted already");
    }
    if cwd.starts_with(path) {
        return refuse("contains the working directory");
    }
    let hermes_home = hermes_home
        .filter(|h| !h.is_empty())
        .map(|h| std::fs::canonicalize(h).unwrap_or_else(|_| PathBuf::from(h)));
    if let Some(how) = touches(&sensitive_places(home, hermes_home), path) {
        return refuse(&format!("{how}: a runtime root may not expose credentials"));
    }
    if !looks_like_a_runtime(path) {
        return refuse(
            "is not an interpreter or toolchain prefix: it has no bin/ with a python, node, \
             ruby, java, go, cargo or similar program in it, and is not such a bin directory",
        );
    }
    Ok(resolved)
}

fn looks_like_a_runtime(path: &Path) -> bool {
    holds_programs(path) || has_prefix_marks(path)
}

fn has_prefix_marks(path: &Path) -> bool {
    let has_bin = path.join("bin").is_dir() || path.join("Scripts").is_dir();
    PREFIX_MARKERS
        .iter()
        .any(|marker| (has_bin || marker.starts_with("toolchains/")) && exists_glob(path, marker))
}

fn exists_glob(base: &Path, rel: &str) -> bool {
    let Some((head, tail)) = rel.split_once('*') else {
        return base.join(rel).exists();
    };
    let (dir_rel, name_prefix) = head.rsplit_once('/').unwrap_or(("", head));
    let Ok(entries) = std::fs::read_dir(base.join(dir_rel)) else {
        return false;
    };
    entries.take(MAX_ENTRIES).flatten().any(|e| {
        e.file_name()
            .to_str()
            .is_some_and(|n| n.starts_with(name_prefix))
            && (tail.is_empty() || e.path().join(tail.trim_start_matches('/')).exists())
    })
}

fn holds_programs(path: &Path) -> bool {
    let is_bin_dir = path
        .file_name()
        .and_then(OsStr::to_str)
        .is_some_and(|n| matches!(n, "bin" | "sbin" | "Scripts"));
    let mut dirs = vec![path.join("bin"), path.join("Scripts")];
    if is_bin_dir {
        dirs.push(path.to_path_buf());
    }
    dirs.iter().any(|dir| holds_a_runtime_program(dir))
}

fn holds_a_runtime_program(dir: &Path) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    entries
        .take(MAX_ENTRIES)
        .flatten()
        .any(|e| names_a_runtime_program(&e.file_name()) && is_executable_file(&e.path()))
}

fn names_a_runtime_program(name: &OsStr) -> bool {
    let Some(name) = name.to_str() else {
        return false;
    };
    let stem = name.split('.').next().unwrap_or(name);
    let stem = stem.trim_end_matches(|c: char| c.is_ascii_digit() || c == '-');
    RUNTIME_PROGRAMS.contains(&stem)
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

#[cfg(test)]
#[cfg(unix)]
mod tests;
