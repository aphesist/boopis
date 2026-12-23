#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Cross-build the Windows x64 installer of boopis on Linux, with SHA256SUMS beside it, in dist/windows/.

  XWIN_ACCEPT_LICENSE=1 scripts/build-windows.sh [--out <dir>] [--runtime <dir>] [--skip-runtime] [--xwin-cache <dir>]

XWIN_ACCEPT_LICENSE=1 says you have read Microsoft's licence for the C runtime and Windows SDK, which xwin
downloads: https://go.microsoft.com/fwlink/?LinkId=2086102

Needs a Rust toolchain with the x86_64-pc-windows-msvc target, cargo-xwin, clang-cl, lld-link, llvm-rc,
makensis, node, pnpm, uv, git, curl, GNU tar, zstd, 7z, file, and Pillow to check the installer's bitmaps.
Disk: about 0.6 GB of xwin cache, 1 to 2 GB of cargo output and 0.7 GB for the runtime and installer.
Nothing is deleted. See docs/RELEASING.md, "Windows".
USAGE
}

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TRIPLE=x86_64-pc-windows-msvc
OUT="$ROOT/dist/windows"
RUNTIME="$ROOT/dist/runtime-windows"
SKIP_RUNTIME=0
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="$2"; shift 2 ;;
    --runtime) RUNTIME="$2"; SKIP_RUNTIME=1; shift 2 ;;
    --skip-runtime) SKIP_RUNTIME=1; shift ;;
    --xwin-cache) export XWIN_CACHE_DIR="$2"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ "$(uname -s)" = Linux ] || { echo "this cross-builds on Linux; on Windows use the release.yml job" >&2; exit 1; }
[ "${XWIN_ACCEPT_LICENSE:-}" = 1 ] || {
  echo "Set XWIN_ACCEPT_LICENSE=1 once you have read Microsoft's licence for the C runtime and Windows SDK (see --help)." >&2
  exit 1; }
export XWIN_ACCEPT_LICENSE XWIN_ARCH=x86_64
export CARGO_INCREMENTAL=0 CARGO_PROFILE_RELEASE_DEBUG=0

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing on PATH: $1 ($2)" >&2; missing=1; }; }
missing=0
need cargo "rustup"; need cargo-xwin "cargo install cargo-xwin --locked"; need makensis "apt-get install nsis"
need clang-cl "LLVM's clang-cl; Debian: ln -s /usr/bin/clang-cl-18 somewhere-on-PATH/clang-cl"; need lld-link "apt-get install lld"
need llvm-rc "apt-get install llvm"; need uv "https://docs.astral.sh/uv/"; need pnpm "corepack enable, or npm i -g pnpm@10"
need zstd "apt-get install zstd"; need file "apt-get install file"; need 7z "apt-get install p7zip-full"; need git "git"
need cmake "apt-get install cmake"; need ninja "apt-get install ninja-build"
[ "$missing" = 0 ] || exit 1
rustup target list --installed 2>/dev/null | grep -qx "$TRIPLE" || { echo "rustup target add $TRIPLE" >&2; exit 1; }

VERSION="$(sed -n 's/^ *"version": *"\(.*\)",/\1/p' "$ROOT/apps/desktop/src-tauri/tauri.conf.json" | head -1)"
INSTALLER="boopis_${VERSION}_x64-setup.exe"
TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT/target}"
mkdir -p "$OUT"
df -h "$ROOT" "$TARGET_DIR" 2>/dev/null | sed -n '1,3p' || true

if python3 -c 'import PIL' 2>/dev/null; then
  python3 "$ROOT/packaging/brand/make-installer-images.py" --check
fi

if [ "$SKIP_RUNTIME" = 0 ]; then
  "$ROOT/scripts/build-runtime.sh" --target windows-x86_64 --out "$RUNTIME"
fi
[ -f "$RUNTIME/runtime.json" ] || { echo "no runtime.json in $RUNTIME" >&2; exit 1; }

(cd "$ROOT" && cargo xwin build --release -p hx --target "$TRIPLE")

"$ROOT/scripts/stage-bundle.sh" --target "$TRIPLE" --runtime "$RUNTIME"

(cd "$ROOT/apps/desktop/ui" && pnpm install --frozen-lockfile)
# HAZARD: run from another directory, Tauri's CLI picks another directory for `pnpm --dir ui`.
(cd "$ROOT/apps/desktop/src-tauri" && pnpm dlx @tauri-apps/cli@2 build --runner cargo-xwin --target "$TRIPLE" --bundles nsis \
  --config tauri.bundle.conf.json --config tauri.bundle.windows.conf.json)
BUILT="$TARGET_DIR/$TRIPLE/release/bundle/nsis/$INSTALLER"
[ -f "$BUILT" ] || { echo "the bundler did not make $BUILT" >&2; ls "$TARGET_DIR/$TRIPLE/release/bundle/nsis" >&2 || true; exit 1; }

APP="$TARGET_DIR/$TRIPLE/release/boopis.exe"
HX="$TARGET_DIR/$TRIPLE/release/hx.exe"
for f in "$APP" "$HX"; do
  file "$f" | grep -q 'PE32+ executable.*x86-64' || { echo "not a PE32+ x86-64 file: $f ($(file -b "$f"))" >&2; exit 1; }
done
# HAZARD: an NSIS installer is always a 32-bit x86 PE, also when it installs the x64 app.
file "$BUILT" | grep -q 'PE32 executable.*80386' || { echo "not an NSIS installer: $BUILT ($(file -b "$BUILT"))" >&2; exit 1; }
LIST="$(7z l -ba "$BUILT")"
for want in 'boopis.exe' 'hx.exe' 'plugin/boopis/plugin.yaml' 'runtime/runtime.json' 'runtime/hermes-runtime-windows-x86_64.tar.zst'; do
  printf '%s\n' "$LIST" | tr '\\' '/' | grep -q "$want\$" || { echo "the installer does not hold $want" >&2; exit 1; }
done

cp "$BUILT" "$OUT/$INSTALLER"
(cd "$OUT" && sha256sum "$INSTALLER" > SHA256SUMS)
echo "built $OUT/$INSTALLER ($(wc -c <"$OUT/$INSTALLER") bytes)"
cat "$OUT/SHA256SUMS"
