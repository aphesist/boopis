Start by reading `/tmp/claude-0/s/179877145151/scratchpad/briefs/stoppers-common.md`: it holds the rules, the evidence, what "done" means and the report format, and everything in it binds you. **The report that matters now is the second recorded pass**, `/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-d96120c3/REPORT.md` (stills in its `stills/`, recordings in `pass/`); its build is CI's of `d96120c3`, one small fix behind today's `integration`. One rule repeated here because every brief must say it: kill only the process ids you recorded yourself, and never one at or below 1.

**You are a builder. Your slice is `next-reopen`** (worktree `wt/next-reopen`, branch `work/next-reopen`, report folder `reports/next-reopen`). **This is the one fault that stands between the owner and a build tonight**: the tester's verdict was "No, but one fix away from yes", and this is the fix.

## The fault (N1 in the report)

**Every governed session refuses every message after a relaunch or after the engine restarts.** A person works in a session on Supervised, which is the default; they quit, open the app the next day and write in yesterday's session; every message is answered with "Governed mode runs only on frontier models (...), and this session runs opus, which is not one: it is not in a family on that list." New sessions work. It happened every time, in both homes the tester tried (`stills/N1-governed-session-after-relaunch.png`, runs `s1` at 281 to 365 s and `gov-new` at 106 s), and the build the owner has does it too (`gov19`, `gov872`).

The tester's reading of the code, **which is a lead and not a finding**: the plugin knows the name "opus" as a frontier model only together with its provider; a reopened session has the model and no provider; and the place that fills the provider in runs after an answered call, which a refused turn never reaches (`plugins/boopis/hooks.py:253` and `:504`, `frontier.py`, `_resolve_alias`). The tester used a stand-in for Claude and could not prove it with the real one.

## What "done" is

1. **Reproduce it and find the true cause**, in the plugin and in what the host and the UI hand over when a session is picked up again (the sessions slice changed re-attaching today: `apps/desktop/ui/src/host/live/session-*.ts`, and the host; read `git log 7136cd6e..integration -- apps/desktop/ui/src/host/live plugins/boopis/hooks.py plugins/boopis/frontier.py`). Say whether a real Claude sign-in would meet it too, from the code: which provider name a real session carries at create and at reopen, for each way to have Claude (the subscription through the bundled plugin, an API key) and for the other providers.
2. **Fix it at the cause: a session that is picked up again is known for what it is**, provider and model, exactly as at `session.create` (the repository's rule: a session's toolsets, skills and system prompt stay as they were then; so does what it runs on). **Do not loosen the check.** A governed session on a model that is not frontier is refused, and a session whose model cannot be told is refused too: that is the rule, and the owner confirmed today that a lesser model may not run governed work. The fix makes the model known; it never makes "unknown" pass.
3. **A session that really cannot run governed work says so in words a person can act on**, as the app's line, not as if the agent had said it (the still shows the refusal in the agent's bubble).
4. **N4, the same family:** with no model set up, the new-session page shows a model called "smart" and answers "Not sent. Supervised is not available." (`stills/N4-no-model.png`). It names the wrong cause. Say what is true: there is no model, and where to add one.
5. Tests that fail first: a governed session, a relaunch, a message answered; the same after the engine dies and comes back; for each provider's alias in `plugins/boopis/data/frontier-models.json` and `claude-models.json`. And the end-to-end test of a governed session on a non-frontier model must still refuse.

## Showing it

In the real app, on a build with your change: a Supervised session answers; quit; relaunch; the same session answers again; kill the engine under it (`reports/realpass-872e784e/scripts/killengine.sh`); it answers again. A recording and stills, and your own look at them. Then say plainly what only the owner's real Claude sign-in can show, and the one thing he should try first.

## Not yours

A Supervised worker that cannot ship, and the engine's note shown as the person's message, belong to `next-sessions`, which starts beside you: stay out of `policy/careful.py` and `governance/`, and say where your change meets theirs. The policy's denied-read check has a builder (`work/next-policy`).

Aim for two hours. This is the slice I am waiting for.
