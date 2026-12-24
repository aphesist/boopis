# Fifth recorded pass: the third build, over everything since the one the owner has

The owner has the build of `6be29396` (your fourth pass: "yes, send it"). This pass decides whether
a third build goes to him. Same rules as your earlier passes (you change nothing in the repository;
app runs under the shared lock and with `nice`; kill only process ids you recorded yourself, never
one at or below 1; test homes deleted by literal path after each run, in a command of its own; no
real name or account anywhere; if a guard or a permission refuses something, stop that line and say
so; never read or set git's hooks path).

**The build:** head `39658629` of `w33/repass`. CI run 51586128951 on it is green in all 30 jobs
(the Rust job ran 67 test binaries, 2,474 tests; 0 screenshot differences). Its app image is the
artifact `ci-appimage` of that run: download it into a new folder of its own under your report
folder and unpack it yourself. Report folder: `/tmp/claude-0/s/179877145151/scratchpad/reports/realpass-6/`.
The old build for the update: your own copy of `6be29396`'s image if you kept one, else the
artifact `ci-appimage` of run 51524788088.

**What changed since `6be29396`** (`git log 6be29396..39658629` in
`/tmp/claude-0/s/179877145151/scratchpad/wt/integration`):
- **A worker's question, the follow-up to your fourth pass** (the builder's account, a claim:
  "Follow-up" in `reports/next-sessions/REPORT.md`): quitting with a question open no longer costs
  the next start 30 s; Stop shows "stopping" at once; a question that was stopped or not answered
  keeps its row and its change ("Stopped 07:15", "No answer 07:20", "Allowed once 09:43"); no key
  rewrites how a question ended (in the build the owner has, Escape or x on an answered question's
  row turns it into "Denied" on screen); several files are headed "3 files +404 −1"; a change too
  long to keep says "There were too many lines to show them again."; a stop that did not arrive
  says "Stop did not reach it." Stills of these states from the lab: `reports/next-sessions/follow-up/sheets/`.
- **Fourteen fixes in the sandbox, the file transaction and the host's operations** (accounts and
  reviews: `reports/crates-faults/`): who the sandbox's private channel serves (the plugin's
  code-running kernel uses it), what the sandbox reports, the journal's key when two first
  transactions start together, the host's run table (a bot's or a room's say, run and stop go
  through it). On an ordinary Linux these must change nothing a person sees.
- **The Rust crates carry no comments** (no behaviour meant to change).

## In this order

1. **The owner's first minutes with this build:** a home made and used with `6be29396`, a
   Supervised session with a worker's question answered in it, the engine still running; then this
   build over it. What the launch shows and how long; the app as he left it; the old question's
   row and what it now says; a message written at once.
2. **The follow-up's seven states in the real app**, each made to happen, not looked up: the
   several-files question; allow once, then press Escape and x with the focus in that row and in
   the others (does any row change what it says?); Stop while the worker waits, and during the
   gate; nobody answering; the app quit with a question open, then the next start timed (three
   times) and what the thread says; a relaunch with ended questions; a change of several hundred
   lines after a relaunch. Judge the words and the layout as a person would.
3. **Code run in the sandbox, end to end:** a Supervised session whose worker runs code (the
   stand-in can be made to call the code-running tool: see how the real-engine test
   `tests/e2e/test_exec_worker_e2e.py` drives it); the same on Full access; a ship and an Undo; a
   gate that fails and one that passes; two sessions started at the same moment in one project
   that both ship.
4. **Bots through the house:** a bot made to say and to run, a room with two bots, a mention, a
   stop of a running bot, a relaunch in the middle of a run.
5. **The page dies** (new: CI lost its window twice today, and the builder who looked into it says
   the page process died and the app reloads by itself). From the pid of the app you started, find
   its WebKit page process and end it (it is a process you started): once while a session is
   idle, once four seconds after sending a message, once the moment a message is sent. What the
   person sees each time, how long until the window is back, what the notice says, and whether
   the message and the reply are there afterwards. Say plainly whether anything is lost.
6. **Nothing else broke:** one run each of what your earlier passes found good (first run on a
   new home with its times; Skip setup; a session on Full access; the Store: browse, search,
   install Superpowers, remove it; Settings' pages; Find; the palette; a connector added and
   tested; the engine stopped under a session; the title at 960 px).
7. **Timings** with the load: hello, the model's wait, Skip, one bot's build, a relaunch, the
   update of item 1, the start after a quit with a question open.

## The report

`REPORT.md` in your folder: the verdict in its first line (**yes, send it**, or **no** and the one
or two things that make it no); then each item in a few lines with where to look; what is new and
bad, worst first, each marked old or new against `6be29396`; what you did not reach; what only his
machine can show. Then which recording to watch first. Final message at most 25 lines. Aim for two
hours. Two other agents are editing the UI's comments on this machine and one is rebuilding the
host: timings taken while the load is above 3 are marked as such.
