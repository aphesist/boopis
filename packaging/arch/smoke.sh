#!/usr/bin/env bash
set -euo pipefail

PLUGIN=boopis
RUNTIME_ARCHIVE=hermes-runtime-linux-x86_64.tar.zst

REPO="${1:-.}"
BIN=/usr/bin/boopis
LIB=/usr/lib/boopis
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok:   $*"; }

[ -x "$BIN" ] || fail "$BIN is not installed"
ok "$BIN is installed ($(pacman -Q boopis))"

for f in "$LIB/hx" "$LIB/plugin/$PLUGIN/plugin.yaml" "$LIB/runtime/runtime.json" "$LIB/runtime/$RUNTIME_ARCHIVE" \
  /usr/share/applications/boopis.desktop /usr/share/icons/hicolor/256x256/apps/boopis.png \
  /usr/share/icons/hicolor/256x256/apps/boopis-dark.png /usr/share/icons/hicolor/symbolic/apps/boopis-symbolic.svg \
  /usr/share/licenses/boopis/NOTICE /usr/share/licenses/boopis/hermes-agent-LICENSE; do
  [ -f "$f" ] || fail "missing $f"
done
[ "$(stat -c %a "$LIB/hx")" = 755 ] || fail "$LIB/hx is not executable"
if [ -e /usr/bin/hx ] && [ "$(pacman -Qoq /usr/bin/hx 2>/dev/null)" = boopis ]; then fail "hx must not be in /usr/bin (Helix owns that name)"; fi
ok "binary, hx, plugin, runtime, desktop entry, icons and licences are in place"
icon="$(sed -n 's/^Icon=//p' /usr/share/applications/boopis.desktop)"
case "$icon" in /*) [ -f "$icon" ] || fail "the menu entry's icon $icon does not exist" ;; *) fail "the menu entry's Icon= is not an absolute path: $icon" ;; esac
ok "the menu entry's icon is $icon"

want="$(sed -n 's/.*"sha256": *"\([0-9a-f]*\)".*/\1/p' "$LIB/runtime/runtime.json")"
have="$(sha256sum "$LIB/runtime/$RUNTIME_ARCHIVE" | cut -d' ' -f1)"
[ "$want" = "$have" ] || fail "the runtime archive has sha256 $have, runtime.json says $want"
ok "the Hermes runtime archive matches runtime.json ($(stat -c %s "$LIB/runtime/$RUNTIME_ARCHIVE") bytes)"

if ldd "$BIN" | grep 'not found'; then fail "libraries above are missing (the package's depends is incomplete)"; fi
webkit="$(ldd "$BIN" | awk '$1 ~ /^libwebkit2gtk-4\.1\.so/ {print $3}')"
[ -n "$webkit" ] || fail "$BIN does not link libwebkit2gtk-4.1"
case "$(readlink -f "$webkit")" in /usr/lib/*) ok "links the system's $webkit" ;; *) fail "libwebkit2gtk resolves to $webkit, not /usr/lib" ;; esac
if find "$LIB" \( -name 'libwebkit2gtk*' -o -name 'libjavascriptcoregtk*' -o -name 'WebKit*Process' \) | grep .; then
  fail "the package carries a WebKitGTK"
fi
ok "no WebKitGTK is carried"
if ldd "$LIB/hx" | grep 'not found'; then fail "hx has unresolved libraries"; fi
ok "hx resolves its libraries"

wk="$(pacman -Q webkit2gtk-4.1 | cut -d' ' -f2)"
if [ "$(printf '%s\n2.54.2\n' "${wk%%-*}" | sort -V | head -1)" = 2.54.2 ]; then ok "WebKitGTK $wk (2.54.2 or later)"
else echo "::warning::WebKitGTK $wk is older than 2.54.2 (the NVIDIA explicit-sync fix)"; fi

if grep -rqF '"--version"' "$REPO/apps/desktop/src-tauri/src" 2>/dev/null; then
  out="$(env -u DISPLAY -u WAYLAND_DISPLAY timeout 30 "$BIN" --version)" || fail "boopis --version failed"
  ver="$(pacman -Q boopis | cut -d' ' -f2)"
  case "$out" in *"${ver%%-*}"*) ok "boopis --version: $out" ;; *) fail "boopis --version printed '$out', not the version ${ver%%-*}" ;; esac
else
  ok "no command-line handling in this build: the links above are the start check"
fi

pacman -Qkk boopis >/dev/null || fail "pacman -Qkk reports altered files"
ok "pacman -Qkk is clean"
