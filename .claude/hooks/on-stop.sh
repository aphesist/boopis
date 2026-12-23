#!/bin/bash
[ "$CLAUDE_CODE_REMOTE" = "true" ] || exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 2

input=$(cat)
session=$(jq -r '.session_id // "none"' <<<"$input" 2>/dev/null | tr -cd 'A-Za-z0-9_-')
working=$(jq -r '[.background_tasks[]? | select(.type == "subagent" or .type == "teammate" or .type == "workflow")] | length' <<<"$input" 2>/dev/null)
[ "${working:-0}" -gt 0 ] && exit 0

state="${TMPDIR:-/tmp}/boopis-check-${session:-none}"
tree=$( { git rev-parse HEAD; git diff HEAD; git ls-files -o --exclude-standard -z | xargs -0 -r sha256sum; } 2>/dev/null | sha256sum | cut -d' ' -f1)
[ "$(cat "$state.passed" 2>/dev/null)" = "$tree" ] && exit 0
if [ ! -e "$state.passed" ] && [ -z "$(git status --porcelain)" ] && [ -z "$(git rev-list -n 1 HEAD --not --remotes)" ]; then exit 0; fi

if bash scripts/check.sh > "$state.log" 2>&1 < /dev/null; then
  echo "$tree" > "$state.passed"
  : > "$state.tries"
  exit 0
fi

echo try >> "$state.tries"
if [ "$(wc -l < "$state.tries")" -gt 3 ]; then
  : > "$state.tries"
  echo '{"systemMessage": "scripts/check.sh is still failing after three tries. Read its output before you push this branch."}'
  exit 0
fi

echo "scripts/check.sh failed:" >&2
tail -n 80 "$state.log" | tail -c 8000 >&2
echo "If a check is wrong or you can't reach something, don't work around it. Say what's blocking you." >&2
echo "Checks failed"
exit 2
