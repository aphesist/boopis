use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io;
use std::path::{Component, Path};

use cap_std::fs::{Dir, Metadata};

#[derive(Debug)]
pub struct Parent {
    pub dir: Dir,
    pub name: OsString,
}

fn invalid(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, what.to_owned())
}

fn normal_components(rel: &Path) -> io::Result<Vec<&OsStr>> {
    rel.components()
        .map(|c| match c {
            Component::Normal(s) => Ok(s),
            Component::CurDir => Err(invalid("a `.` segment in a workspace path")),
            _ => Err(invalid("not a plain workspace-relative path")),
        })
        .collect()
}

#[cfg(unix)]
fn open_dir_nofollow(parent: &Dir, name: &OsStr) -> io::Result<Dir> {
    use rustix::fs::{Mode, OFlags, openat};
    let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let fd = openat(parent, name, flags, Mode::empty())?;
    Ok(Dir::from_std_file(File::from(fd)))
}

#[cfg(not(unix))]
fn open_dir_nofollow(parent: &Dir, name: &OsStr) -> io::Result<Dir> {
    // HAZARD: Windows opens by path here, so a link swapped in after this check is still followed.
    if parent.symlink_metadata(name)?.file_type().is_symlink() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "a symlink in the path",
        ));
    }
    parent.open_dir(name)
}

fn reopen(root: &Dir) -> io::Result<Dir> {
    #[cfg(unix)]
    {
        open_dir_nofollow(root, OsStr::new("."))
    }
    #[cfg(not(unix))]
    {
        root.try_clone()
    }
}

pub fn open_dir(root: &Dir, rel: &Path) -> io::Result<Dir> {
    let mut dir = reopen(root)?;
    for name in normal_components(rel)? {
        dir = open_dir_nofollow(&dir, name)?;
    }
    Ok(dir)
}

pub fn create_dir_all(root: &Dir, rel: &Path) -> io::Result<Dir> {
    let mut dir = reopen(root)?;
    for name in normal_components(rel)? {
        dir = match open_dir_nofollow(&dir, name) {
            Ok(d) => d,
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                match dir.create_dir(name) {
                    Ok(()) => {}
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
                    Err(e) => return Err(e),
                }
                open_dir_nofollow(&dir, name)?
            }
            Err(e) => return Err(e),
        };
    }
    Ok(dir)
}

impl Parent {
    pub fn open(root: &Dir, rel: &Path) -> io::Result<Self> {
        let name = rel
            .file_name()
            .ok_or_else(|| invalid("the path has no file name"))?
            .to_owned();
        let dir = open_dir(root, rel.parent().unwrap_or_else(|| Path::new("")))?;
        Ok(Self { dir, name })
    }

    pub fn create(root: &Dir, rel: &Path) -> io::Result<Self> {
        let name = rel
            .file_name()
            .ok_or_else(|| invalid("the path has no file name"))?
            .to_owned();
        let dir = create_dir_all(root, rel.parent().unwrap_or_else(|| Path::new("")))?;
        Ok(Self { dir, name })
    }

    pub fn open_regular(&self) -> io::Result<(cap_std::fs::File, Metadata)> {
        let file = self.open_file_nofollow()?;
        let file = cap_std::fs::File::from_std(file);
        let md = file.metadata()?;
        if !md.is_file() {
            return Err(invalid("not a regular file"));
        }
        Ok((file, md))
    }

    #[cfg(unix)]
    fn open_file_nofollow(&self) -> io::Result<File> {
        use rustix::fs::{Mode, OFlags, openat};
        let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
        Ok(File::from(openat(
            &self.dir,
            &self.name,
            flags,
            Mode::empty(),
        )?))
    }

    #[cfg(not(unix))]
    fn open_file_nofollow(&self) -> io::Result<File> {
        if !self.dir.symlink_metadata(&self.name)?.is_file() {
            return Err(invalid("not a regular file"));
        }
        Ok(self.dir.open(&self.name)?.into_std())
    }
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::*;
    use cap_std::ambient_authority;
    use std::os::unix::fs::symlink;

    fn open(p: &Path) -> Dir {
        Dir::open_ambient_dir(p, ambient_authority()).unwrap()
    }

    #[test]
    fn a_symlinked_directory_is_refused_even_inside_the_root() {
        let t = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(t.path().join("real")).unwrap();
        symlink("real", t.path().join("alias")).unwrap();
        let root = open(t.path());
        assert!(open_dir(&root, Path::new("real")).is_ok());
        assert!(open_dir(&root, Path::new("alias")).is_err());
        assert!(Parent::open(&root, Path::new("alias/x")).is_err());
        assert!(Parent::create(&root, Path::new("alias/deeper/x")).is_err());
        assert!(!t.path().join("real/deeper").exists());
    }

    #[test]
    fn a_symlinked_file_and_a_fifo_are_refused_without_blocking() {
        use rustix::fs::{CWD, FileType, Mode, mknodat};
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("f"), "x").unwrap();
        symlink("f", t.path().join("link")).unwrap();
        mknodat(
            CWD,
            t.path().join("fifo"),
            FileType::Fifo,
            Mode::RUSR | Mode::WUSR,
            0,
        )
        .unwrap();
        let root = open(t.path());
        assert!(
            Parent::open(&root, Path::new("f"))
                .unwrap()
                .open_regular()
                .is_ok()
        );
        assert!(
            Parent::open(&root, Path::new("link"))
                .unwrap()
                .open_regular()
                .is_err()
        );
        let err = Parent::open(&root, Path::new("fifo"))
            .unwrap()
            .open_regular()
            .unwrap_err();
        assert_eq!(err.kind(), io::ErrorKind::InvalidInput);
    }

    #[test]
    fn create_makes_missing_directories_and_dots_are_refused() {
        let t = tempfile::tempdir().unwrap();
        let root = open(t.path());
        let p = Parent::create(&root, Path::new("a/b/c.txt")).unwrap();
        assert_eq!(p.name, "c.txt");
        assert!(t.path().join("a/b").is_dir());
        assert!(Parent::open(&root, Path::new("a/../x")).is_err());
        assert!(Parent::open(&root, Path::new("/abs/x")).is_err());
        assert!(Parent::open(&root, Path::new("")).is_err());
    }
}
