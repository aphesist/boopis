//! The in-process password login against an in-process server: the host key is checked against the pin, a wrong password is
//! a refusal, the command runs and ends with its status, and the password is in nothing the server is sent but the login.

use std::sync::{Arc, Mutex};

use russh::server::{Auth, Handler, Msg, Server as _, Session};
use russh::{Channel, ChannelId};

use super::*;
use crate::places::connect::login::{PasswordLogin, Refusal, Russh};
use crate::places::setup::Password;

const RIGHT: &str = "correct-horse";

#[derive(Clone, Default)]
struct Fake {
    ran: Arc<Mutex<Vec<String>>>,
}

impl russh::server::Server for Fake {
    type Handler = Self;
    fn new_client(&mut self, _: Option<std::net::SocketAddr>) -> Self {
        self.clone()
    }
}

impl Handler for Fake {
    type Error = russh::Error;

    async fn channel_open_session(
        &mut self,
        _: Channel<Msg>,
        reply: russh::server::ChannelOpenHandle,
        _: &mut Session,
    ) -> std::result::Result<(), russh::Error> {
        reply.accept().await;
        Ok(())
    }

    async fn auth_password(
        &mut self,
        _: &str,
        password: &str,
    ) -> std::result::Result<Auth, russh::Error> {
        Ok(if password == RIGHT {
            Auth::Accept
        } else {
            Auth::reject()
        })
    }

    async fn exec_request(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut Session,
    ) -> std::result::Result<(), russh::Error> {
        self.ran
            .lock()
            .unwrap()
            .push(String::from_utf8_lossy(data).into_owned());
        session.channel_success(channel)?;
        session.exit_status_request(channel, 7)?;
        session.eof(channel)?;
        session.close(channel)?;
        Ok(())
    }
}

/// A server on a port of its own, its host key made by `ssh-keygen` in `dir`; returns the port, the key as a pinned `HostKey`,
/// and what it was asked to run.
async fn serve(dir: &Path) -> (u16, HostKey, Arc<Mutex<Vec<String>>>) {
    let path = dir.join("host");
    let made = std::process::Command::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "", "-f"])
        .arg(&path)
        .status()
        .unwrap();
    assert!(made.success());
    let key = russh::keys::load_secret_key(&path, None).unwrap();
    let line = key.public_key().to_openssh().unwrap();
    let mut words = line.split_whitespace();
    let pinned = HostKey {
        kind: words.next().unwrap().to_owned(),
        blob: words.next().unwrap().to_owned(),
    };
    let config = russh::server::Config {
        keys: vec![key],
        auth_rejection_time: std::time::Duration::from_millis(1),
        auth_rejection_time_initial: Some(std::time::Duration::from_millis(0)),
        ..Default::default()
    };
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let port = listener.local_addr().unwrap().port();
    let mut fake = Fake::default();
    let ran = fake.ran.clone();
    tokio::spawn(async move {
        let _ = fake.run_on_socket(Arc::new(config), &listener).await;
    });
    (port, pinned, ran)
}

fn server(port: u16, pin: HostKey) -> Server {
    Server {
        id: "server-x".into(),
        name: "x".into(),
        host: "127.0.0.1".into(),
        port,
        user: "root".into(),
        key: Key::File {
            path: "/none".into(),
        },
        folder: "~".into(),
        trusted: vec![pin],
        seen: vec![],
        tested: None,
        set_up: None,
        paired: None,
        unfinished: false,
    }
}

#[tokio::test]
async fn the_password_logs_in_when_the_key_is_the_pinned_one_and_the_command_ends_with_its_status()
{
    let dir = tempfile::tempdir().unwrap();
    let (port, pin, ran) = serve(dir.path()).await;
    let s = server(port, pin);
    let password = Password::take(RIGHT.to_owned()).unwrap();
    let done = Russh
        .run(&s, &password, "sh -c 'echo hi'", &[])
        .await
        .unwrap();
    assert_eq!(done.code, Some(7));
    let seen = ran.lock().unwrap().clone();
    assert_eq!(seen, ["sh -c 'echo hi'"]);
    assert!(!password.is_in(&seen[0]));
}

#[tokio::test]
async fn a_wrong_password_is_a_refusal_and_runs_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let (port, pin, ran) = serve(dir.path()).await;
    let wrong = Password::take("not-it".to_owned()).unwrap();
    let e = Russh
        .run(&server(port, pin), &wrong, "true", &[])
        .await
        .unwrap_err();
    assert_eq!(e, Refusal::Password);
    assert!(ran.lock().unwrap().is_empty());
}

#[tokio::test]
async fn another_host_key_than_the_pinned_one_is_refused_before_the_password_is_sent() {
    let dir = tempfile::tempdir().unwrap();
    let (port, mut pin, ran) = serve(dir.path()).await;
    pin.blob = OTHER.to_owned();
    let password = Password::take(RIGHT.to_owned()).unwrap();
    let e = Russh
        .run(&server(port, pin), &password, "true", &[])
        .await
        .unwrap_err();
    assert_eq!(e, Refusal::Changed);
    assert!(ran.lock().unwrap().is_empty());
}
