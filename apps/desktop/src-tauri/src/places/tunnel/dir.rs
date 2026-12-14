//! The folder a forward's socket lives in: new for each forward, made here with no access for anyone else, and removed with it.
//! Only this user can put a socket in it, so what answers at that path is the `ssh` this app started.

use std::path::PathBuf;

/// A fresh private folder, and the socket's path in it.
pub struct PrivateDir(PathBuf);

impl PrivateDir {
    /// Make it under the system's temporary folder, with a name nobody can guess, failing if the name is taken.
    #[allow(clippy::missing_errors_doc)] // the folder could not be made, or is not private
    pub fn new() -> std::io::Result<Self> {
        let mut random = [0_u8; 8];
        getrandom::fill(&mut random).map_err(|e| std::io::Error::other(e.to_string()))?;
        let path = std::env::temp_dir().join(format!("boopis-{}", hex::encode(random)));
        let mut made = std::fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut made, 0o700);
        made.create(&path)?;
        let dir = Self(path);
        let meta = std::fs::symlink_metadata(&dir.0)?;
        #[cfg(unix)]
        #[allow(clippy::verbose_bit_mask)]
        let private = std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & 0o077 == 0;
        #[cfg(not(unix))]
        let private = true;
        if !meta.is_dir() || !private {
            return Err(std::io::Error::other("the folder is not private"));
        }
        Ok(dir)
    }

    /// Where the forward's socket is.
    #[must_use]
    pub fn socket(&self) -> PathBuf {
        self.0.join("gw.sock")
    }
}

impl Drop for PrivateDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
