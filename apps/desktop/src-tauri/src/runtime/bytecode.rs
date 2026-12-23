use std::io;
use std::path::{Component, Path, PathBuf};

const DIR: &str = "bytecode";

fn under(pycache: &Path, root: &Path) -> PathBuf {
    root.components()
        .filter(|c| matches!(c, Component::Normal(_)))
        .fold(pycache.to_path_buf(), |at, part| at.join(part))
}

pub(crate) fn place(root: &Path, pycache: &Path) {
    let from = root.join(DIR);
    if !from.is_dir() {
        return;
    }
    let to = under(pycache, root);
    let moved = || -> io::Result<()> {
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if to.exists() {
            std::fs::remove_dir_all(&to)?;
        }
        std::fs::rename(&from, &to)
    };
    if let Err(e) = moved() {
        tracing::warn!(error = %e, to = %to.display(), "the engine's compiled files could not be put in place; it compiles them itself");
    }
}

pub(crate) fn forget(root: &Path, pycache: &Path) {
    let at = under(pycache, root);
    if at.exists()
        && let Err(e) = std::fs::remove_dir_all(&at)
    {
        tracing::warn!(error = %e, at = %at.display(), "an older engine's compiled files were left behind");
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{bundle, tar_zst};
    use super::super::{Outcome, Plan};
    use super::*;

    #[test]
    fn the_carried_bytecode_goes_where_python_looks_for_it_and_leaves_with_its_runtime() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tar_zst(&[
            ("bin/hermes", b"#!/bin/sh\n", 0o755),
            ("tools/python-3.14.9-linux-x64/bin/python3", b"py", 0o755),
            (
                "bytecode/hermes-agent/main.cpython-314.pyc",
                b"compiled",
                0o644,
            ),
        ]);
        let plan = Plan {
            runtime: bundle(&tmp.path().join("res"), "0.23.2", &archive, None),
            data_dir: tmp.path().join("app"),
        };
        let pycache = plan.bundled().pycache;
        let (layout, outcome) = plan
            .runtime
            .install(&plan.runtimes_dir(), &mut |_| {})
            .unwrap();
        assert_eq!(outcome, Outcome::Unpacked);
        place(&layout.root, &pycache);
        let looked_for = PathBuf::from(format!(
            "{}{}/hermes-agent/main.cpython-314.pyc",
            pycache.display(),
            layout.root.display()
        ));
        assert_eq!(std::fs::read(&looked_for).unwrap(), b"compiled");
        assert!(!layout.root.join(DIR).exists());
        place(&layout.root, &pycache);
        assert!(looked_for.is_file(), "a second run leaves it");
        std::fs::write(looked_for.with_file_name("late.cpython-314.pyc"), "x").unwrap();
        forget(&layout.root, &pycache);
        assert!(!under(&pycache, &layout.root).exists() && pycache.is_dir());
    }

    #[test]
    fn a_runtime_without_bytecode_and_a_cache_that_cannot_be_written_change_nothing() {
        let tmp = tempfile::tempdir().unwrap();
        let (root, cache) = (tmp.path().join("rt"), tmp.path().join("pycache"));
        std::fs::create_dir_all(&root).unwrap();
        place(&root, &cache);
        assert!(!cache.exists());
        std::fs::create_dir_all(root.join(DIR)).unwrap();
        std::fs::write(&cache, "a file in the way").unwrap();
        place(&root, &cache);
        assert!(root.join(DIR).is_dir());
    }
}
