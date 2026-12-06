J6 and J7, Chromium, 12 interleaved rounds a side (odd rounds base first), fe40ddc9 (base) against 973a80c6 (head), one run each.
<side>-<round>/journeys-chromium.json is tests/perf/run.mjs's output, run.txt its log; rounds.txt gives each run's load before and after.
rounds.sh made them ($S: a scratch folder holding dist-base and dist-head builds); summary.mjs prints the medians, IQRs and Mann-Whitney z (z > 0: head lower).
