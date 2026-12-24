use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde_json::Value;
use sha2::{Digest, Sha256};

use super::install::changed;
use super::service::{Store, blocking, lock};
use super::types::{Pin, Scan, Scope, StoreItem};
use crate::config::StoreLimits;
use crate::error::{Error, Result};

#[derive(Debug, Clone)]
pub(super) struct PlanMeta {
    pub(super) plan_hash: String,
    pub(super) plugin_hash: Option<String>,
    pub(super) scope: Scope,
}

#[derive(Debug, Clone)]
pub(super) struct Meta {
    pub(super) item: StoreItem,
    pub(super) raw: Value,
    pub(super) pinned: Pin,
    pub(super) bot: String,
    pub(super) route: String,
    pub(super) tree_sha256: Option<String>,
    pub(super) copy: Option<CopyDigest>,
    pub(super) scan: Scan,
    pub(super) bytes: u64,
    pub(super) engine: Option<Value>,
    pub(super) plan: Option<PlanMeta>,
}

pub(super) type Reviews = BTreeMap<String, (Instant, Meta)>;

pub(super) type CopyDigest = [u8; 32];

#[derive(PartialEq, Eq)]
enum Part {
    Folder,
    File { program: bool, bytes: Vec<u8> },
    Link(PathBuf),
    Special,
}

pub(super) struct StagedCopy(BTreeMap<PathBuf, Part>);

fn gone() -> Error {
    Error::Store(
        "hx.store.stage_missing",
        "the downloaded copy is gone".into(),
    )
}

fn part_of(path: &Path, most: u64) -> std::io::Result<Part> {
    let kind = fs::symlink_metadata(path)?;
    if kind.is_symlink() {
        return Ok(Part::Link(fs::read_link(path)?));
    }
    if kind.is_dir() {
        return Ok(Part::Folder);
    }
    if !kind.is_file() {
        return Ok(Part::Special);
    }
    let mut how = OpenOptions::new();
    how.read(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut how, libc::O_NOFOLLOW | libc::O_NONBLOCK);
    let file = how.open(path)?;
    let opened = file.metadata()?;
    if !opened.is_file() {
        return Ok(Part::Special);
    }
    let mut bytes = Vec::new();
    file.take(most + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > most {
        return Err(std::io::ErrorKind::FileTooLarge.into());
    }
    #[cfg(unix)]
    let program = std::os::unix::fs::PermissionsExt::mode(&opened.permissions()) & 0o111 != 0;
    #[cfg(not(unix))]
    let program = false;
    Ok(Part::File { program, bytes })
}

impl StagedCopy {
    pub(super) fn read(root: &Path, limits: &StoreLimits) -> std::io::Result<Self> {
        if !fs::symlink_metadata(root)?.is_dir() {
            return Err(std::io::ErrorKind::NotADirectory.into());
        }
        let mut parts = BTreeMap::new();
        let mut folders = vec![PathBuf::new()];
        let (mut entries, mut left) = (0, limits.max_archive_bytes);
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(root.join(&folder))? {
                entries += 1;
                let path = folder.join(entry?.file_name());
                if entries > 2 * limits.max_entries || path.components().count() > limits.max_depth
                {
                    return Err(std::io::ErrorKind::FileTooLarge.into());
                }
                let part = part_of(&root.join(&path), left.min(limits.max_file_bytes))?;
                match &part {
                    Part::Folder => folders.push(path.clone()),
                    Part::File { bytes, .. } => left -= bytes.len() as u64,
                    Part::Link(_) | Part::Special => {}
                }
                parts.insert(path, part);
            }
        }
        Ok(Self(parts))
    }

    pub(super) fn digest(&self) -> CopyDigest {
        let mut all = Sha256::new();
        let mut add = |bytes: &[u8]| {
            all.update((bytes.len() as u64).to_le_bytes());
            all.update(bytes);
        };
        for (path, part) in &self.0 {
            add(path.as_os_str().as_encoded_bytes());
            match part {
                Part::Folder => add(b"folder"),
                Part::File { program, bytes } => {
                    add(if *program { b"program" } else { b"file" });
                    add(bytes);
                }
                Part::Link(to) => {
                    add(b"link");
                    add(to.as_os_str().as_encoded_bytes());
                }
                Part::Special => add(b"special"),
            }
        }
        all.finalize().into()
    }

    pub(super) fn file(&self, path: &str) -> Option<&[u8]> {
        match self.0.get(Path::new(path))? {
            Part::File { bytes, .. } => Some(bytes),
            _ => None,
        }
    }

    pub(super) fn write_to(&self, to: &Path) -> Result<()> {
        let io = |e: std::io::Error| Error::Io(e.to_string());
        if fs::symlink_metadata(to).is_ok() {
            fs::remove_dir_all(to).map_err(io)?;
        }
        if let Some(over) = to.parent() {
            fs::create_dir_all(over).map_err(io)?;
        }
        fs::create_dir(to).map_err(io)?;
        for (path, part) in &self.0 {
            if path.iter().any(|name| name == ".git") {
                continue;
            }
            let at = to.join(path);
            match part {
                Part::Folder => fs::create_dir(&at).map_err(io)?,
                Part::File { program, bytes } => {
                    let mut how = OpenOptions::new();
                    how.write(true).create_new(true);
                    #[cfg(unix)]
                    std::os::unix::fs::OpenOptionsExt::mode(
                        &mut how,
                        if *program { 0o755 } else { 0o644 },
                    );
                    #[cfg(not(unix))]
                    let _ = program;
                    let mut file = how.open(&at).map_err(io)?;
                    file.write_all(bytes).map_err(io)?;
                }
                Part::Link(_) | Part::Special => return Err(changed()),
            }
        }
        Ok(())
    }
}

impl Store {
    pub(super) fn keep_review(&self, id: &str, m: Meta) {
        let mut all = lock(&self.reviews);
        let old: Vec<String> = all
            .iter()
            .filter(|(_, (at, _))| at.elapsed() > self.limits.store.stage_ttl)
            .map(|(id, _)| id.clone())
            .collect();
        for id in old {
            all.remove(&id);
            self.staging.remove(&id);
        }
        all.insert(id.to_owned(), (Instant::now(), m));
    }

    pub(super) fn keep_plan(&self, id: &str, plan: PlanMeta) {
        if let Some((_, m)) = lock(&self.reviews).get_mut(id) {
            m.plan = Some(plan);
        }
    }

    pub(super) fn review_of(&self, id: &str) -> Result<Meta> {
        let known = lock(&self.reviews).get(id).map(|(_, m)| m.clone());
        if known.is_none() {
            self.staging.remove(id);
        }
        known.ok_or_else(gone)
    }

    pub(super) fn discard(&self, id: &str) {
        lock(&self.reviews).remove(id);
        self.staging.remove(id);
    }

    pub(super) async fn staged_copy(&self, tree: &Path) -> Result<StagedCopy> {
        let (tree, limits) = (tree.to_owned(), self.limits.store.clone());
        blocking(move || {
            StagedCopy::read(&tree, &limits).map_err(|e| {
                tracing::warn!(error = %e, "a staged copy cannot be read whole");
                gone()
            })
        })
        .await
    }

    pub(super) async fn unchanged_copy(&self, id: &str, m: &Meta) -> Result<Option<StagedCopy>> {
        let Some(was) = m.copy else {
            return Ok(None);
        };
        let now = match self.tree(id) {
            Ok(tree) => self.staged_copy(&tree).await,
            Err(e) => Err(e),
        };
        let same = now.and_then(|c| {
            if c.digest() == was {
                Ok(c)
            } else {
                Err(changed())
            }
        });
        if same.is_err() {
            self.discard(id);
        }
        same.map(Some)
    }
}
