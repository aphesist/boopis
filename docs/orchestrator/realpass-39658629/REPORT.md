# Fifth pass: yes, send it

Build `39658629` (CI run 51586128951, green). Compared with `6be29396`, the build he has. Stand-in Claude throughout.

All five faults of the fourth pass are gone, and I found nothing new and bad. What I list below is old: he has it already.
**The one worth fixing next: when the window's page dies, a message sent in that instant is lost, and the notice says all is as it was.**

The machine was busy: load 8 to 16 for most of the pass. Every time below carries its load.
Recordings: `pass/<run>/pass.mp4`, `sheet-*.jpg` (one frame a second). Stills: `stills/<item>-*.png`.

## 1. His first minutes (`up1`, `up2`)

- A home used with `6be29396`, a question allowed and one stopped in it, the engine still running. This build over it: no first run, nothing held, bot, chats and threads there, "Updated the engine to this version."
- A message written about 2 s after the app opened was answered 1.8 s later, once, no Retry.
- **How long: 65 s (load 15) and 29 s (load 10).** In the first, "Checking that boopis answers" stood 38 s, and for most of that no program was starting or ending. I did not find what it waited for. No code of the setup changed since his build. It did not happen the second time.
- **The old questions' rows are not there.** Under them the worker's row reads as it did: "stopped, It was stopped before you answered.", "done". His build never kept them.

## 2. A worker's question: all as described (`up1`, `q2`)

| State | What I saw |
|---|---|
| Several files | "3 files +404 −1", then their names. The long file is folded and readable to its last line |
| Escape and x in every row, after allow, stop, no answer, and after a relaunch | **No row changes what it says.** x goes to the composer |
| Stop while it waits | "Stopped 13:45" at once, the change still under "What changes", file unchanged |
| Stop during a 14 s gate | "stopping" within 0.3 s. When it turns to "stopped" the change is back out, same bytes |
| Nobody answers | "No answer 13:51" at 300 s, file unchanged |
| **Quit with a question open** | Next start **14.6, 14.5 and 19.5 s**, a plain one 16.0 s (load 14). The 30 s are gone. The thread says "No answer", file unchanged |
| Relaunch | Rows, outcomes and changes are back. A 400-line change is shown whole. A 1,000-line one says "There were too many lines to show them again." |

The words are clear and the rows look right. Two remarks:
- After a quit it says "Nobody answered in time." He quit; time did not run out.
- An ended change of one file needs two presses to read: "What changes", then the file.

## 3. Code in the sandbox (`q2`)

- **Supervised worker:** the whole cell is shown before it runs. It read the project, made two calls at once, ran the tests, and was refused a write outside the project.
- **Full access:** the same cell ran.
- **Gate fails:** "Nothing was kept, and every file is as it was." True by the bytes, for a worker too ("gate failed, Every file was put back.").
- **Ship and Undo:** right in two projects. Undo refuses, with the reason, while another session works in the folder or has changed something after.
- **Two sessions at once in a fresh project:** sent 0.56 s apart, both shipped, nothing lost. One such pair only. I cannot press two sends in the same millisecond, so the shared journal key itself rests on its tests.

## 4. Bots (`b1`): all good

Say, run, a run that asks and is allowed, a new bot, a room where the named bot answers and then both, Stop in a room ("Stopped.") and on a bot in a 40 s command ("The reply was stopped."). A relaunch in the middle of a reply: "kai did not get to answer this.", and Ask again is answered.

## 5. The page dies (`q2`, from 1222 s; `die0.mkv`, `die4th.mkv`)

I ended the page's process four times. The app itself lives on.

| When | Back after | Afterwards |
|---|---|---|
| Idle, words typed but not sent | A few seconds | **The words are gone** |
| 4 s after sending, reply under way | About 5 s at most | Message there, and the reply arrives by itself. Until then nothing says it is working |
| **The moment Enter is pressed** | **1.7 s** | **The message is gone**: not in the thread, never at the engine, not in the composer |
| Fourth time within 3 minutes | 50 s | Nothing lost. **Meanwhile the window looks normal and does nothing** |

- The person sees an empty window, "Getting boopis ready", then the app with: "The window reloaded after its page stopped working, and your sessions are as they were."
- **It opens the newest session, not the one he was in.** With his message gone or elsewhere, he would think more was lost than was.
- So plainly: saved sessions and running replies are safe. Unsent words are lost, and so is a message sent in that instant. For those the notice is not true.
- The waits run from the last recovery (30 s, then 2 min, then 10 min), so a third death came back at once here.
- This code is the same in his build.

## 6. Nothing else broke (`sw`, `new0`, `skn`)

First run on a new home, no problem reported; Skip; the engine stopped under a session, Retry sends once; Find; the palette; all nine Settings pages; a connector added and tested; the Store: browse, search, Superpowers installed and removed; the title at 960 px ends at 596, the pane begins at 604.

## 7. Timings, one sample each unless noted

| | 39658629 | Load | 6be29396, fourth pass (load about 1) |
|---|---|---|---|
| Hello | 8.0 and 10.6 s | 12, 13 | 6.2 and 7.6 s |
| Use Claude, pressed at once | 7.8 s | about 10 | 7.0 s |
| Skip setup | 9.7 s | 13 | 7.5 s |
| One bot's build | 11.6 s | about 10 | 11.6 s |
| Relaunch | 11.5, 11.6, 12.1, 16.0 s | 4 to 14 | 10.1 to 10.8 s |
| Start after a quit with a question open | 14.6, 14.5, 19.5 s | 14 to 16 | **41.4, 40.6 s** |
| The update | 65 and 29 s | 15, 10 | 19.7 s |

On this load I cannot show a small slowdown, and I see no large one.

## Bad things found, worst first: all old

1. A message sent as the page dies is lost without a word, and the notice says otherwise. Unsent words too.
2. After such a reload the newest session opens instead of the one he was in, and a working session is not marked as working.
3. After several deaths the window stands frozen and looks alive.
4. **"ctrl Enter starts it in the background" with another step than the default chosen:** the text stays in the composer, and the step goes back to Supervised. The next thing typed joins the old text. Tried on his build: the same.
5. When a session opens slowly, what is typed meanwhile is split between the old page and the new. On this machine that needed about a second of delay and a script's typing speed.
6. The 38 s wait of item 1: seen once in two updates, on this build. I cannot say whether his has it.

## Not reached

- "Stop did not reach it."
- Two first ships in the very same instant.
- A crash with a bot's chat or a room open.
- Anything on another Linux, where the sandbox changes might show.

## Only his machine can show

A real Claude; whether his page ever dies, and what Hyprland shows then; the sandbox on his kernel; the update's time.

**Watch first:** `pass/q2` from 1222 s (the page dies), then its first 100 s (the questions).

Test homes and app copies are deleted. Nothing I started is running. The repository is unchanged.
