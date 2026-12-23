#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
UI=apps/desktop/ui
PLUGIN=plugins/boopis
export HX_BIN="${HX_BIN:-$PWD/target/debug/hx}"
[ -x "$HX_BIN" ] || unset HX_BIN
failed=() unfinished=()
log=$(mktemp)
trap 'rm -f "$log"' EXIT

step() {
  local name=$1 start=$SECONDS rc
  shift
  "$@" > "$log" 2>&1 < /dev/null
  rc=$?
  if [ $rc = 0 ]; then
    printf 'ok    %-28s %3ss\n' "$name" $((SECONDS - start))
  elif [ $rc = 124 ]; then
    unfinished+=("$name")
    printf 'time  %-28s %3ss\n' "$name" $((SECONDS - start))
  else
    failed+=("$name")
    printf 'FAIL  %-28s %3ss\n' "$name" $((SECONDS - start))
    tail -n 25 "$log" | cut -c1-300 | sed 's/^/      /'
  fi
}
in_dir() { (cd "$1" && shift && "$@"); }
have() { command -v "$1" > /dev/null; }

oldest=$(git rev-list HEAD --not --remotes | tail -n 1)
base=HEAD
[ -n "$oldest" ] && git rev-parse -q --verify "$oldest^" > /dev/null && base="$oldest^"
changed=$(git diff --name-only "$base"; git ls-files -o --exclude-standard)
touches() { grep -qE "$1" <<< "$changed"; }

have uv || { echo "scripts/check.sh needs uv, cargo, node and pnpm"; exit 1; }
if ! have shellcheck && [ "$(id -u)" = 0 ]; then apt-get install -y -q shellcheck > /dev/null 2>&1; fi
if [ ! -d "$UI/node_modules" ] || [ "$UI/pnpm-lock.yaml" -nt "$UI/node_modules/.modules.yaml" ]; then
  step "pnpm install" in_dir $UI pnpm install --frozen-lockfile
fi

[ -n "$oldest" ] && step "commits are the owner's" sh scripts/check-commit-identity.sh "$base..HEAD"
step "structure (R12, R13)" node scripts/check-structure.mjs
[ -f scripts/check-comments.mjs ] && step "comments" node scripts/check-comments.mjs
step "shared data copies" bash scripts/sync-shared-data.sh --check
step "hx types" python3 scripts/gen-hx-types.py --check
step "cargo fmt" cargo fmt --all --check
step "ruff" in_dir $PLUGIN uvx ruff check . ../../tests/e2e
step "ruff format" in_dir $PLUGIN uvx ruff format --check . ../../tests/e2e
step "shellcheck" shellcheck scripts/install.sh scripts/embed-brand.sh scripts/test-brand.sh scripts/test-install.sh packaging/server/setup.sh
step "terminal art" bash scripts/test-brand.sh
step "tsc" in_dir $UI pnpm typecheck
step "tokens" in_dir $UI pnpm tokens:check
step "copy" in_dir $UI pnpm copy:check
step "literal values" in_dir $UI node tests/lab/static-scan.mjs
step "node tests" node --test $UI/tests/perf/snap.test.mjs $UI/tests/perf/journey-verdict.test.mjs
step "dead code and copies" node scripts/check-q1.mjs knip jscpd
step "UI guards" in_dir $UI pnpm exec vitest run src/guards src/copy.test.ts src/engine-words.test.ts --reporter=dot

if touches "^$UI/"; then
  step "UI tests for the change" in_dir $UI timeout 60 pnpm exec vitest run --changed "$(git rev-parse "$base")" --reporter=dot
fi
if touches "^($PLUGIN|tests/e2e|apps/shared|crates/hx-proto)/"; then
  step "pyright" in_dir $PLUGIN uvx --python 3.13 --with ruamel.yaml pyright
  step "plugin tests" in_dir $PLUGIN timeout 120 uv run --no-project --python 3.13 --with pytest --with pytest-xdist \
    --with hypothesis --with ruamel.yaml pytest -q tests -n 4 \
    --deselect tests/test_ledger.py::test_append_is_contraprovas_envelope_and_verifies_with_its_cli
fi

echo
touches '\.rs$|Cargo\.(toml|lock)$' && echo "not run: clippy and the Rust tests. Run the changed crate's own; ci.yml runs the workspace."
[ ${#unfinished[@]} -gt 0 ] && echo "not finished in time, so not checked: ${unfinished[*]}"
if [ ${#failed[@]} -gt 0 ]; then printf 'failed: %s\n' "${failed[@]}"; exit 1; fi
echo "passed in ${SECONDS}s"
