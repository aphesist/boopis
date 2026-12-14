//! A bare server's setup commands, built and not run: the script and its checksum, and the `ssh` arguments. None of it is
//! the password (that goes on the session's input, [`super::secret`]).

use std::path::Path;

use sha2::{Digest, Sha256};

use crate::places::Server;
use crate::places::ssh::base_args;

/// The script, as this build carries it (`packaging/server/setup.sh`).
pub const SCRIPT: &str = include_str!("../../../../../../packaging/server/setup.sh");

/// Where the two files go on the server, under the login user's home, in a folder only that user reads.
pub const DIR: &str = "$HOME/.boopis-setup";
/// The script's name there.
pub const SCRIPT_NAME: &str = "setup.sh";
/// The plugin tar's name there.
pub const PLUGIN_NAME: &str = "plugin.tar";
/// The status `sudo`'s wrapper exits with when a checksum does not match.
pub const MISMATCH: i32 = 66;

/// The user the engine runs as on the server: made by the script, no password, no sudo, the app's key its only way in.
pub const SERVICE_USER: &str = "boopis";
/// The app's public key's name there.
pub const KEY_NAME: &str = "boopis.pub";

/// The engine's tag a server gets: the one `scripts/build-runtime.sh` bundles (`HERMES_TAG`).
pub const ENGINE_TAG: &str = "v0.23.2";
/// The commit that tag names (`git rev-parse v0.23.2^{commit}` in the engine's repository); the script refuses a clone at any other.
pub const ENGINE_COMMIT: &str = "ae2a81ccc00e9b7c06301523e5bb09608397149c";

/// The hex SHA-256 of `bytes`.
#[must_use]
pub fn sha256(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// The script's checksum.
#[must_use]
pub fn script_sha256() -> String {
    sha256(SCRIPT.as_bytes())
}

/// `word` as one word for a POSIX shell (single quotes), unless it is plain already.
fn quote(word: &str) -> String {
    if !word.is_empty()
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_./:=@%+,".contains(c))
    {
        word.to_owned()
    } else {
        format!("'{}'", word.replace('\'', "'\\''"))
    }
}

/// The user names the script accepts (a lower-case login), so a refusal comes here and not after an upload.
#[must_use]
pub fn user_ok(user: &str) -> bool {
    let mut chars = user.chars();
    user.len() <= 32
        && user != "root"
        && chars
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c == '_')
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
}

/// Put a file on the server: the folder is made private, standard input is written to `name`, and its checksum is checked
/// before the command succeeds. Returns the arguments of `ssh`; the file's bytes go on its input.
#[must_use]
pub fn upload_args(server: &Server, known_hosts: &Path, name: &str, sha: &str) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "umask 077 && mkdir -p {DIR} && cat > {DIR}/{name} && printf '%s  %s\\n' {sha} {DIR}/{name} | sha256sum -c --status -"
    ));
    args
}

/// Run the script with `sudo -S` (the password is one line of the session's input; no argument holds it), its checksum
/// checked again as the administrator and its own input `/dev/null`.
#[must_use]
pub fn sudo_args(
    server: &Server,
    known_hosts: &Path,
    image: &str,
    tag: &str,
    plugin_sha: &str,
    key_sha: &str,
) -> Vec<String> {
    let script = format!("{DIR}/{SCRIPT_NAME}");
    let tar = format!("{DIR}/{PLUGIN_NAME}");
    let key = format!("{DIR}/{KEY_NAME}");
    let wrapper = format!(
        "sum=$1; file=$2; shift 2; printf '%s  %s\\n' \"$sum\" \"$file\" | sha256sum -c --status - || exit {MISMATCH}; exec setsid -w bash \"$file\" \"$@\" </dev/null"
    );
    let mut args = base_args(server, known_hosts);
    let words = [
        "sudo".to_owned(),
        "-S".to_owned(),
        "-p".to_owned(),
        quote(""),
        "-k".to_owned(),
        "sh".to_owned(),
        "-c".to_owned(),
        quote(&wrapper),
        "sh".to_owned(),
        script_sha256(),
        script,
        "--user".to_owned(),
        SERVICE_USER.to_owned(),
        "--tag".to_owned(),
        quote(tag),
        "--commit".to_owned(),
        ENGINE_COMMIT.to_owned(),
        "--image".to_owned(),
        quote(image),
        "--plugin-tar".to_owned(),
        tar,
        "--plugin-sha256".to_owned(),
        plugin_sha.to_owned(),
        "--key-file".to_owned(),
        key,
        "--key-sha256".to_owned(),
        key_sha.to_owned(),
    ];
    // `$HOME` is read by the login shell, before sudo; the rest is plain words
    args.push(words.join(" "));
    args
}

/// Take the two files away again (best effort, no password).
#[must_use]
pub fn cleanup_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!("rm -rf {DIR}"));
    args
}

/// Whether the engine of the stopped run is still going on the server: the script writes its pid where this reads it.
/// The command ends 0 when it is not.
#[must_use]
pub fn stopped_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(
        "pid=$(cat /run/boopis-setup.pid 2>/dev/null) || exit 0; [ ! -d \"/proc/$pid\" ]"
            .to_owned(),
    );
    args
}

/// Put the plugin on a set-up server as its service user (no `sudo`): the uploaded tar is checked, unpacked beside the plugin
/// and swapped in, and the engine is told to enable it. The gateway takes it up when it next starts.
#[must_use]
pub fn put_args(server: &Server, known_hosts: &Path, sha: &str) -> Vec<String> {
    let steps = [
        "set -e; P=\"$HOME/.hermes/plugins\"; f=\"$HOME/.boopis-setup/plugin.tar\"".to_owned(),
        format!("printf '%s  %s\\n' {sha} \"$f\" | sha256sum -c --status -"),
        "mkdir -p \"$P\"; s=$(mktemp -d \"$P/.boopis.XXXXXX\")".to_owned(),
        "tar -xf \"$f\" -C \"$s\" --no-same-owner --no-same-permissions && [ -f \"$s/plugin.yaml\" ] || { rm -rf \"$s\"; exit 1; }".to_owned(),
        "rm -rf \"$P/boopis.old\"; [ ! -d \"$P/boopis\" ] || mv \"$P/boopis\" \"$P/boopis.old\"".to_owned(),
        "mv \"$s\" \"$P/boopis\"; rm -rf \"$P/boopis.old\" \"$HOME/.boopis-setup\"".to_owned(),
        "\"$H\" plugins enable boopis".to_owned(),
    ];
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "{} {}",
        crate::places::tunnel::HERMES,
        steps.join("; ")
    ));
    args
}
