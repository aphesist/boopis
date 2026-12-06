J6 and J7, Chromium, 12 interleaved rounds a side (odd rounds base first), fe40ddc9 (base) against 59318144 (head; code b4741d92), one run each.
<side>-<round>/journeys-chromium.json is tests/perf/run.mjs's output, run.log its log; rounds.log gives each run's load before and after.
rounds.sh made them ($BASE: a worktree of fe40ddc9 with its e2e build; head: the repository's own e2e build); summary.mjs prints the medians, IQRs and Mann-Whitney z (z > 0: head lower).
