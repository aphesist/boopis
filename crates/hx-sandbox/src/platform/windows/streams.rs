use std::io::{Read, Write};
use std::os::windows::io::OwnedHandle;

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::platform::{BoxRead, BoxWrite};

const BUFFER: usize = 64 * 1024;

// HAZARD: anonymous pipes have no overlapped I/O, so each one needs a thread of its own.
pub(super) fn reader(pipe: OwnedHandle) -> BoxRead {
    let (mut tx, rx) = tokio::io::duplex(BUFFER);
    let runtime = tokio::runtime::Handle::current();
    std::thread::spawn(move || {
        let mut file = std::fs::File::from(pipe);
        let mut buf = vec![0u8; 16 * 1024];
        loop {
            match file.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if runtime.block_on(tx.write_all(&buf[..n])).is_err() {
                        break;
                    }
                }
            }
        }
    });
    Box::new(rx)
}

pub(super) fn writer(pipe: OwnedHandle) -> BoxWrite {
    let (tx, mut rx) = tokio::io::duplex(BUFFER);
    let runtime = tokio::runtime::Handle::current();
    std::thread::spawn(move || {
        let mut file = std::fs::File::from(pipe);
        let mut buf = vec![0u8; 16 * 1024];
        loop {
            match runtime.block_on(rx.read(&mut buf)) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if file.write_all(&buf[..n]).is_err() {
                        break;
                    }
                }
            }
        }
    });
    Box::new(tx)
}
