#!/usr/bin/env bash
# Walk the first run on a LOCAL build of a worktree, before any installer is built:
#   realapp/local.sh <worktree> [walk.py options, e.g. --paths untouched --jobs 3]
# 1. copies the worktree's tracked files (the committed tree plus uncommitted changes to tracked files; `git ls-files`) to
#    realapp/src-<name>, so nothing is written into the worktree
# 2. builds its UI the way the release does (tauri.conf.json beforeBuildCommand: `pnpm --dir ui build:desktop` -> apps/desktop/ui/dist,
#    which is frontendDist), with the worktree's own node_modules (or w33-repass's when it has none)
# 3. builds the host with the UI embedded: `cargo build -p boopis-host --bin boopis --features tauri/custom-protocol` (what the
#    Tauri CLI adds for a release build), debug, in realapp/target (CARGO_TARGET_DIR), offline
# 4. runs walk.py on that binary (BOOPIS_HERMES=existing and the engine stack, as smoke_desktop.py does)
# The binary uses the system's WebKitGTK (2.52 here), not the 2.50.4 an AppImage bundles.
set -euo pipefail
R="$(cd "$(dirname "$0")" && pwd)"
WT="$(cd "${1:?usage: local.sh <worktree> [walk options]}" && pwd)"; shift
NAME="$(basename "$WT")"
SRC="$R/src-$NAME"
echo "== copying $WT -> $SRC"
mkdir -p "$SRC"
(cd "$WT" && git ls-files -z --cached --others --exclude-standard | grep -zv '^apps/desktop/ui/node_modules/' | tar --null --ignore-failed-read -T - -cf - | tar -x -C "$SRC")
NM="$WT/apps/desktop/ui/node_modules"; [ -d "$NM" ] || NM=/home/user/hx-wt/w33-repass/apps/desktop/ui/node_modules
[ -e "$SRC/apps/desktop/ui/node_modules" ] || ln -s "$NM" "$SRC/apps/desktop/ui/node_modules"
echo "== UI (pnpm build:desktop)"
(cd "$SRC/apps/desktop/ui" && pnpm build:desktop >"$R/ui-build-$NAME.log" 2>&1) || { tail -30 "$R/ui-build-$NAME.log"; exit 2; }
echo "== host (cargo build, custom-protocol)"
(cd "$SRC" && CARGO_TARGET_DIR="$R/target" cargo build -p boopis-host --bin boopis --features tauri/custom-protocol -j 3 --offline >"$R/cargo-build-$NAME.log" 2>&1) \
  || { tail -30 "$R/cargo-build-$NAME.log"; exit 2; }
echo "== walk"
HX_REPO="$SRC" exec python3 -I "$R/walk.py" "$R/target/debug/boopis" --out "$R/shots/local-$NAME" "$@"
