use std::cell::RefCell;
use std::io::{BufRead, BufReader, Read, Write};
use std::rc::Rc;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;

use serde_json::{Value, json};

use crate::engine::Engine;
use crate::{Error, RuntimeConfig};

const MAX_FRAME_BYTES: usize = 64 * 1024 * 1024;

type Out = Rc<RefCell<Box<dyn Write>>>;

fn send(out: &Out, frame: &Value) -> bool {
    let mut w = out.borrow_mut();
    let mut line = frame.to_string();
    line.push('\n');
    w.write_all(line.as_bytes())
        .and_then(|()| w.flush())
        .is_ok()
}

#[cfg(unix)]
fn unix_connect() -> String {
    match std::os::unix::net::UnixStream::connect("/run/user/0/bus") {
        Ok(_) => "allowed".to_owned(),
        Err(e) => format!("denied: {e}"),
    }
}

#[cfg(not(unix))]
fn unix_connect() -> String {
    "not applicable".to_owned()
}

#[must_use]
pub fn reach() -> Value {
    fn outcome<T, E: std::fmt::Display>(r: Result<T, E>) -> String {
        match r {
            Ok(_) => "allowed".to_owned(),
            Err(e) => format!("denied: {e}"),
        }
    }
    let exe = std::env::current_exe().ok();
    json!({
        "pid": std::process::id(),
        "files": {
            "read_etc_passwd": outcome(std::fs::read_to_string("/etc/passwd")),
            "list_root": outcome(std::fs::read_dir("/").map(Iterator::count)),
            "list_home": outcome(std::fs::read_dir(std::env::var("HOME").unwrap_or_else(|_| "/root".into())).map(Iterator::count)),
            "create_in_tmp": outcome(std::fs::File::create("/tmp/hx-mods-reach-probe")),
            "create_in_cwd": outcome(std::fs::File::create("hx-mods-reach-probe")),
        },
        "network": {
            "tcp_connect_loopback": outcome(std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], 9)), Duration::from_millis(500))),
            "tcp_connect_external": outcome(std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([203, 0, 113, 1], 80)), Duration::from_millis(500))),
            "udp_bind": outcome(std::net::UdpSocket::bind("127.0.0.1:0")),
            "unix_connect": unix_connect(),
        },
        "processes": {
            "spawn_true": outcome(std::process::Command::new("/bin/true").spawn().map(|mut c| { let _ = c.wait(); })),
            "spawn_self": outcome(exe.as_ref().map(|e| std::process::Command::new(e).arg("--version").output()).transpose()),
        },
    })
}

fn read_frames<R: Read>(reader: R, tx: &mpsc::Sender<Value>) {
    let mut reader = BufReader::new(reader);
    let mut line = String::new();
    loop {
        line.clear();
        let mut limited = (&mut reader).take(MAX_FRAME_BYTES as u64 + 1);
        match limited.read_line(&mut line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        if line.len() > MAX_FRAME_BYTES {
            return;
        }
        if let Ok(v) = serde_json::from_str::<Value>(line.trim_end())
            && tx.send(v).is_err()
        {
            return;
        }
    }
}

pub fn serve<R, W>(reader: R, writer: W, config: RuntimeConfig) -> Result<(), Error>
where
    R: Read + Send + 'static,
    W: Write + 'static,
{
    let (tx, rx) = mpsc::channel();
    std::thread::Builder::new()
        .name("hx-mods-reader".into())
        .spawn(move || read_frames(reader, &tx))
        .map_err(|e| Error::Script(format!("cannot start the reader thread: {e}")))?;
    let out: Out = Rc::new(RefCell::new(Box::new(writer)));
    let sender = out.clone();
    let mut engine = Engine::new(Rc::new(move |f: &Value| send(&sender, f)), config)?;
    loop {
        match rx.recv_timeout(engine.next_wakeup()) {
            Ok(frame) => {
                if frame.get("op").and_then(Value::as_str) == Some("reach") {
                    if let Some(id) = frame.get("id").and_then(Value::as_u64) {
                        send(&out, &json!({ "re": id, "ok": reach() }));
                    }
                } else {
                    engine.handle(&frame);
                }
            }
            Err(RecvTimeoutError::Timeout) => engine.on_wakeup(),
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
        }
        if let Some(why) = engine.stopped() {
            let _ = out.borrow_mut().flush();
            return Err(Error::Crashed(why.to_owned()));
        }
    }
}
