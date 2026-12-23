#!/usr/bin/env bash
set -eu
set -o pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
brand=$root/packaging/brand
fail=0

for golden in "$brand"/golden/*.txt; do
  name=$(basename "$golden" .txt)
  IFS=. read -r scene second third <<<"$name"
  if [ -n "${third:-}" ]; then frame=${second#f} level=$third; else frame=-1 level=$second; fi
  if awk -v mode="$level" -v scene="$scene" -v frame="$frame" -f "$brand/render.awk" <"$brand/boopis.art" | cmp -s - "$golden"; then
    echo "ok   $name"
  else
    echo "FAIL $name: awk draws something else than the host" >&2
    fail=1
  fi
done

[ "$(awk -v text=compact -f "$brand/render.awk" <"$brand/boopis.art")" = "b●●pis" ] || { echo "FAIL compact text" >&2; fail=1; }
[ "$(awk -v mode=truecolor -v color=moss -f "$brand/render.awk" <"$brand/boopis.art")" = "38;2;47;210;106" ] || { echo "FAIL moss" >&2; fail=1; }
[ "$(awk -v mode=16 -v color=nina -f "$brand/render.awk" <"$brand/boopis.art")" = "91" ] || { echo "FAIL nina at 16 colours" >&2; fail=1; }

"$root/scripts/embed-brand.sh" --check || fail=1

copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
for file in scripts/install.sh scripts/install.ps1 packaging/arch/boopis.install; do
  for marker in '>>>' '<<<'; do
    rm -rf "${copy:?}"/*
    mkdir -p "$copy/scripts"
    cp "$root"/scripts/embed-brand.sh "$root"/scripts/install.sh "$root"/scripts/install.ps1 "$copy/scripts/"
    cp -R "$root/packaging" "$copy/packaging"
    grep -v "^# $marker \(brand\|banner\)" "$root/$file" >"$copy/$file"
    if "$copy/scripts/embed-brand.sh" --check >/dev/null 2>&1; then
      echo "FAIL embed-brand.sh --check passes when $file has lost its '$marker' marker" >&2
      fail=1
    else
      echo "ok   $file without its '$marker' marker is refused"
    fi
  done
done

for f in "$root/packaging/brand/render.ps1" "$root/scripts/install.ps1"; do
  if LC_ALL=C grep -q '[^[:print:][:space:]]' "$f"; then
    echo "FAIL $(basename "$f") has a byte outside ASCII, which Windows PowerShell 5.1 misreads without a byte-order mark" >&2
    fail=1
  else
    echo "ok   $(basename "$f") is ASCII"
  fi
done

for f in "$root/scripts/install.sh" "$root/scripts/install.ps1" "$root/packaging/arch/boopis.desktop" "$root/packaging/arch/boopis.install"; do
  if grep -n -i 'hermes' "$f" | grep -v -E '^[0-9]+:[[:space:]]*#' >/dev/null; then
    echo "FAIL $(basename "$f") names the engine (ADR-0031):" >&2
    grep -n -i 'hermes' "$f" | grep -v -E '^[0-9]+:[[:space:]]*#' >&2
    fail=1
  else
    echo "ok   $(basename "$f") never names the engine"
  fi
done
if grep -E '^pkgdesc=' "$root/packaging/arch/PKGBUILD" | grep -q -i 'hermes'; then
  echo "FAIL the package description names the engine (ADR-0031)" >&2; fail=1
else
  echo "ok   the package description never names the engine"
fi
exit "$fail"
