//! A bare server's setup commands, built and not run: the script and its checksum, and the `ssh` arguments. None of it is
//! the password (that goes on the session's input, [`super::secret`]).

use std::path::Path;

use sha2::{Digest, Sha256};

use crate::places::Server;
use crate::places::ssh::base_args;

/// The script, as this build carries it (`packaging/server/setup.sh`).
pub const SCRIPT: &str = include_str!("../../../../../../packaging/server/setup.sh");

/// The start of the name of the folder a run's files go in, under the login user's home: made fresh by `mktemp` for each run.
pub const DIR_PREFIX: &str = ".boopis-setup.";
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

/// Make the run's folder on the server, new and for its user alone (`mktemp -d`, mode 0700); the one line it prints is its path.
#[must_use]
pub fn make_dir_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "umask 077 && mktemp -d \"$HOME/{DIR_PREFIX}XXXXXX\""
    ));
    args
}

/// Whether `dir` is a path `mktemp` made for [`make_dir_args`]: absolute, plain characters, the run's prefix.
#[must_use]
pub fn dir_ok(dir: &str) -> bool {
    dir.starts_with('/')
        && dir.contains(&format!("/{DIR_PREFIX}"))
        && dir
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/._-".contains(c))
        && !dir.contains("..")
}

/// Put a file in the run's folder `dir`: written to a name that must not exist yet, and its checksum checked before the
/// command succeeds. Returns the arguments of `ssh`; the file's bytes go on its input.
#[must_use]
pub fn upload_args(
    server: &Server,
    known_hosts: &Path,
    dir: &str,
    name: &str,
    sha: &str,
) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "umask 077 && set -C && cat > {dir}/{name} && printf '%s  %s\\n' {sha} {dir}/{name} | sha256sum -c --status -"
    ));
    args
}

/// Run the script with `sudo -S` (the password is one line of the session's input; no argument holds it), its checksum
/// checked again as the administrator and its own input `/dev/null`.
#[must_use]
pub fn sudo_args(
    server: &Server,
    known_hosts: &Path,
    dir: &str,
    image: &str,
    tag: &str,
    plugin_sha: &str,
    key_sha: &str,
) -> Vec<String> {
    let script = format!("{dir}/{SCRIPT_NAME}");
    let tar = format!("{dir}/{PLUGIN_NAME}");
    let key = format!("{dir}/{KEY_NAME}");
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

/// Take the run's folders away (best effort, no password): every one of this user's that a run made.
#[must_use]
pub fn cleanup_args(server: &Server, known_hosts: &Path) -> Vec<String> {
    let mut args = base_args(server, known_hosts);
    args.push(format!("rm -rf \"$HOME\"/{DIR_PREFIX}??????"));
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

/// Put the plugin on a set-up server as its service user, the tar on the input: checked, unpacked and swapped in
/// from one file, the old copy kept until the engine has enabled the new one and put back by whatever stops the run.
#[must_use]
pub fn put_args(server: &Server, known_hosts: &Path, sha: &str) -> Vec<String> {
    let hold = crate::gateway::remote::approvals::HELD;
    let steps = [
        "set -e; umask 077; P=\"$HOME/.hermes/plugins\"; mkdir -p \"$P\"; moved=0; ok=0".to_owned(),
        "d=$(mktemp -d \"$P/.boopis-put.XXXXXX\")".to_owned(),
        "end() { if [ \"$moved\" = 1 ] && [ \"$ok\" != 1 ]; then rm -rf \"$P/boopis\"; mv \"$P/boopis.old\" \"$P/boopis\"; fi; rm -rf \"$d\"; }".to_owned(),
        "trap end EXIT; trap 'exit 1' HUP INT TERM".to_owned(),
        "[ -d \"$P/boopis\" ] || [ ! -d \"$P/boopis.old\" ] || mv \"$P/boopis.old\" \"$P/boopis\"".to_owned(),
        "cat > \"$d/plugin.tar\"; printf '%s  %s\\n' ".to_owned() + sha + " \"$d/plugin.tar\" | sha256sum -c --status -",
        "mkdir \"$d/new\"; tar -xf \"$d/plugin.tar\" -C \"$d/new\" --no-same-owner --no-same-permissions".to_owned(),
        "[ -f \"$d/new/plugin.yaml\" ]".to_owned(),
        "if [ -d \"$P/boopis\" ]; then rm -rf \"$P/boopis.old\"; mv \"$P/boopis\" \"$P/boopis.old\"; moved=1; fi".to_owned(),
        "mv \"$d/new\" \"$P/boopis\"; [ -f \"$P/boopis/plugin.yaml\" ]".to_owned(),
        "\"$H\" plugins enable boopis".to_owned(),
        format!("\"$H\" config set approvals.timeout {hold}"),
        "ok=1; rm -rf \"$P/boopis.old\"".to_owned(),
    ];
    let mut args = base_args(server, known_hosts);
    args.push(format!(
        "{} {}",
        crate::places::tunnel::HERMES,
        steps.join("; ")
    ));
    args
}
