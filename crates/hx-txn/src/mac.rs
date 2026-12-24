use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::error::{Error, Result};
use crate::journal::create_private;

pub const KEY_FILE: &str = ".hx-journal-key";

pub const TAG_FILE: &str = "manifest.mac";

const KEY_LEN: usize = 32;
const BLOCK: usize = 64;

#[derive(Clone)]
pub struct Key([u8; KEY_LEN]);

impl std::fmt::Debug for Key {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Key(<redacted>)")
    }
}

#[must_use]
pub fn key_path(journal_dir: &Path) -> PathBuf {
    let parent = journal_dir
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    parent.join(KEY_FILE)
}

fn unusable(path: &Path, why: &str) -> Error {
    Error::io(
        format!("the journal key {}", path.display()),
        io::Error::new(io::ErrorKind::InvalidData, why.to_owned()),
    )
}

fn is_private_file(path: &Path) -> Result<bool> {
    let md = match fs::symlink_metadata(path) {
        Ok(md) => md,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(Error::io("reading the journal key", e)),
    };
    if !md.is_file() {
        return Err(unusable(path, "not a regular file"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        if md.permissions().mode() & 0o077 != 0 {
            return Err(unusable(path, "readable by others"));
        }
        if md.uid() != rustix::process::geteuid().as_raw() {
            return Err(unusable(path, "owned by another user"));
        }
    }
    Ok(true)
}

fn key_bytes(file: &fs::File) -> Result<Vec<u8>> {
    let mut bytes = Vec::with_capacity(KEY_LEN);
    file.take(KEY_LEN as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| Error::io("reading the journal key", e))?;
    Ok(bytes)
}

fn whole_key(path: &Path, bytes: Vec<u8>) -> Result<Key> {
    bytes
        .try_into()
        .map(Key)
        .map_err(|_| unusable(path, "not 32 bytes"))
}

fn read_key(path: &Path) -> Result<Option<Key>> {
    if !is_private_file(path)? {
        return Ok(None);
    }
    let file = fs::File::open(path).map_err(|e| Error::io("reading the journal key", e))?;
    whole_key(path, key_bytes(&file)?).map(Some)
}

pub fn load(journal_dir: &Path) -> Result<Option<Key>> {
    read_key(&key_path(journal_dir))
}

pub fn load_or_create(journal_dir: &Path) -> Result<Key> {
    let path = key_path(journal_dir);
    if let Ok(Some(key)) = read_key(&path) {
        return Ok(key);
    }
    match create_private(&path) {
        Ok(_) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(Error::io("creating the journal key", e)),
    }
    if !is_private_file(&path)? {
        return Err(unusable(&path, "vanished"));
    }
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .open(&path)
        .map_err(|e| Error::io("opening the journal key", e))?;
    file.lock()
        .map_err(|e| Error::io("locking the journal key", e))?;
    let found = key_bytes(&file)?;
    if !found.is_empty() {
        return whole_key(&path, found);
    }
    let mut bytes = [0u8; KEY_LEN];
    getrandom::fill(&mut bytes)
        .map_err(|e| Error::io("drawing a journal key", io::Error::other(e.to_string())))?;
    file.write_all(&bytes)
        .and_then(|()| file.sync_all())
        .map_err(|e| Error::io("writing the journal key", e))?;
    Ok(Key(bytes))
}

fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut block = [0u8; BLOCK];
    if key.len() > BLOCK {
        block[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let pad = |byte: u8| block.map(|b| b ^ byte);
    let inner = Sha256::new()
        .chain_update(pad(0x36))
        .chain_update(message)
        .finalize();
    Sha256::new()
        .chain_update(pad(0x5c))
        .chain_update(inner)
        .finalize()
        .into()
}

#[must_use]
pub fn tag(key: &Key, id: &str, manifest: &[u8]) -> String {
    let mut message = Vec::with_capacity(manifest.len() + id.len() + 32);
    message.extend_from_slice(b"hx-txn journal v1\0");
    message.extend_from_slice(id.as_bytes());
    message.push(0);
    message.extend_from_slice(manifest);
    hex::encode(hmac_sha256(&key.0, &message))
}

#[must_use]
pub fn verify(key: &Key, id: &str, manifest: &[u8], claimed: &str) -> bool {
    let expected = tag(key, id, manifest);
    let (a, b) = (expected.as_bytes(), claimed.trim().as_bytes());
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_matches_rfc_4231() {
        assert_eq!(
            hex::encode(hmac_sha256(b"Jefe", b"what do ya want for nothing?")),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        assert_eq!(
            hex::encode(hmac_sha256(
                &[0xaa; 131],
                b"Test Using Larger Than Block-Size Key - Hash Key First"
            )),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    #[test]
    fn a_tag_binds_the_id_and_the_manifest() {
        let key = Key([7; KEY_LEN]);
        let t = tag(&key, "id-1", b"{}");
        assert!(verify(&key, "id-1", b"{}", &t));
        assert!(verify(&key, "id-1", b"{}", &format!("{t}\n")));
        assert!(!verify(&key, "id-2", b"{}", &t));
        assert!(!verify(&key, "id-1", b"{ }", &t));
        assert!(!verify(&Key([8; KEY_LEN]), "id-1", b"{}", &t));
        assert!(!verify(&key, "id-1", b"{}", ""));
        assert!(!verify(&key, "id-1", b"{}", &t[..t.len() - 1]));
    }

    #[test]
    fn the_key_is_created_once_private_and_found_beside_the_journal_dir() {
        let t = tempfile::tempdir().unwrap();
        let jd = t.path().join("journals").join("session");
        fs::create_dir_all(&jd).unwrap();
        assert!(load(&jd).unwrap().is_none());
        let a = load_or_create(&jd).unwrap();
        let b = load_or_create(&jd).unwrap();
        assert_eq!(a.0, b.0);
        assert_eq!(load(&jd).unwrap().unwrap().0, a.0);
        let other = t.path().join("journals").join("other");
        assert_eq!(load(&other).unwrap().unwrap().0, a.0);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(key_path(&jd)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_key_that_is_not_private_or_not_32_bytes_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let t = tempfile::tempdir().unwrap();
        let jd = t.path().join("journals").join("s");
        fs::create_dir_all(&jd).unwrap();
        let path = key_path(&jd);
        fs::write(&path, [1u8; KEY_LEN]).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(load(&jd).is_err(), "readable by others");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        assert!(load(&jd).unwrap().is_some());
        fs::write(&path, [1u8; 5]).unwrap();
        assert!(load(&jd).is_err(), "wrong size");
        fs::remove_file(&path).unwrap();
        std::os::unix::fs::symlink("elsewhere", &path).unwrap();
        assert!(load(&jd).is_err(), "a symlink is not a key");
    }

    #[test]
    fn first_transactions_started_together_share_one_key() {
        for round in 0..200 {
            let t = tempfile::tempdir().unwrap();
            let jd = t.path().join("journals").join("s");
            fs::create_dir_all(&jd).unwrap();
            let gate = std::sync::Barrier::new(8);
            let keys: Vec<Result<Key>> = std::thread::scope(|s| {
                let started: Vec<_> = (0..8)
                    .map(|_| {
                        s.spawn(|| {
                            gate.wait();
                            load_or_create(&jd)
                        })
                    })
                    .collect();
                started.into_iter().map(|h| h.join().unwrap()).collect()
            });
            let stored = load(&jd).unwrap().unwrap();
            for key in keys {
                let key = key.unwrap_or_else(|e| panic!("round {round}: {e}"));
                assert_eq!(key.0, stored.0, "round {round}");
            }
        }
    }

    #[test]
    fn a_key_file_left_empty_by_a_stopped_creation_is_filled() {
        let t = tempfile::tempdir().unwrap();
        let jd = t.path().join("journals").join("s");
        fs::create_dir_all(&jd).unwrap();
        create_private(&key_path(&jd)).unwrap();
        assert!(load(&jd).is_err(), "no key yet");
        let key = load_or_create(&jd).unwrap();
        assert_eq!(load(&jd).unwrap().unwrap().0, key.0);
    }
}
