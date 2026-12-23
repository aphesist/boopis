# A project with no gate command: what is meant, and the owner's choice

**What is meant to happen.** The three governed steps (Supervised, Auto-accept edits, Auto) are contraprova's cascade: the session's model hands work to a worker, the worker ships, and a check command decides whether the change stays. Without that command `ship` and `dispatch` refuse (`plugins/boopis/ship/run.py`, `governance/engine.py`). That is deliberate and I left it.
**What is loose.** His pick of 23 November says a project with no trusted gate "falls back to Supervised and says so", and the board says Supervised "asks before every change". The plugin refuses those changes instead of asking. `docs/FORMS.md` lists a form for a missing gate command and for trusting a project; no code opens one. So the design leaves a new project with one step that can change files: Full access.
**A second loose wire, not changed.** In the first run nobody has a folder, so "How careful" shows the fallback, Supervised, and its countdown saves that as the default. The recorded default is Auto-accept edits. Changing it changes what new sessions start on, so it is his.

## A. boopis proposes the command, the person approves it once (my recommendation)
- The person: on the first change in a project, a card shows the command found in the project (`pytest`, `pnpm test`) in an editable field, and one press trusts it.
- Protects: everything the gate protects today. Nothing runs that the person has not read.
- Costs: the form, a finder for common commands, and an answer for projects with no tests. The biggest piece of work of the four.

## B. Supervised without a gate asks the person for each change
- The person: sees each change as a diff and allows or denies it. Nothing to set up.
- Protects: no write without a yes. No check runs, so a wrong change that looks right gets through.
- Costs: it loosens a refusal in the plugin, and the cascade has no verdict to climb on: one attempt, one model. Needs an ADR.

## C. A field in Settings, Sessions, This project
- The person: types the command and trusts it there.
- Protects: the same as A.
- Costs: little to build, but a person has to know it exists. Good as the second half of A, weak alone.

## D. Leave it, and say so (what this branch does)
- The person: reads that files can't change here, and can pick Full access for that session.
- Protects: nothing is loosened.
- Costs: the only way to work in a new project is the step with no limits, so people will learn to pick it.

**Recommendation: A, with C as the place to change it later.** B is the quickest way to a session that works, if A has to wait.
