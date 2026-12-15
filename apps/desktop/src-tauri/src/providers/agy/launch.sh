#!/bin/sh
# boopis's launcher for the person's own agy, Google's Antigravity program (ADR-0071).
#
# The engine's antigravity-agy plugin runs this file in agy's place (its ANTIGRAVITY_AGY_COMMAND setting), with the same
# arguments. It runs the real agy with a clean environment: only the variables below, the ones every program boopis starts
# may get (hermes::cli::passes_isolated in the host), so no key or token of any provider reaches agy. agy finds its own login
# where it keeps it (the system keyring, through the session bus). When it cannot find agy it says so and stops: it never
# starts agy with the engine's own environment.
#
# The host writes this file from a template (apps/desktop/src-tauri/src/agy/launch.sh) and fills in the list; it replaces
# any edit.
set -u
set -f

allowed() {
  case $1 in
    @NAMES@) return 0 ;;
    @PREFIXES@) return 0 ;;
  esac
  return 1
}

runnable() {
  [ -f "$1" ] && [ -x "$1" ]
}

# agy where the engine's PATH has it, then where Google's installer puts it (~/.local/bin/agy); absolute folders only
agy=
old_ifs=$IFS
IFS=:
for dir in ${PATH-}; do
  case $dir in
    /*) runnable "$dir/agy" && { agy=$dir/agy; break; } ;;
  esac
done
IFS=$old_ifs
if [ -z "$agy" ]; then
  case ${HOME-} in
    /*) runnable "$HOME/.local/bin/agy" && agy=$HOME/.local/bin/agy ;;
  esac
fi
if [ -z "$agy" ]; then
  echo "boopis found no agy program on this computer. Install Google's Antigravity CLI, then choose Check again in Settings, Models." >&2
  exit 127
fi
case $agy in
  *=*)
    echo "boopis cannot start agy from a folder whose name holds an equals sign: $agy" >&2
    exit 126
    ;;
esac

# the allowed variables, as NAME=value, after the arguments; then agy; then the arguments are moved behind it
count=$#
names=$(awk 'BEGIN { for (k in ENVIRON) print k }')
while IFS= read -r name; do
  case $name in
    '' | [0-9]* | *[!A-Za-z0-9_]*) continue ;;
  esac
  allowed "$name" || continue
  value=
  eval "value=\${$name-}"
  set -- "$@" "$name=$value"
done <<END_OF_NAMES
$names
END_OF_NAMES
set -- "$@" "$agy"
i=0
while [ "$i" -lt "$count" ]; do
  arg=$1
  shift
  set -- "$@" "$arg"
  i=$((i + 1))
done
exec /usr/bin/env -i "$@"
