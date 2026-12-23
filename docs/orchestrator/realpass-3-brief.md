# Third recorded pass: short, over what changed, and the update itself

You did the second pass (`reports/realpass-d96120c3/REPORT.md`, verdict "No, but one fix away from yes"). The one fix is merged, with what its builder found on the way. This pass decides whether tonight's build goes to the owner. Same rules as your earlier passes (you change nothing in the repository; app runs under the lock; kill only process ids you recorded yourself, never one at or below 1; test homes deleted by literal path after each run; no real name or account anywhere; if a guard or a permission refuses something, stop that line and say so).

**The build:** CI's AppImage of the head named in the message that brought you here (artifact `ci-appimage` of the run named there). Report folder `/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-3/`, recordings and sheets as before.

**What changed since the build you tested** (`git log d96120c3..<head>` in `/tmp/claude-0/s/179877145151/scratchpad/wt/integration`):
- A window that changes size is not the reader (`c2cce0e4`).
- Governed sessions know what they run on after a restart (`8124f0e0`): the plugin asks the running agent for provider and model; a provider that cannot be told is refused.
- Updates: the engine never keeps the plugin that was replaced under it (`b340999e`).
- A refused turn and a missing model are said by the app, not as the agent's words (`5b3a566d`).
The builder's account is `/tmp/claude-0/s/179877145151/scratchpad/reports/next-reopen/REPORT.md`; treat it as claims.

## In this order

1. **The owner's first five minutes with this build, exactly as he will do it.** He has build 19 installed and used. So: build 19 in a fresh home, first run with the stand-in Claude, a Supervised session in a project with a gate command, one answered message, a bot chat, quit. Then this build over the same home. Launch, open that session and write **at once**, as fast as a person can. What does he see in the first seconds: is the message sent, held, or "Not sent ... Retry"; if Retry shows, press it: does the message go once, twice, or not; is the typed text kept. Does "Updated the engine's plugin to this version." show, where and when. Then the same once more from a fresh home, this time waiting for that line before writing. The builder saw "Not sent. boopis's engine is not answering. Retry" for about 10 s in 2 of 3 runs and did not press Retry.
2. **N1 itself, on this build alone:** a Supervised session answers; quit and launch, it answers; the engine killed under it, it answers; the same for a session that was on Full access and is switched to Supervised after the relaunch, before any message.
3. **A session that may not run governed work:** on a model that is not frontier, under Supervised: the app's line, "How careful", Full access, an answer; quit and launch: the thread read back (the typed message as typed, the line as the app's, no engine name anywhere). On a custom endpoint whose model has a frontier name: refused before and after a relaunch.
4. **No model (N4):** the new-session page, a message, the line, and where "Add a model" leads.
5. **The resize fault:** in a room, a bot's chat and a session, with a reply arriving: a one-frame grow and back, a slow drag, maximise and restore. The thread still follows its end.
6. **Nothing else broke:** one run each, fast, of what the second pass found good: first run from Hello to the app with the stand-in; Skip setup; a mention in a room; the Store's first page and one install card; a connector added and tested; a worker's ship on Auto-accept edits with Undo; the dialogs over Settings; Find; the palette.
7. **Three timings**, one sample each, with the load: Hello, one bot's build, a relaunch.

## The report

`REPORT.md` in the report folder: the verdict in its first line (**yes, send it**, or **no**, and the one or two things that make it no); item 1 as a second-by-second account with stills; then each item in a line or two with where to look; what you did not reach; what only his machine can show. Then tell me which recording to watch first. Final message at most 20 lines. Aim for an hour.
