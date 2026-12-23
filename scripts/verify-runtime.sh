#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Prove the Hermes runtime archive is relocatable: unpack it into two unrelated directories and run it from each
with an empty environment and a private HERMES_HOME (Linux and macOS).

  scripts/verify-runtime.sh <dir holding runtime.json and the archive> [--keep]

--keep leaves the unpacked copies behind.
USAGE
}
case "${1:-}" in -h | --help) usage; exit 0 ;; esac

SRC="${1:?usage: verify-runtime.sh <runtime dir> [--keep]}"
KEEP="${2:-}"
SRC="$(cd "$SRC" && pwd)"
ARCHIVE="$SRC/$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["archive"]["name"])' "$SRC/runtime.json")"
WANT="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["archive"]["sha256"])' "$SRC/runtime.json")"
HERMES_REL="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["hermes"])' "$SRC/runtime.json")"
if command -v sha256sum >/dev/null; then GOT="$(sha256sum "$ARCHIVE" | cut -d' ' -f1)"; else GOT="$(shasum -a 256 "$ARCHIVE" | cut -d' ' -f1)"; fi
[ "$GOT" = "$WANT" ] || { echo "the archive does not match runtime.json ($GOT)" >&2; exit 1; }

# HAZARD: macOS's temporary folder sits behind a link (/var to /private/var), and Hermes reports the real path.
WORK="$(cd "$(mktemp -d)" && pwd -P)"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ "$KEEP" = --keep ] || trap 'rm -rf "$WORK"' EXIT
A="$WORK/A/x"
B="$WORK/B/deeper/path with space"
mkdir -p "$A" "$B"
zstd -d -q -c "$ARCHIVE" | tar -x -C "$A"
zstd -d -q -c "$ARCHIVE" | tar -x -C "$B"

for COPY in "$A" "$B"; do
  echo "== $COPY"
  HOME_DIR="$WORK/home-$(basename "$COPY" | tr -c 'A-Za-z0-9' _)"
  mkdir -p "$HOME_DIR/home"
  run() { env -i PATH=/usr/bin:/bin HOME="$HOME_DIR/home" HERMES_HOME="$HOME_DIR/hh" "$@"; }
  out="$(run "$COPY/$HERMES_REL" --version 2>/dev/null)"
  echo "$out" | head -3
  echo "$out" | grep -qF "Install directory: $COPY/hermes-agent" || { echo "Hermes does not see its own location" >&2; exit 1; }
  if [ -d "$COPY/bytecode" ]; then
    CACHE="$HOME_DIR/pycache"
    mkdir -p "$CACHE$(dirname "$COPY")"
    cp -R "$COPY/bytecode" "$CACHE$COPY"
    touch "$HOME_DIR/placed"
    run PYTHONPYCACHEPREFIX="$CACHE" "$COPY/$HERMES_REL" --version >/dev/null 2>&1
    again="$(find "$CACHE$COPY" -name '*.pyc' -newer "$HOME_DIR/placed" | head -5)"
    [ -z "$again" ] || { echo "the carried bytecode was not used, or lacks these:" >&2; echo "$again" >&2; exit 1; }
    echo "the first start's $(find "$COPY/bytecode" -name '*.pyc' | wc -l | tr -d ' ') compiled modules are used as they are"
  elif [ "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["os"])' "$SRC/runtime.json")" != windows ]; then
    echo "the archive carries no compiled Python" >&2; exit 1
  fi
  PY="$COPY/$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["python"])' "$SRC/runtime.json")"
  run "$PY" -I -c 'import sys, ssl, sqlite3, ctypes, zlib, bz2, lzma, hashlib; print("python", sys.version.split()[0], "prefix", sys.prefix)'
  if run "$COPY/$HERMES_REL" update >/dev/null 2>&1; then echo "hermes update must refuse in the bundle" >&2; exit 1; fi
  if command -v ldd >/dev/null; then
    missing=0
    while IFS= read -r f; do
      if ldd "$f" 2>/dev/null | grep -q 'not found'; then echo "unresolved: $f"; ldd "$f" | grep 'not found'; missing=1; fi
    done < <(find "$COPY" -type f \( -name '*.so' -o -name '*.so.*' -o -perm -u+x \) -exec sh -c 'for f; do head -c4 "$f" | grep -q "^.ELF" && echo "$f"; done' _ {} +)
    [ "$missing" = 0 ] || exit 1
    echo "every ELF file resolves its libraries"
  fi
  if [ "$(uname -s)" = Darwin ]; then
    "$ROOT/scripts/macos-codesign.sh" --verify "$COPY"
    linked=""
    while IFS= read -r -d '' f; do
      id="$(otool -arch "$(uname -m)" -D "$f" 2>/dev/null | tail -n +2)"
      while read -r dep _; do
        [ -n "$dep" ] && [ "$dep" != "$id" ] || continue
        case "$dep" in /usr/lib/* | /System/* | @rpath/* | @loader_path/* | @executable_path/*) ;; *) linked+="$f: $dep"$'\n' ;; esac
      done < <(otool -arch "$(uname -m)" -L "$f" 2>/dev/null | tail -n +2)
    done < <(find "$COPY" -type f \( -name '*.so' -o -name '*.dylib' -o -perm -u+x \) -print0)
    [ -z "$linked" ] || { echo "linked by an absolute path outside the system:" >&2; printf '%s' "$linked" | head -20 >&2; exit 1; }
    echo "every Mach-O file links only the system and its own tree"
  fi
  [ ! -e "$HOME_DIR/home/.hermes" ] || { echo "a ~/.hermes appeared in the scratch HOME" >&2; exit 1; }
done

find "$A" "$B" -name __pycache__ -type d -prune -exec rm -rf {} +
diff -r "$A" "$B" >/dev/null || { echo "the two copies differ" >&2; diff -r "$A" "$B" | head >&2; exit 1; }
echo "relocation proven: two paths, one with spaces, identical trees, both run"
[ "$KEEP" != --keep ] || echo "kept in $WORK"
