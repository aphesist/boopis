#!/usr/bin/env bash
# boopis: set up a bare Linux server (ADR-0070, docs/specs/bots-computer.md 2c, phase 5).
#
# The app sends this file over SSH, checks its SHA-256 on the server, and runs it with sudo as the SSH login user's
# administrator. Nothing here reads a password: sudo already holds the app's one use of it. The app never executes
# anything the server prints.
#
# What it does, in three stages (the app's rows "The engine", "boopis", "Docker"):
#   engine  the engine at its pinned tag, cloned from its official repository and installed with its own installer's stages
#   boopis  boopis's plugin, copied from the app (a tar sent over the same SSH session, checked by its SHA-256)
#   docker  Docker from the distribution, the sandbox image, the engine's settings, and the engine's gateway as a boot-time
#           service of the login user, bound to loopback by the engine itself
#
# The engine runs as the login user, not as a user of its own: a client gets a gateway ticket only from a process of the
# gateway's own user (the control socket answers that user alone), so the app's SSH login has to be that user.
#
# Output. Standard output carries one JSON object per line and nothing else (the app reads only these):
#   {"stage":"engine","done":0,"total":3}      a stage began, "done" stages are finished
#   {"stage":"done","done":3,"total":3}        everything is in place
#   {"stage":"failed","failed":"engine","reason":"engine_install"}   one stage failed; "reason" is one word from REASONS
# Everything else (the tools' own output, what a dry run would do) goes to standard error.
#
# Idempotent: a second run finds each thing in place and changes nothing. Non-interactive: nothing reads a terminal.
# Usage: setup.sh --user NAME --tag TAG --image IMAGE --plugin-tar FILE --plugin-sha256 HEX [--repo URL] [--dry-run]
set -euo pipefail

TOTAL=3
# The words a failure may carry; the app maps them to its own plain sentences.
REASONS="usage not_root no_systemd unsupported_distro no_user checksum package_install engine_install plugin_install docker_install service not_ready"

USER_NAME=""
TAG=""
IMAGE=""
PLUGIN_TAR=""
PLUGIN_SHA=""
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

# The same as the login user. `runuser` is util-linux's, on every distribution the app supports; `-l` is not used so the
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
printf '%s' "$IMAGE" | grep -Eq '^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?$' || fail usage
printf '%s' "$PLUGIN_SHA" | grep -Eq '^[0-9a-f]{64}$' || fail usage
printf '%s' "$PLUGIN_TAR" | grep -Eq '^/[A-Za-z0-9._/-]+$' || fail usage
printf '%s' "$REPO" | grep -Eq '^https://[A-Za-z0-9._/-]+\.git$' || fail usage

if [ "$DRY" -eq 0 ]; then
  [ "$(id -u)" -eq 0 ] || fail not_root
  if ! command -v systemctl >/dev/null 2>&1 || [ ! -d /run/systemd/system ]; then fail no_systemd; fi
  id -u "$USER_NAME" >/dev/null 2>&1 || fail no_user
  USER_HOME="$(getent passwd "$USER_NAME" | cut -d: -f6)"
  [ -n "$USER_HOME" ] || fail no_user
else
  USER_HOME="/home/$USER_NAME"
fi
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

detect_pkg
[ -n "$PKG" ] || [ "$DRY" -eq 1 ] || fail unsupported_distro
say "package manager: ${PKG:-none found}"

# ---------------------------------------------------------------- stage 1: the engine
STAGE="engine"
stage engine 0
if [ "$DRY" -eq 0 ] && [ "$PKG" = apt ]; then run apt-get update -qq || fail package_install; fi
need=""
for tool in git curl tar sha256sum; do have "$tool" || need="$need $tool"; done
if [ -n "$need" ]; then
  # shellcheck disable=SC2086 # a list of package names, split on purpose
  install_packages $need ca-certificates || fail package_install
fi
if [ -d "$SRC/.git" ] && [ "$(git -C "$SRC" describe --tags --exact-match 2>/dev/null)" = "$TAG" ]; then
  say "the engine is at $TAG already"
else
  [ ! -e "$SRC" ] || [ "$DRY" -eq 1 ] || fail engine_install   # something else is there: never delete it
  run install -d -m 700 -o "$USER_NAME" "$HERMES_HOME"
  as_user git clone --quiet --depth 1 --branch "$TAG" "$REPO" "$SRC" || fail engine_install
  if [ "$DRY" -eq 0 ] && [ "$(git -C "$SRC" describe --tags --exact-match 2>/dev/null)" != "$TAG" ]; then fail engine_install; fi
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
# A boot-time service of the login user; the engine's gateway listens on loopback by itself.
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
