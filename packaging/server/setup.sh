#!/usr/bin/env bash
# boopis: set up a bare Linux server (ADR-0070, docs/specs/bots-computer.md 2c, phase 5).
#
# The app sends this file over SSH, checks its SHA-256 on the server, and runs it with sudo as the SSH login user's
# administrator (the login is used for this run only). Nothing here reads a password: sudo already holds the app's one use of it. The app never executes
# anything the server prints.
#
# What it does, in three stages (the app's rows "The engine", "boopis", "Docker"):
#   engine  the engine at its pinned tag, cloned from its official repository and installed with its own installer's stages
#   boopis  boopis's plugin, copied from the app (a tar sent over the same SSH session, checked by its SHA-256)
#   docker  Docker from the distribution, the sandbox image, the engine's settings, and the engine's gateway as a boot-time
#           service of the service user, bound to loopback by the engine itself
#
# The engine runs as a user of its own (--user), made here: no password, no sudo, in the docker group, with the app's public
# key as its only way in. The administrator's login is used for this run and no other; the app then connects as the service
# user, because a client gets a gateway ticket only from a process of the gateway's own user (the control socket answers that
# user alone).
#
# Standard input is /dev/null for everything that runs here (the app's wrapper sets it), so nothing reads the password line.
# If the connection ends, the run stops itself (a heartbeat on standard output notices) and takes its processes with it.
#
# Output. Standard output carries one JSON object per line and nothing else (the app reads only these):
#   {"stage":"engine","done":0,"total":3}      a stage began, "done" stages are finished
#   {"stage":"done","done":3,"total":3}        everything is in place
#   {"stage":"failed","failed":"engine","reason":"engine_install"}   one stage failed; "reason" is one word from REASONS
# Everything else (the tools' own output, what a dry run would do) goes to standard error.
#
# Idempotent: a second run finds each thing in place and changes nothing. Non-interactive: nothing reads a terminal.
# Usage: setup.sh --user NAME --tag TAG --commit SHA --image IMAGE --plugin-tar FILE --plugin-sha256 HEX
#                 --key-file FILE --key-sha256 HEX [--repo URL] [--dry-run]
set -euo pipefail

TOTAL=3
# The words a failure may carry; the app maps them to its own plain sentences.
REASONS="usage not_root no_systemd unsupported_distro no_user checksum package_install engine_install plugin_install docker_install service not_ready"

USER_NAME=""
TAG=""
COMMIT=""
IMAGE=""
PLUGIN_TAR=""
PLUGIN_SHA=""
KEY_FILE=""
KEY_SHA=""
REPO="https://github.com/NousResearch/hermes-agent.git"
DRY=0
STAGE="engine"
PKG=""

stage() { printf '{"stage":"%s","done":%s,"total":%s}\n' "$1" "$2" "$TOTAL"; }
say() { printf 'boopis-setup: %s\n' "$*" >&2; }

fail() {
  local reason="$1"
  case " $REASONS " in *" $reason "*) ;; *) reason="usage" ;; esac
  say "failed in $STAGE: $reason"
  printf '{"stage":"failed","failed":"%s","reason":"%s"}\n' "$STAGE" "$reason"
  exit 1
}

# Run a command, or only say it in a dry run.
run() {
  if [ "$DRY" -eq 1 ]; then
    say "would: $*"
  else
    "$@" >&2
  fi
}

# The same as the service user. `runuser` is util-linux's, on every distribution the app supports; `-l` is not used so the
# caller's HERMES_HOME and PATH stay as set below.
as_user() {
  if [ "$DRY" -eq 1 ]; then
    say "would (as $USER_NAME): $*"
  else
    runuser -u "$USER_NAME" -- env "HOME=$USER_HOME" "HERMES_HOME=$HERMES_HOME" "PATH=$USER_HOME/.local/bin:$PATH" "$@" >&2
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --user) USER_NAME="${2:-}"; shift 2 ;;
    --tag) TAG="${2:-}"; shift 2 ;;
    --commit) COMMIT="${2:-}"; shift 2 ;;
    --key-file) KEY_FILE="${2:-}"; shift 2 ;;
    --key-sha256) KEY_SHA="${2:-}"; shift 2 ;;
    --image) IMAGE="${2:-}"; shift 2 ;;
    --plugin-tar) PLUGIN_TAR="${2:-}"; shift 2 ;;
    --plugin-sha256) PLUGIN_SHA="${2:-}"; shift 2 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    *) fail usage ;;
  esac
done

# What the arguments may be: a login name, a tag, an image reference and a hash, never anything a shell would read.
printf '%s' "$USER_NAME" | grep -Eq '^[a-z_][a-z0-9_-]{0,31}$' || fail no_user
[ "$USER_NAME" != root ] || fail no_user
printf '%s' "$TAG" | grep -Eq '^v[0-9]+(\.[0-9]+){1,3}$' || fail usage
printf '%s' "$COMMIT" | grep -Eq '^[0-9a-f]{40}$' || fail usage
printf '%s' "$KEY_SHA" | grep -Eq '^[0-9a-f]{64}$' || fail usage
printf '%s' "$KEY_FILE" | grep -Eq '^/[A-Za-z0-9._/-]+$' || fail usage
printf '%s' "$IMAGE" | grep -Eq '^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?$' || fail usage
printf '%s' "$PLUGIN_SHA" | grep -Eq '^[0-9a-f]{64}$' || fail usage
printf '%s' "$PLUGIN_TAR" | grep -Eq '^/[A-Za-z0-9._/-]+$' || fail usage
printf '%s' "$REPO" | grep -Eq '^https://[A-Za-z0-9._/-]+\.git$' || fail usage

if [ "$DRY" -eq 0 ]; then
  [ "$(id -u)" -eq 0 ] || fail not_root
  if ! command -v systemctl >/dev/null 2>&1 || [ ! -d /run/systemd/system ]; then fail no_systemd; fi
  # one run at a time, and one the app can ask about: the pid is where it says so
  PIDFILE=/run/boopis-setup.pid
  if [ -r "$PIDFILE" ] && [ -d "/proc/$(cat "$PIDFILE" 2>/dev/null || echo x)" ]; then fail service; fi
  echo "$$" > "$PIDFILE"
  chmod 644 "$PIDFILE"
  trap 'rm -f "$PIDFILE"' EXIT
  trap 'exit 143' TERM HUP
  # the connection's end ends the run: a heartbeat on standard output fails once nobody reads it
  MAIN=$$
  (
    while kill -0 "$MAIN" 2>/dev/null; do
      sleep 3
      printf '\n' || { kill -TERM -- "-$MAIN" 2>/dev/null || kill -TERM "$MAIN" 2>/dev/null; break; }
    done
  ) &
  [ -f "$KEY_FILE" ] || fail usage
  printf '%s  %s\n' "$KEY_SHA" "$KEY_FILE" | sha256sum -c --status - || fail checksum
  [ "$(wc -l < "$KEY_FILE")" -le 1 ] || fail usage
  grep -Eq '^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/=]+( [!-~]*)?$' "$KEY_FILE" || fail usage
fi
USER_HOME="/home/$USER_NAME"
HERMES_HOME="$USER_HOME/.hermes"
SRC="$HERMES_HOME/hermes-agent"

# The distribution's package manager, by the same map the app's own Docker install uses (places/install.rs).
detect_pkg() {
  local id like
  # shellcheck disable=SC1091 # the system's own file, read in a subshell
  id="$(. /etc/os-release 2>/dev/null && printf '%s' "${ID:-}")" || id=""
  # shellcheck disable=SC1091
  like="$(. /etc/os-release 2>/dev/null && printf '%s' "${ID_LIKE:-}")" || like=""
  case " $id $like " in
    *" debian "*|*" ubuntu "*) PKG=apt ;;
    *" fedora "*|*" rhel "*|*" centos "*) PKG=dnf ;;
    *" arch "*) PKG=pacman ;;
    *" suse "*|*" opensuse "*|*" sles "*) PKG=zypper ;;
    *) PKG="" ;;
  esac
  if [ -z "$PKG" ]; then
    for m in apt-get:apt dnf:dnf pacman:pacman zypper:zypper; do
      if command -v "${m%%:*}" >/dev/null 2>&1; then PKG="${m##*:}"; break; fi
    done
  fi
}

# install_packages NAME...: the packages by the manager's own name for each
install_packages() {
  case "$PKG" in
    apt) run env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@" ;;
    dnf) run dnf install -y "$@" ;;
    pacman) run pacman -S --noconfirm --needed "$@" ;;
    zypper) run zypper --non-interactive install "$@" ;;
    *) fail unsupported_distro ;;
  esac
}

docker_package() {
  case "$PKG" in
    apt) printf 'docker.io' ;;
    dnf) printf 'moby-engine' ;;
    pacman|zypper) printf 'docker' ;;
  esac
}

have() { command -v "$1" >/dev/null 2>&1; }

# The service user: a login with no password and no sudo, its home its own, the app's key its only way in (no agent or X11).
ensure_service_user() {
  if [ "$DRY" -eq 1 ]; then
    say "would: make the user $USER_NAME (no password, no sudo) and put the app's key in its authorized_keys"
    return 0
  fi
  if id -u "$USER_NAME" >/dev/null 2>&1; then
    [ "$(id -u "$USER_NAME")" -ne 0 ] || fail no_user
  else
    useradd --create-home --shell /bin/bash --user-group "$USER_NAME" >&2 || fail no_user
    passwd --lock "$USER_NAME" >/dev/null 2>&1 || usermod --lock "$USER_NAME" >&2 || fail no_user
  fi
  USER_HOME="$(getent passwd "$USER_NAME" | cut -d: -f6)"
  if [ -z "$USER_HOME" ] || [ ! -d "$USER_HOME" ]; then fail no_user; fi
  HERMES_HOME="$USER_HOME/.hermes"
  SRC="$HERMES_HOME/hermes-agent"
  install -d -m 700 -o "$USER_NAME" -g "$USER_NAME" "$USER_HOME/.ssh" || fail no_user
  local file="$USER_HOME/.ssh/authorized_keys" entry
  entry="no-agent-forwarding,no-X11-forwarding $(cat "$KEY_FILE")"
  if ! { touch "$file" && chown "$USER_NAME": "$file" && chmod 600 "$file"; }; then fail no_user; fi
  grep -qxF "$entry" "$file" || printf '%s\n' "$entry" >> "$file" || fail no_user
}

detect_pkg
[ -n "$PKG" ] || [ "$DRY" -eq 1 ] || fail unsupported_distro
say "package manager: ${PKG:-none found}"

# ---------------------------------------------------------------- stage 1: the engine
STAGE="engine"
stage engine 0
if [ "$DRY" -eq 0 ] && [ "$PKG" = apt ]; then run apt-get update -qq || fail package_install; fi
ensure_service_user
need=""
for tool in git curl tar sha256sum; do have "$tool" || need="$need $tool"; done
if [ -n "$need" ]; then
  # shellcheck disable=SC2086 # a list of package names, split on purpose
  install_packages $need ca-certificates || fail package_install
fi
if [ -d "$SRC/.git" ] && [ "$(git -C "$SRC" describe --tags --exact-match 2>/dev/null)" = "$TAG" ] \
  && [ "$(git -C "$SRC" rev-parse HEAD 2>/dev/null)" = "$COMMIT" ]; then
  say "the engine is at $TAG already"
else
  [ ! -e "$SRC" ] || [ "$DRY" -eq 1 ] || fail engine_install   # something else is there: never delete it
  run install -d -m 700 -o "$USER_NAME" "$HERMES_HOME"
  as_user git clone --quiet --depth 1 --branch "$TAG" "$REPO" "$SRC" || fail engine_install
  # the tag names a commit the app knows: a tag that moved is refused
  if [ "$DRY" -eq 0 ] && [ "$(git -C "$SRC" rev-parse HEAD 2>/dev/null)" != "$COMMIT" ]; then fail engine_install; fi
fi
# The engine's own installer, stage by stage, with its download stage replaced by the pinned clone above.
for s in prerequisites venv python-deps config products complete; do
  as_user "$SRC/scripts/install.sh" --stage "$s" --non-interactive --skip-browser --skip-computer-use \
    --dir "$SRC" --hermes-home "$HERMES_HOME" --branch "$TAG" || fail engine_install
done
HERMES="$USER_HOME/.local/bin/hermes"
[ "$DRY" -eq 1 ] || [ -x "$HERMES" ] || HERMES="$SRC/.hermes/bin/hermes"
[ "$DRY" -eq 1 ] || [ -x "$HERMES" ] || fail engine_install

# ---------------------------------------------------------------- stage 2: boopis
STAGE="boopis"
stage boopis 1
if [ "$DRY" -eq 0 ]; then
  [ -f "$PLUGIN_TAR" ] || fail plugin_install
  printf '%s  %s\n' "$PLUGIN_SHA" "$PLUGIN_TAR" | sha256sum -c - >/dev/null 2>&1 || fail checksum
fi
PLUGINS="$HERMES_HOME/plugins"
run install -d -m 755 -o "$USER_NAME" "$PLUGINS"
if [ "$DRY" -eq 1 ]; then
  say "would: replace $PLUGINS/boopis with the tar's content"
else
  stage_dir="$(mktemp -d "$PLUGINS/.boopis.XXXXXX")" || fail plugin_install
  tar -xf "$PLUGIN_TAR" -C "$stage_dir" --no-same-owner --no-same-permissions || { rm -rf "$stage_dir"; fail plugin_install; }
  [ -f "$stage_dir/plugin.yaml" ] || { rm -rf "$stage_dir"; fail plugin_install; }
  chown -R "$USER_NAME": "$stage_dir"
  rm -rf "$PLUGINS/boopis.old"
  [ ! -d "$PLUGINS/boopis" ] || mv "$PLUGINS/boopis" "$PLUGINS/boopis.old"
  mv "$stage_dir" "$PLUGINS/boopis"
  rm -rf "$PLUGINS/boopis.old"
fi
as_user "$HERMES" plugins enable boopis || fail plugin_install

# ---------------------------------------------------------------- stage 3: Docker, the engine's settings, the service
STAGE="docker"
stage docker 2
if have docker || have podman; then
  say "a container runtime is there already"
else
  install_packages "$(docker_package)" || fail docker_install
fi
run systemctl enable --now docker || have podman || fail docker_install
run usermod -aG docker "$USER_NAME" || fail docker_install
run docker pull --quiet "$IMAGE" || fail docker_install
# Each bot gets its own container: the engine's Docker backend, a persistent container per profile.
as_user "$HERMES" config set terminal.backend docker || fail service
as_user "$HERMES" config set terminal.docker_image "$IMAGE" || fail service
# A card waits for its answer as long as the engine allows (a year), so a bot asking while no one is looking is not denied.
as_user "$HERMES" config set approvals.timeout 31536000 || fail service
# A boot-time service of the service user; the engine's gateway listens on loopback by itself.
run "$HERMES" gateway install --system --run-as-user "$USER_NAME" || fail service
run "$HERMES" gateway start --system || fail service
if [ "$DRY" -eq 0 ]; then
  ready=0
  for _ in $(seq 1 60); do
    if as_user "$HERMES" gateway ensure --timeout 5 >/dev/null 2>&1; then ready=1; break; fi
    sleep 2
  done
  [ "$ready" -eq 1 ] || fail not_ready
fi

stage "done" 3
