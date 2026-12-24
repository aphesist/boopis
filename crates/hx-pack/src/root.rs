use std::io;
use std::path::{Path, PathBuf};

use cap_std::ambient_authority;
use cap_std::fs::{Dir, File};
use hx_txn::paths::{self, Kind, PathError, RelPath};

use crate::error::{Error, Result};

#[derive(Debug)]
pub struct Root {
    dir: Dir,
    path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Target {
    pub rel: String,
    pub kind: Kind,
}

impl Target {
    pub(crate) fn is_dir(&self) -> bool {
        self.kind == Kind::Dir
    }

    pub(crate) fn is_file(&self) -> bool {
        self.kind == Kind::File
    }
}

impl Root {
    pub fn open(path: &str) -> Result<Self> {
        if path.is_empty() || path.contains('\0') {
            return Err(Error::InvalidRoot(path.to_owned()));
        }
        let canonical = Path::new(path)
            .canonicalize()
            .map_err(|_| Error::InvalidRoot(path.to_owned()))?;
        let dir = Dir::open_ambient_dir(&canonical, ambient_authority())
            .map_err(|_| Error::InvalidRoot(path.to_owned()))?;
        Ok(Self {
            dir,
            path: canonical,
        })
    }

    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn target(&self, raw: &str) -> Result<Target> {
        let rel = match RelPath::parse(raw) {
            Ok(rel) => rel,
            Err(PathError::Empty) => return Ok(Self::root_target()),
            Err(e) => return Err(map_path_error(raw, e)),
        };
        let resolved = match paths::resolve(&self.dir, &rel, true) {
            Ok(r) => r,
            Err(PathError::Empty) => return Ok(Self::root_target()),
            Err(e) => return Err(map_path_error(raw, e)),
        };
        if !resolved.exists() {
            return Err(Error::NotFound(raw.to_owned()));
        }
        Ok(Target {
            rel: resolved.to_wire(),
            kind: resolved.kind.unwrap_or(Kind::Other),
        })
    }

    fn root_target() -> Target {
        Target {
            rel: String::new(),
            kind: Kind::Dir,
        }
    }

    pub(crate) fn target_if_exists(&self, raw: &str) -> Result<Option<Target>> {
        match self.target(raw) {
            Ok(t) => Ok(Some(t)),
            Err(Error::NotFound(_)) => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub(crate) fn open_file(&self, rel: &str) -> Result<File> {
        self.dir.open(rel).map_err(|e| map_open_error(rel, e))
    }

    pub(crate) fn modified(&self, rel: &str) -> Option<std::time::SystemTime> {
        let md = if rel.is_empty() {
            self.dir.dir_metadata()
        } else {
            self.dir.symlink_metadata(rel)
        };
        md.ok()?
            .modified()
            .ok()
            .map(cap_std::time::SystemTime::into_std)
    }

    pub(crate) fn abs(&self, rel: &str) -> PathBuf {
        if rel.is_empty() {
            self.path.clone()
        } else {
            self.path.join(rel)
        }
    }
}

fn map_path_error(raw: &str, e: PathError) -> Error {
    match e {
        PathError::SymlinkLoop => Error::InvalidRequest(format!("too many symlinks in {raw:?}")),
        PathError::NotADirectory(p) => Error::NotFound(p),
        PathError::Io { path, message } => Error::Io {
            path,
            source: io::Error::other(message),
        },
        _ => Error::PathEscape(raw.escape_debug().to_string()),
    }
}

fn map_open_error(rel: &str, e: io::Error) -> Error {
    match e.kind() {
        io::ErrorKind::PermissionDenied if e.raw_os_error().is_none() => {
            Error::PathEscape(rel.to_owned())
        }
        _ => Error::from_io(rel, e),
    }
}

pub(crate) fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or("")
}

pub(crate) fn extension(path: &str) -> Option<&str> {
    let (stem, ext) = file_name(path).rsplit_once('.')?;
    (!stem.is_empty() && !ext.is_empty()).then_some(ext)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn root_requires_an_existing_directory() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Root::open(dir.path().to_str().unwrap()).is_ok());
        assert_eq!(Root::open("").unwrap_err().code(), "hx.pack.invalid_root");
        let file = dir.path().join("f");
        std::fs::write(&file, "x").unwrap();
        assert_eq!(
            Root::open(file.to_str().unwrap()).unwrap_err().code(),
            "hx.pack.invalid_root"
        );
        assert_eq!(
            Root::open("/no/such/dir").unwrap_err().code(),
            "hx.pack.invalid_root"
        );
    }

    #[test]
    fn targets_are_canonical_and_confined() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("real")).unwrap();
        std::fs::write(dir.path().join("real/a.txt"), "x").unwrap();
        std::os::unix::fs::symlink("real", dir.path().join("alias")).unwrap();
        std::os::unix::fs::symlink(".", dir.path().join("self")).unwrap();
        let root = Root::open(dir.path().to_str().unwrap()).unwrap();
        let t = root.target("./alias//a.txt").unwrap();
        assert_eq!(t.rel, "real/a.txt");
        assert!(t.is_file() && !t.is_dir());
        for raw in ["", ".", "./", "self"] {
            let t = root.target(raw).unwrap();
            assert!(t.rel.is_empty() && t.is_dir(), "{raw:?}");
        }
        assert_eq!(root.target("nope").unwrap_err().code(), "hx.pack.not_found");
        assert!(root.target_if_exists("nope").unwrap().is_none());
        for bad in ["/etc/passwd", "../x", "a/..", "a\0b", "\\\\h\\s"] {
            assert_eq!(
                root.target(bad).unwrap_err().code(),
                "hx.pack.path_escape",
                "{bad:?}"
            );
        }
    }

    #[test]
    fn an_open_cannot_leave_the_root_whatever_path_it_is_given() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("outside.txt"), "x").unwrap();
        std::fs::create_dir(dir.path().join("in")).unwrap();
        let root = Root::open(dir.path().join("in").to_str().unwrap()).unwrap();
        for rel in ["../outside.txt", "/etc/passwd"] {
            let err = root.open_file(rel).unwrap_err();
            assert_eq!(err.code(), "hx.pack.path_escape", "{rel}");
        }
    }

    #[test]
    fn name_and_extension() {
        assert_eq!(
            (file_name("src/lib.rs"), extension("src/lib.rs")),
            ("lib.rs", Some("rs"))
        );
        assert_eq!(extension(".env"), None);
        assert_eq!(extension("a/Makefile"), None);
        assert_eq!(extension("a.tar.gz"), Some("gz"));
    }
}
