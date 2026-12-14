//! The pinned keys put where the engine's ssh reads them: appended, never edited, and a changed key refused.

use crate::places::oshosts::{Seed, seed};
use crate::places::{HostKey, Server};

fn server(port: u16) -> Server {
    Server {
        id: "server-mac".into(),
        name: "mac".into(),
        host: "192.168.1.20".into(),
        port,
        user: "kai".into(),
        key: crate::places::Key::File { path: "/k".into() },
        folder: "~".into(),
        trusted: vec![HostKey {
            kind: "ssh-ed25519".into(),
            blob: super::ED.into(),
        }],
        seen: Vec::new(),
        tested: None,
        set_up: None,
        paired: None,
    }
}

#[test]
fn the_pinned_keys_are_appended_and_the_persons_own_lines_stay_as_they_were() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join(".ssh").join("known_hosts");
    seed(&file, &server(22)).unwrap();
    assert_eq!(
        std::fs::read_to_string(&file).unwrap(),
        format!("192.168.1.20 ssh-ed25519 {}\n", super::ED)
    );
    std::fs::write(
        &file,
        "github.com ssh-rsa AAAAB3 x\n# kept\nother ssh-ed25519 AAAAC3",
    )
    .unwrap();
    seed(&file, &server(2222)).unwrap();
    assert_eq!(
        std::fs::read_to_string(&file).unwrap(),
        format!(
            "github.com ssh-rsa AAAAB3 x\n# kept\nother ssh-ed25519 AAAAC3\n[192.168.1.20]:2222 ssh-ed25519 {}\n",
            super::ED
        ),
        "appended after a line with no newline, nothing else touched"
    );
}

#[test]
fn a_key_already_there_is_not_added_twice() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("known_hosts");
    seed(&file, &server(22)).unwrap();
    seed(&file, &server(22)).unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap().lines().count(), 1);
}

#[test]
fn another_key_for_the_same_server_is_the_changed_state_and_nothing_is_written() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("known_hosts");
    let old = "192.168.1.20 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOTHERKEYOTHERKEYOTHERKEYOTHERKEYOTHERKEY0\n";
    std::fs::write(&file, old).unwrap();
    assert_eq!(seed(&file, &server(22)), Err(Seed::Changed));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), old);
    std::fs::write(
        &file,
        format!("@revoked 192.168.1.20 ssh-ed25519 {}\n", super::ED),
    )
    .unwrap();
    assert_eq!(
        seed(&file, &server(22)),
        Err(Seed::Changed),
        "a revoked pinned key"
    );
    std::fs::write(&file, "10.0.0.9 ssh-ed25519 AAAA\n").unwrap();
    assert!(
        seed(&file, &server(22)).is_ok(),
        "another host's line is none of its business"
    );
}

#[test]
fn a_hashed_line_for_the_server_is_found_too() {
    // |1|salt|hash for "192.168.1.20" with the salt of twenty bytes of 7
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("known_hosts");
    let salt = [7u8; 20];
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA1_FOR_LEGACY_USE_ONLY, &salt);
    let hash = ring::hmac::sign(&key, b"192.168.1.20");
    let b64 = |b: &[u8]| {
        const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for c in b.chunks(3) {
            let n = c.iter().fold(0u32, |a, x| (a << 8) | u32::from(*x)) << (8 * (3 - c.len()));
            for i in 0..=c.len() {
                out.push(T[((n >> (18 - 6 * i)) & 63) as usize] as char);
            }
            out.push_str(&"=".repeat(3 - c.len()));
        }
        out
    };
    std::fs::write(
        &file,
        format!(
            "|1|{}|{}\u{20}ssh-ed25519 AAAAOTHER\n",
            b64(&salt),
            b64(hash.as_ref())
        ),
    )
    .unwrap();
    assert_eq!(seed(&file, &server(22)), Err(Seed::Changed));
}

async fn trusted(f: &super::Fixture) -> String {
    let v = f
        .places
        .add_server(&f.root, &super::form("vps"))
        .await
        .unwrap();
    let id = v["id"].as_str().unwrap().to_owned();
    f.places
        .trust(&f.root, &id, v["fingerprint"].as_str().unwrap())
        .unwrap();
    id
}

#[tokio::test]
async fn a_bot_moved_to_a_server_finds_its_pinned_key_where_the_engine_s_ssh_reads() {
    let f = super::fixture();
    let id = trusted(&f).await;
    crate::places::assign(&f.engine, &f.layout, "kai", &id)
        .await
        .unwrap();
    let text = std::fs::read_to_string(crate::places::oshosts::path(&f.root)).unwrap();
    assert!(
        text.starts_with("[vps.example.org]:2222 ssh-ed25519 "),
        "{text}"
    );
}

#[tokio::test]
async fn another_key_in_that_file_refuses_the_move_as_a_changed_key() {
    let f = super::fixture();
    let id = trusted(&f).await;
    let file = crate::places::oshosts::path(&f.root);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, "[vps.example.org]:2222 ssh-ed25519 AAAAOTHER\n").unwrap();
    let e = crate::places::assign(&f.engine, &f.layout, "kai", &id)
        .await
        .unwrap_err();
    assert!(e.to_string().contains(crate::places::ssh::CHANGED), "{e}");
    assert!(
        f.engine
            .get(&f.layout.home("kai").unwrap(), "terminal.backend")
            .is_none(),
        "nothing was written to the bot's configuration"
    );
}
