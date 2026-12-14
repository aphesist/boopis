//! The plugin the app carries, as the tar the script unpacks: the same files `setup::install` copies (no caches, tests or
//! bytecode, no links), in sorted order with nothing of this computer in the headers, so the same plugin is the same bytes.

use std::path::Path;

use crate::setup::install::kept;

fn collect(dir: &Path, rel: &str, out: &mut Vec<(String, bool)>) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let path = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        match kept(&name, entry.file_type()?) {
            Some(true) => {
                out.push((path.clone(), true));
                collect(&entry.path(), &path, out)?;
            }
            Some(false) => out.push((path, false)),
            None => {}
        }
    }
    Ok(())
}

/// The plugin at `dir` as a tar, entries relative to it.
#[allow(clippy::missing_errors_doc)] // the I/O error of a file that cannot be read
pub fn tar_of(dir: &Path) -> std::io::Result<Vec<u8>> {
    let mut entries = Vec::new();
    collect(dir, "", &mut entries)?;
    entries.sort();
    let mut tar = tar::Builder::new(Vec::new());
    for (rel, is_dir) in &entries {
        let mut header = tar::Header::new_gnu();
        header.set_mtime(0);
        header.set_uid(0);
        header.set_gid(0);
        if *is_dir {
            header.set_entry_type(tar::EntryType::Directory);
            header.set_mode(0o755);
            header.set_size(0);
            tar.append_data(&mut header, rel, std::io::empty())?;
        } else {
            let bytes = std::fs::read(dir.join(rel))?;
            header.set_entry_type(tar::EntryType::Regular);
            header.set_mode(0o644);
            header.set_size(bytes.len() as u64);
            tar.append_data(&mut header, rel, bytes.as_slice())?;
        }
    }
    tar.into_inner()
}
