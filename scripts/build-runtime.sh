#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Build the Hermes runtime the app ships: hermes-runtime-<os>-<arch>.tar.zst plus runtime.json.

  scripts/build-runtime.sh [--target <os>-<arch>] [--out <dir>] [--work <dir>] [--codesign <identity>]

--target     the platform the runtime is for (linux-x86_64, macos-aarch64, windows-x86_64); default: this machine.
             windows-x86_64 is cross-built on Linux and needs uv on PATH.
--codesign   macOS: sign every Mach-O file with this Developer ID identity. Without it the existing signatures
             are only checked.

Environment:
  HERMES_TAG      the Hermes release to bundle
  HERMES_SRC      an existing git checkout of that tag; otherwise it is cloned into the work dir
  HERMES_REPO     where to clone from
  RUNTIME_EXTRAS  Hermes extras beside its core dependencies (default: anthropic,mcp,uvloop)
  BOOT_PYTHON     the interpreter that runs Hermes's build code, 3.11 or newer (default: python3)

Needs bash, git, curl, GNU tar (gtar on macOS), zstd, sha256sum or shasum, network access and, optionally,
llvm-strip. See docs/RELEASING.md, "The Hermes runtime".
USAGE
}

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HERMES_TAG="${HERMES_TAG:-v0.23.2}"
HERMES_REPO="${HERMES_REPO:-https://github.com/NousResearch/hermes-agent.git}"
EXTRAS="${RUNTIME_EXTRAS:-anthropic,mcp,uvloop}"
BOOT_PYTHON="${BOOT_PYTHON:-python3}"
OUT="$ROOT/dist/runtime"
WORK=""
WANT=""
CODESIGN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) WANT="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --work) WORK="$2"; shift 2 ;;
    --codesign) CODESIGN="$2"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

if tar --version 2>/dev/null | grep -q 'GNU tar'; then TAR=tar; elif command -v gtar >/dev/null; then TAR=gtar; else
  echo "GNU tar is needed (on macOS: brew install gnu-tar)" >&2; exit 1; fi
"$BOOT_PYTHON" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' \
  || { echo "$BOOT_PYTHON is older than 3.11: set BOOT_PYTHON" >&2; exit 1; }
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

case "$(uname -s)" in
  Linux) OS=linux ;;
  Darwin) OS=macos ;;
  *) echo "unsupported OS $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) ARCH=x86_64 ;;
  arm64|aarch64) ARCH=aarch64 ;;
  *) echo "unsupported arch $(uname -m)" >&2; exit 1 ;;
esac

PM_TARGET=""
if [ -n "$WANT" ]; then
  case "$WANT" in
    "$OS-$ARCH") ;;
    windows-x86_64) OS=windows; ARCH=x86_64; PM_TARGET=win32-x64
      [ "$(uname -s)" = Linux ] || { echo "windows-x86_64 is cross-built on Linux only" >&2; exit 1; }
      command -v uv >/dev/null || { echo "uv is needed on PATH to cross-install the Windows dependencies" >&2; exit 1; } ;;
    *) echo "cannot build $WANT on $OS-$ARCH (supported: this machine's own, and windows-x86_64 from Linux)" >&2; exit 1 ;;
  esac
fi
[ -z "$CODESIGN" ] || [ "$OS" = macos ] || { echo "--codesign signs a macOS runtime, on a Mac" >&2; exit 1; }

if [ -z "$WORK" ]; then WORK="$(mktemp -d)"; CLEAN_WORK=1; else mkdir -p "$WORK"; CLEAN_WORK=0; fi
WORK="$(cd "$WORK" && pwd)"
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
cleanup() { [ "$CLEAN_WORK" = 1 ] && rm -rf "$WORK"; return 0; }
trap cleanup EXIT

if [ -n "${HERMES_SRC:-}" ]; then
  SRC="$(cd "$HERMES_SRC" && pwd)"
  [ "$(git -C "$SRC" describe --tags --exact-match HEAD 2>/dev/null)" = "$HERMES_TAG" ] \
    || { echo "$SRC is not at $HERMES_TAG" >&2; exit 1; }
else
  SRC="$WORK/hermes-src"
  git clone --quiet --branch "$HERMES_TAG" --depth 1 "$HERMES_REPO" "$SRC"
fi
COMMIT="$(git -C "$SRC" rev-parse HEAD)"
VERSION="${HERMES_TAG#v}"

PAYLOAD="$WORK/payload"
rm -rf "$PAYLOAD" "$WORK/home"; mkdir -p "$PAYLOAD" "$WORK/home"
(
  cd "$SRC"
  env -i PATH="$PATH" LANG=C.UTF-8 TMPDIR="${TMPDIR:-/tmp}" \
    ${HTTPS_PROXY:+HTTPS_PROXY="$HTTPS_PROXY"} ${https_proxy:+https_proxy="$https_proxy"} ${NO_PROXY:+NO_PROXY="$NO_PROXY"} \
    ${SSL_CERT_FILE:+SSL_CERT_FILE="$SSL_CERT_FILE"} ${REQUESTS_CA_BUNDLE:+REQUESTS_CA_BUNDLE="$REQUESTS_CA_BUNDLE"} \
    HOME="$WORK/home" USERPROFILE="$WORK/home" HERMES_HOME="$WORK/home/.hermes" HERMES_RUNTIME_DIR="$PAYLOAD/tools" \
    HERMES_PYTHON_SRC_ROOT="$SRC" XDG_CACHE_HOME="$WORK/home/cache" XDG_CONFIG_HOME="$WORK/home/config" \
    UV_CACHE_DIR="$WORK/uv-cache" PYTHONPATH="$SRC" \
    "$BOOT_PYTHON" -B "$ROOT/scripts/runtime/build_payload.py" --source "$SRC" --payload "$PAYLOAD" --cache "$WORK/uv-cache" \
      --tag "$HERMES_TAG" --extras "$EXTRAS" ${PM_TARGET:+--target "$PM_TARGET"}
)
rm -rf "$WORK/uv-cache" "$WORK/home"

PLUGINS_JSON="[]"
bundle_plugin() {
  local entry="$SRC/plugin-catalog/$1.yaml" repo sha subdir version dest manifest_name
  [ -f "$entry" ] || { echo "the plugin catalog at $HERMES_TAG has no $1" >&2; exit 1; }
  repo="$(sed -n 's/^repo: *//p' "$entry")"; sha="$(sed -n 's/^sha: *//p' "$entry")"; subdir="$(sed -n 's/^subdir: *//p' "$entry")"
  case "$sha" in *[!0-9a-f]*|"") echo "the catalog's pin for $1 is not a commit: $sha" >&2; exit 1 ;; esac
  [ "${#sha}" = 40 ] || { echo "the catalog's pin for $1 is not a full commit: $sha" >&2; exit 1; }
  rm -rf "$WORK/plugin-$1"; git init --quiet "$WORK/plugin-$1"
  git -C "$WORK/plugin-$1" fetch --quiet --depth 1 "$repo" "$sha"
  git -C "$WORK/plugin-$1" checkout --quiet FETCH_HEAD
  [ "$(git -C "$WORK/plugin-$1" rev-parse HEAD)" = "$sha" ] || { echo "$1 is not at $sha" >&2; exit 1; }
  local from="$WORK/plugin-$1/${subdir:-.}"
  [ -f "$from/LICENSE" ] || { echo "$1 carries no LICENSE" >&2; exit 1; }
  manifest_name="$(sed -n 's/^name: *//p' "$from/plugin.yaml" | head -1)"
  version="$(sed -n 's/^version: *//p' "$from/plugin.yaml" | head -1 | tr -d '"')"
  dest="$PAYLOAD/plugins/$manifest_name"
  mkdir -p "$dest"
  (cd "$from" && find . -maxdepth 1 -type f \( -name '*.py' -o -name 'plugin.yaml' -o -name 'LICENSE' -o -name 'README.md' \
      -o -name 'CHANGELOG.md' \) ! -name 'conftest.py' -exec cp {} "$dest/" \;)
  for pkg in "$from"/*/; do
    pkg="${pkg%/}"; name="$(basename "$pkg")"
    [ -f "$pkg/__init__.py" ] || continue
    case "$name" in tests|evals|__pycache__) continue ;; esac
    mkdir -p "$dest/$name"
    # HAZARD: BSD cp has no --parents; tar keeps the relative paths on every system.
    (cd "$pkg" && find . -type f -name '*.py' ! -path '*/tests/*' ! -path '*/__pycache__/*' -print0 | "$TAR" --null -T - -cf -) \
      | "$TAR" -C "$dest/$name" -xf -
  done
  PLUGINS_JSON="$("$BOOT_PYTHON" -c 'import json,sys; l=json.loads(sys.argv[1]); l.append(dict(zip(["name","catalog","version","repo","sha","licence"],sys.argv[2:]))); print(json.dumps(l))' \
    "$PLUGINS_JSON" "$manifest_name" "$1" "$version" "$repo" "$sha" "MIT")"
  rm -rf "$WORK/plugin-$1"
}
bundle_plugin claude-subscription-directsdk
bundle_plugin github-copilot
bundle_plugin grok-acp
bundle_plugin antigravity-agy

if [ "$OS" = macos ]; then
  if [ -n "$CODESIGN" ]; then
    "$ROOT/scripts/macos-codesign.sh" --identity "$CODESIGN" --entitlements "$ROOT/packaging/macos/runtime.entitlements" "$PAYLOAD"
    mkdir -p "$WORK/home"
    (cd "$SRC" && env -i PATH="$PATH" LANG=C.UTF-8 HOME="$WORK/home" HERMES_HOME="$WORK/home/.hermes" PYTHONPATH="$SRC" \
      "$BOOT_PYTHON" -B -m scripts.bundles.payload rehash "$PAYLOAD")
    rm -rf "${WORK:?}/home"
  else
    "$ROOT/scripts/macos-codesign.sh" --verify "$PAYLOAD"
  fi
fi

read -r HERMES_CMD PY_REL PY_VERSION TARGET < <("$BOOT_PYTHON" - "$PAYLOAD/manifest.json" <<'PY'
import json, re, sys
m = json.load(open(sys.argv[1]))
py = m["runtime"]["storePython"]                      # tools/python-3.14.9+20261021-linux-x64/bin/python3
version = re.match(r"tools/python-(.+)-(?:linux|darwin|win32)-", py).group(1)
print(m["runtime"]["commands"]["hermes"], py, version, m["target"])
PY
)

find "$PAYLOAD" -name __pycache__ -type d -prune -exec rm -rf {} +
if [ "$OS" = windows ]; then
  echo "no compiled Python for $OS: its interpreter does not run here, so the first start compiles"
else
  "$PAYLOAD/$PY_REL" -I -B "$ROOT/scripts/runtime/compile_first_start.py" "$PAYLOAD" "$ROOT/scripts/runtime/first-start.txt"
fi
if grep -rl --binary-files=text -e "$WORK" "$PAYLOAD" | head -5 | grep .; then
  echo "the payload still names the build directory: it would not be relocatable" >&2; exit 1
fi

ARCHIVE="hermes-runtime-$OS-$ARCH.tar.zst"
UNPACKED_BYTES="$(du -sk "$PAYLOAD" | cut -f1)"; UNPACKED_BYTES=$((UNPACKED_BYTES * 1024))
ENTRIES="$(find "$PAYLOAD" | wc -l | tr -d ' ')"
"$TAR" --sort=name --mtime='@0' --owner=0 --group=0 --numeric-owner -C "$PAYLOAD" -cf - . \
  | zstd -19 -T0 -q -f -o "$OUT/$ARCHIVE"
SHA="$(sha256 "$OUT/$ARCHIVE")"
SIZE="$(wc -c <"$OUT/$ARCHIVE" | tr -d ' ')"

"$BOOT_PYTHON" - "$OUT/runtime.json" <<PY
import json, sys
json.dump({
    "schema": 1,
    "hermes_version": "$VERSION",
    "hermes_tag": "$HERMES_TAG",
    "hermes_commit": "$COMMIT",
    "python_version": "$PY_VERSION",
    "target": "$TARGET",
    "hermes": "$HERMES_CMD",
    "python": "$PY_REL",
    "os": "$OS",
    "arch": "$ARCH",
    "extras": "$EXTRAS".split(",") if "$EXTRAS" else [],
    "plugins": json.loads(r"""$PLUGINS_JSON"""),
    "archive": {"name": "$ARCHIVE", "sha256": "$SHA", "size": $SIZE},
    "unpacked_size": $UNPACKED_BYTES,
    "entries": $ENTRIES,
}, open(sys.argv[1], "w"), indent=2)
open(sys.argv[1], "a").write("\n")
PY
echo "built $OUT/$ARCHIVE ($SIZE bytes, sha256 $SHA, unpacked about $UNPACKED_BYTES bytes)"
