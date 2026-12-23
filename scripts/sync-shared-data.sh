#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Copy the shared data files into the plugin package, so the plugin installs standalone.
Edit the source, never the copy.

  scripts/sync-shared-data.sh           copy every source that exists
  scripts/sync-shared-data.sh --check   fail if a copy differs from its source, or a source is gone
USAGE
}
case "${1:-}" in -h | --help) usage; exit 0 ;; esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/plugins/boopis/data"
# HAZARD: the engine's plugin security scan flags hx-pack's redact.rules.json for its examples, so it is not copied.
FILES=(
  "crates/hx-proto/errors.json:required"
  "crates/hx-txn/protected.default.json:required"
  "crates/hx-proto/secret-refs.json:required"
  "apps/shared/data/model-names.json:required"
  "crates/hx-pack/never_pack.json:required"
  "apps/shared/data/frontier-models.json:required"
  "apps/shared/data/claude-models.json:required"
  "apps/shared/data/providers.json:required"
  "apps/shared/data/tool-args.json:required"
  "apps/shared/data/default-rules.json:required"
  "apps/shared/data/blanks.json:required"
  "apps/shared/data/home-places.json:required"
)

mode="copy"
[ "${1:-}" = "--check" ] && mode="check"
bad=0
mkdir -p "$DEST"
for entry in "${FILES[@]}"; do
  src="${entry%%:*}"; kind="${entry##*:}"
  name="$(basename "$src")"
  if [ ! -f "$ROOT/$src" ]; then
    if [ "$kind" = "optional" ] && [ ! -f "$DEST/$name" ]; then continue; fi
    echo "source missing: $src" >&2; bad=1; continue
  fi
  if [ "$mode" = "copy" ]; then
    cp "$ROOT/$src" "$DEST/$name"
    echo "copied $src"
  elif ! cmp -s "$ROOT/$src" "$DEST/$name"; then
    echo "DIFFERS: ${DEST#"$ROOT"/}/$name is not a copy of $src (run scripts/sync-shared-data.sh)" >&2; bad=1
  fi
done
[ "$mode" = "check" ] && [ "$bad" = 0 ] && echo "shared data copies match their sources"
exit "$bad"
