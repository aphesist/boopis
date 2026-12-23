#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Install the pinned Hermes Agent for the end-to-end tests and the desktop smoke, with Hermes's own installer.

  SP=/some/dir scripts/install-hermes-e2e.sh

Everything lands under $SP, which is what HX_E2E_HERMES_ENV names; ~ and ~/.hermes are not touched.
It is for CI and scratch directories: never run it on a machine whose Hermes you care about.
USAGE
}
case "${1:-}" in -h | --help) usage; exit 0 ;; esac

SP="${SP:?set SP to the install directory (HX_E2E_HERMES_ENV)}"
HERMES_TAG="${HERMES_TAG:-v0.23.2}"
HERMES_REPO="${HERMES_REPO:-https://github.com/NousResearch/hermes-agent.git}"

if compgen -G "$SP/hermes-home/installs/*/environments/*/venv/bin/hermes" >/dev/null; then
  echo "Hermes already installed under $SP"
  exit 0
fi

SP="$(mkdir -p "$SP" && cd "$SP" && pwd)"
mkdir -p "$SP/home" "$SP/runtime" "$SP/hermes-home" "$SP/src"
checkout="$(mktemp -d)"
trap 'rm -rf "$checkout"' EXIT
git clone --quiet --branch "$HERMES_TAG" --depth 1 "$HERMES_REPO" "$checkout/hermes-agent"
tar -C "$checkout/hermes-agent" --exclude=.git --exclude=./tests --exclude=./tests-js -cf - . | tar -C "$SP/src" -xf -

export HOME="$SP/home" HERMES_HOME="$SP/hermes-home" HERMES_RUNTIME_DIR="$SP/runtime" \
       UV_PYTHON_INSTALL_DIR="$SP/uv-python" UV_CACHE_DIR="$SP/uv-cache"
cd "$SP/src"
bash ./setup-hermes.sh --runtime-only

hermes="$(compgen -G "$HERMES_HOME/installs/*/environments/*/venv/bin/hermes" | head -1)"
test -x "$hermes"
echo "installed: $hermes"
