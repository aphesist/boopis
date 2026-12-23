"""The full pass for the first run as it is now (Hello, the model and its wait, Try it with its marks, the Sessions tour, how careful, the
hand-off, the boopis bot's chat, after Done, a relaunch, the replay), in the packaged app with its bundled engine and a fresh home.

    python3 -I pass2.py <boopis.AppImage | AppRun> --out DIR [variant flags]

Variant flags:
  --try primary|other|skip    Try it: open every mark, pick one, then the primary action (default), the other action, or skip
  --poke                      during the tour, click the locked things (sidebar, tabs, composer, settings, search, +); at how careful
                              pick every row, then Use. Without it the tour and the countdown are left untouched
  --greet yes|what            the greet answer ("what": Tell me what bots are first, then go on)
  --place later|here          the place (here: a stand-in docker whose image takes --docker seconds)
  --docker S                  the stand-in docker's image download time (default 120 with --place here)
  --name offered|typed        the name: the offered row, or typed into the composer
  --fail-enable N             the engine's `plugins enable` fails the first N times on each new bot home (forces Hold to try again)
  --way-out                   on a failed build, take the card's way out ("Just you and me") instead of retrying
  --relaunch                  after Done: quit and start the app again on the same home
  --replay                    after Done: ask the boopis bot to show the tour again
  --hold                      keep the app up at the end (touch DIR/stop)

Writes DIR/pass.mp4 (real speed, 10 fps), DIR/sheet-NN.jpg (1 frame per second, 6 columns, 480 px, time-stamped), DIR/events.jsonl,
DIR/report.md (problems with video times; every wait > 2 s with what the screen showed; presses that did not react in 1 s; cuts and
still stretches from cuts.py), and the logs (host.log, fake-claude.jsonl, hermes-calls.log with --fail-enable).
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from passapp import PassApp  # noqa: E402

PROBE = (HERE / "probe.js").read_text()
VIS = "const vis=(e)=>!!e&&e.getClientRects().length>0&&!e.closest('[hidden]')&&getComputedStyle(e).visibility!=='hidden';"
CENTRE = VIS + "const e=[...document.querySelectorAll(arguments[0])].find(vis); if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]"
SCREEN = VIS + """
const fr=document.querySelector('.hx-first-run');
const bots=document.querySelector('#hx-view-bots.is-active'), canvas=document.querySelector('#hx-view-session.is-active .ss-new__canvas');
const root=fr||bots||canvas||document.body;
const txt=(root.innerText||'').replace(/\\s+/g,' ').trim();
const busy=[...document.querySelectorAll('[aria-busy=true], .k7-spinner, [data-kit~=Spinner], [data-busy], progress, [role=progressbar], .k7-status, .k7-progress')].filter(vis).map(e=>(typeof e.className==='string'?e.className.split(' ')[0]:e.tagName)+':'+(e.innerText||e.getAttribute('aria-label')||e.getAttribute('aria-valuenow')||'').trim().replace(/\\s+/g,' ').slice(0,50));
const app=document.getElementById('hx-app');
return {where: fr?'setup':bots?'bots':canvas?'sessions':'?', text: txt.slice(-420), busy: busy.slice(0,4), tour: canvas?.getAttribute('data-tour')||null,
        lit: app?.getAttribute('data-tour-lit')||null, first: app?.getAttribute('data-first-run')||null};
"""


def sh(cmd: str) -> str:
    return subprocess.run(cmd, shell=True, capture_output=True, text=True).stdout


# the hand-off: the Bots view (its opacity once active), the Bots tab selected, the composer's opacity, its placeholder ('#' while it holds text)
HANDOFF = r"""const op=e=>{let o=1; for(;e&&e.nodeType===1;e=e.parentElement){o*=+getComputedStyle(e).opacity;} return o;};
const v=document.querySelector('#hx-view-bots'); const tab=document.querySelector('#hx-tab-bots');
const act=!!(v&&v.classList.contains('is-active')&&v.getClientRects().length);
const c=v&&v.querySelector('.k7-composer__text'); const cv=(act&&c&&c.getClientRects().length)? Math.round(op(c)*10)/10: 0;
const ph=c? (c.childNodes.length===0? (c.getAttribute('data-placeholder')||''): '#'): '';
return [act? Math.round(op(v)*10)/10: 0, !!(tab&&(tab.getAttribute('aria-selected')==='true'||tab.classList.contains('is-active')||tab.getAttribute('aria-current'))), cv, ph].join('|')"""
# the Settings add: the folded card's text, its word, an Installing line, the result sentence (joined by ¦)
SADD = r"""const p=document.querySelector('#hx-settings-page'); if(!p) return 'nopage';
const cards=[...p.querySelectorAll('[data-kit~="AskCard"]')].filter(e=>e.getClientRects().length);
const fold=cards.map(c=>c.innerText.replace(/\s+/g,' ').trim()).find(t=>/You chose to add/.test(t))||'';
const wc=cards.find(c=>/You chose to add/.test(c.innerText)); const w=wc? ([...wc.querySelectorAll('[data-kit~="StatusWord"], .k7-word, .k7-status-word')].map(e=>e.innerText.trim()).filter(Boolean).pop()||''): '';
const t=p.innerText; const inst=/(^|\n)\s*Installing/.test(t)? '1': '0';
const r=(t.match(/It needs [^.\n]*\.|It did not connect\.|It could not[^.\n]*\./)||[''])[0];
return [fold.slice(0,140), w, inst, r].join('¦')"""

class P:
    def __init__(self, a: PassApp, out: Path, o: argparse.Namespace):
        self.a, self.out, self.o = a, out, o
        self.n = 0
        self.problems: list[str] = []
        self.slow: list[str] = []
        self.notes: list[str] = []

    @property
    def w(self):
        return self.a.wd

    def t(self) -> float:
        return round(self.a.t(), 1)

    def ev(self, kind: str, **kw) -> None:
        e = {"t": self.t(), "kind": kind, **kw}
        with (self.out / "events.jsonl").open("a") as f:
            f.write(json.dumps(e) + "\n")
        print(f"[{e['t']:7.1f}s] {kind}: " + json.dumps(kw)[:280], flush=True)

    def bad(self, what: str) -> None:
        s = self.shot("BAD")
        self.problems.append(f"{self.t():.1f}s {what} ({s})")
        self.ev("BAD", what=what, shot=s)

    def note(self, what: str) -> None:
        self.notes.append(f"{self.t():.1f}s {what}")
        self.ev("NOTE", what=what)

    def shot(self, name: str) -> str:
        self.n += 1
        p = self.out / f"{self.n:02d}-{name}.png"
        disp, _, xauth = self.a.display.partition(" ")
        env = {**os.environ, "DISPLAY": disp, **({"XAUTHORITY": xauth} if xauth else {})}
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-video_size", "1440x900", "-i", disp, "-frames:v", "1", str(p)], env=env, timeout=30, check=False)
        return p.name

    def js(self, s: str, *a: object):
        return self.w.js(s, *a, timeout=60)

    def screen(self) -> dict:
        try:
            return self.js(SCREEN)  # type: ignore[return-value]
        except Exception as e:
            return {"where": "?", "text": repr(e)[:200], "busy": [], "tour": None, "lit": None, "first": None}

    def c(self, sel: str):
        try:
            return self.js(CENTRE, sel)
        except Exception:
            return None

    def mark(self, sel: str, words: str) -> str | None:
        k = f"p{abs(hash((sel, words, time.time()))) % 10**9}"
        ok = self.js(VIS + "const e=[...document.querySelectorAll(arguments[0])].filter(vis).find(e=>e.innerText.replace(/\\s+/g,' ').trim().toLowerCase().startsWith(arguments[1].toLowerCase()));"
                     " if(!e) return false; e.setAttribute('data-pass', arguments[2]); return true", sel, words, k)
        return f'[data-pass="{k}"]' if ok else None

    def wait(self, label: str, done, limit: float, every: float = 0.4):
        t0, seen, last = time.time(), [], None
        while time.time() - t0 < limit:
            try:
                v = done()
            except Exception:
                v = None
            if v:
                took = time.time() - t0
                if took > 2:
                    self.slow.append(f"{self.t() - took:.1f}-{self.t():.1f}s {label} ({took:.1f} s): " + " >> ".join(f"[{x['t']}] {x['text'][-90:]}" + (f" {{{', '.join(x['busy'])[:60]}}}" if x['busy'] else "") for x in seen[-4:]))
                    self.ev("wait", label=label, s=round(took, 1), showed=seen[-6:])
                return v
            s = self.screen()
            key = (s["text"][-200:], tuple(s["busy"]))
            if key != last:
                seen.append({"t": self.t(), "text": s["text"][-200:], "busy": s["busy"]})
                last = key
            time.sleep(every)
        self.ev("wait-timeout", label=label, s=limit, showed=seen[-6:])
        return None

    def act(self, kind: str, c, hold: float = 0.0) -> None:
        acts = [{"type": "pointerMove", "duration": 80, "origin": "viewport", "x": int(c[0]), "y": int(c[1])}, {"type": "pointerDown", "button": 0},
                {"type": "pause", "duration": int(hold * 1000) if hold else 60}, {"type": "pointerUp", "button": 0}]
        if getattr(self.o, "rest_centre", False):
            acts += [{"type": "pointerMove", "duration": 0, "origin": "viewport", "x": 720, "y": 450}]
        self.w.call("POST", self.w.s("/actions"), {"actions": [{"type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"}, "actions": acts}]}, timeout=90)
        self.w.call("DELETE", self.w.s("/actions"))

    def press(self, label: str, sel: str, hold: float = 0.0, expect_change: bool = True, settle: float = 8.0, force: bool = False) -> bool:
        c = self.c(sel)
        t_in = time.time()
        while True:
            items = self.js(PROBE, sel)["items"] if c else []
            p = items[0] if items else {"hitIsIt": False, "blockers": ["absent"], "hit": None}
            if (p["hitIsIt"] and not p["blockers"]) or force or time.time() - t_in > settle:
                break
            time.sleep(0.2)
            c = self.c(sel)
        if not c:
            self.bad(f"{label}: not on screen ({sel})")
            return False
        if (not p["hitIsIt"] or p["blockers"]) and not force:
            self.bad(f"{label}: cannot take a pointer (top {p['hit']}, held by {p['blockers']})")
            return False
        before = self.screen()
        h0 = self.js("return document.body.innerHTML.length")
        self.act("press", c, hold)
        self.last_act = time.time()
        t0, changed = time.time(), None
        while time.time() - t0 < 1.0:
            s = self.screen()
            if s != before or self.js("return document.body.innerHTML.length") != h0:
                changed = s
                break
            time.sleep(0.1)
        self.ev("press", label=label, hold=hold, reacted=bool(changed), now=(changed or self.screen())["text"][-160:])
        if expect_change and not changed:
            self.bad(f"{label}: nothing visible happened within 1 s of the {'hold' if hold else 'press'}")
        return True

    def poke(self, label: str, sel: str) -> None:
        """a press on something that should be locked: it must not take the pointer or change the step"""
        c = self.c(sel)
        if not c:
            self.ev("poke", label=label, result="not on screen")
            return
        before = self.screen()
        self.act("press", c)
        time.sleep(0.8)
        after = self.screen()
        moved = (before["where"], before["tour"]) != (after["where"], after["tour"]) and after["where"] != before["where"]
        self.ev("poke", label=label, before=before["where"] + "/" + str(before["tour"]), after=after["where"] + "/" + str(after["tour"]))
        if moved or after["where"] == "?":
            self.bad(f"tour lock: pressing {label} took the person out of the step ({before['where']} -> {after['where']})")

    def typekeys(self, text: str) -> None:
        acts = []
        for ch in text:
            acts += [{"type": "keyDown", "value": ch}, {"type": "keyUp", "value": ch}]
        self.w.call("POST", self.w.s("/actions"), {"actions": [{"type": "key", "id": "kb", "actions": acts}]})
        self.w.call("DELETE", self.w.s("/actions"))

    # ---------------- the run ----------------
    def run(self) -> None:
        w = self.w
        w.call("POST", w.s("/window/rect"), {"width": 1440, "height": 900})
        if not self.wait("Hello appears", lambda: self.c('.hx-first-run [data-setup="start"]'), 120):
            self.bad("Hello never appeared: " + self.screen()["text"][-200:])
            return
        time.sleep(1)
        self.shot("hello")
        # 855a60a2: the launch page can stand over Hello for good; recorded as a problem, then lifted so the rest can be walked
        t_cov = time.time()
        while time.time() - t_cov < 8 and self.js("return !!document.querySelector('.hx-first-run[data-fr-launch]')"):
            time.sleep(0.5)
        if self.js("return !!document.querySelector('.hx-first-run[data-fr-launch]')"):
            self.bad("the launch page ('Waiting for boopis's engine') stands over Hello: Let's start cannot be reached (lifted by the pass to go on)")
            self.js("document.querySelectorAll('.hx-first-run[data-fr-launch]').forEach(e=>e.remove())")
            time.sleep(0.5)
        self.press("Hello: Let's start", '.hx-first-run [data-setup="start"]')
        if getattr(self.o, "disk_full", False):
            pg = lambda: (self.js("return (document.querySelector('.hx-first-run')?.innerText||'').replace(/\\s+/g,' ')") or "")
            ok = self.wait("the setup page's disk message", lambda: any(k in pg() for k in ("disk space", "could not unpack", "MB free")), 120)
            time.sleep(2)
            self.shot("disk-full")
            self.ev("disk-full", ok=bool(ok), page=pg()[:500], df=sh(f"df -m {self.a.home}/.local/share | tail -1"))
            again = self.mark('.hx-first-run button', "Try again")
            if again:
                self.press("Setup: Try again (disk still full)", again, expect_change=False)
                time.sleep(4)
                self.shot("disk-full-after-try-again")
                self.ev("disk-full-again", page=pg()[:500])
            return
        if not self.wait("Hello's wait (Getting boopis ready)", lambda: self.c('.hx-first-run [data-setup="use"]') or self.c('.hx-first-run [data-fr-try]'), 300):
            self.bad("the model step never came")
            return
        self.shot("model")
        if self.c('.hx-first-run [data-setup="use"]'):
            label = str(self.js("return document.querySelector('.hx-first-run [data-setup=\"use\"]').innerText")).strip()
            self.press(f"Model: {label}", '.hx-first-run [data-setup="use"]')
            if not self.wait(f"the model wait page after {label}", lambda: self.c('.hx-first-run [data-fr-try]'), 300):
                self.bad("Try it never came after the model: " + self.screen()["text"][-200:])
                return
        if self.o.fail_enable:
            self.wrap_hermes(self.o.fail_enable)
        self.try_it()
        for _ in range(3):  # pages after Try it (e.g. "Keep reading your drafts?"): their primary
            acts = self.js("return [...document.querySelectorAll('.hx-first-run .k7-setup:not(.k7-setup--out) [data-setup]')].filter(e=>e.getClientRects().length).map(e=>[e.getAttribute('data-setup'), e.getAttribute('data-variant'), e.innerText.trim()])") or []
            prim = [a for a in acts if a[1] == "primary"]
            if not prim:
                break
            self.ev("setup-page-after", actions=acts)
            self.shot("setup-after")
            self.press(f"Setup: {prim[0][2]}", f'.hx-first-run .k7-setup:not(.k7-setup--out) [data-setup="{prim[0][0]}"]')
            time.sleep(2.5)
        if not self.wait("the app opens on Sessions", lambda: not self.js("return !!document.querySelector('.hx-first-run')") and self.screen()["where"] == "sessions", 60):
            self.bad("Sessions never opened after Try it: " + self.screen()["text"][-200:])
            return
        self.rec_start('handoff', HANDOFF, 240)
        self.tour()
        if not self.wait("the hand-off opens Bots", lambda: self.js("return !!document.querySelector('#hx-view-bots.is-active')"), 60):
            self.bad("Bots never opened after the Sessions part: " + self.screen()["text"][-200:])
            return
        self.bots()
        self.handoff_read()
        if self.o.relaunch_ok:
            self.after()

    def wrap_hermes(self, fail: int) -> None:
        """test home only: a wrapper around the unpacked engine's `hermes` launcher that logs config/plugins calls and makes
        `plugins enable` fail the first `fail` times on each new bot's home (not boopis's), so the build fails for real"""
        rts = sorted((self.a.home / ".local/share/dev.aphesist.boopis/runtime").glob("*/bin/hermes"))
        if not rts:
            self.note("the engine's hermes was not found to wrap; --fail-enable does nothing")
            return
        b = rts[-1]
        real = b.with_name("hermes.real")
        if real.exists():
            return
        shutil.copy2(b, real)   # the launcher stays in place until the wrapper replaces it in one step (os.replace)
        log = self.out / "hermes-calls.log"
        tmp = b.with_name("hermes.wrap")
        tmp.write_text(f"""#!/usr/bin/env bash
log='{log}'
case "${{HERMES_HOME-}}" in */profiles/*) prof="${{HERMES_HOME##*/profiles/}}";; *) prof="";; esac
if [ "${{1-}}" = plugins ] && [ "${{2-}}" = enable ] && [ -n "$prof" ] && [ "$prof" != boopis ]; then
  n=$(cat "$HERMES_HOME/.pass-fails" 2>/dev/null || echo 0)
  if [ "$n" -lt {fail} ]; then echo $((n+1)) > "$HERMES_HOME/.pass-fails"; echo "the pass made this fail on purpose ($((n+1)) of {fail})" >&2
    printf '%s FORCED-FAIL HERMES_HOME=%s args=%s\n' "$(date -u +%T.%N)" "$HERMES_HOME" "$*" >> "$log"; exit 1; fi
fi
err=$(mktemp)
"$(dirname "$0")/hermes.real" "$@" 2> >(tee "$err" >&2)
code=$?; wait
if [ $code -ne 0 ] || [ "${{1-}}" = plugins ]; then printf '%s exit=%s HERMES_HOME=%s args=%s\n%s\n====\n' "$(date -u +%T.%N)" "$code" "${{HERMES_HOME-}}" "$*" "$(tail -c 800 "$err")" >> "$log"; fi
rm -f "$err"; exit $code
""")
        tmp.chmod(0o755)
        os.replace(tmp, b)
        self.note(f"the engine's hermes is wrapped: plugins enable fails {fail} time(s) on each new bot home")

    def try_it(self) -> None:
        """Try it: the draft written once, live or recorded decided within 2 s, every mark opened, one pick, then the chosen action"""
        t0 = time.time()
        line: list = []
        while time.time() - t0 < 14:
            s = self.js("const t=document.querySelector('.hx-first-run [data-fr-try] .k7-composer__text'); const c=document.querySelector('.hx-first-run [data-fr-try]');"
                        " return [t?.innerText||'', c?.getAttribute('data-fr-live')||'', document.querySelectorAll('.hx-first-run [data-fr-try] [data-kit~=\"Mark\"]').length,"
                        " (document.querySelector('.hx-first-run')?.innerText||'').includes('could not read')]")
            if not line or line[-1][1:] != s:
                line.append([self.t(), *s])
            time.sleep(0.2)
        self.ev("try-it", timeline=line[:60])
        drafts = [x[1] for x in line]
        if any(drafts[i] and len(drafts[i + 1]) < len(drafts[i]) - 3 for i in range(len(drafts) - 1)):
            self.bad("Try it: the draft was written, shortened or wiped, and written again")
        mode = next((x[2] for x in line if x[2]), "")
        decided = next((x[0] for x in line if x[2]), None)
        if decided is not None and decided - line[0][0] > 2.5:
            self.bad(f"Try it: live or recorded was decided after {decided - line[0][0]:.1f} s (asked: within 2 s)")
        if any(x[4] for x in line) or mode == "recorded":
            self.bad("Try it: 'could not read just now' / the recorded example (the live read failed)")
        self.note(f"Try it read as: {mode or 'unknown'}")
        self.shot("try-it")
        if self.o.try_ == "skip":
            sk = self.js("return [...document.querySelectorAll('.hx-first-run .k7-setup:not(.k7-setup--out) [data-setup]')].filter(e=>e.getClientRects().length).map(e=>[e.getAttribute('data-setup'), e.innerText.trim()])") or []
            self.ev("try-actions-before", actions=sk)
            k = next((a for a in sk if a[0] in ("skip-try",) or a[1].startswith("Skip the")), None)
            if k:
                self.press(f"Try it: {k[1]}", f'.hx-first-run [data-setup="{k[0]}"]')
                time.sleep(2.5)
            return
        marks = int(self.js("return document.querySelectorAll('.hx-first-run [data-fr-try] [data-kit~=\"Mark\"]').length") or 0)
        for i in range(marks):
            sel = f'.hx-first-run [data-fr-try] [data-kit~="Mark"]:nth-of-type({i + 1})'
            self.js("document.querySelectorAll('.hx-first-run [data-fr-try] [data-kit~=\"Mark\"]')[arguments[0]].setAttribute('data-pass-mark', arguments[0])", i)
            if not self.press(f"Try it: open mark {i + 1}", f'[data-pass-mark="{i}"]'):
                continue
            menu = self.wait(f"mark {i + 1}'s readings", lambda: self.js("const m=[...document.querySelectorAll('.k7-menu[data-floating]')].find(e=>e.getClientRects().length); return m ? m.innerText.replace(/\\s+/g,' ').trim() : ''"), 5)
            self.ev("mark", i=i + 1, readings=menu)
            self.shot(f"mark-{i + 1}")
            if not menu:
                self.bad(f"Try it: mark {i + 1} opened nothing")
                continue
            if i == marks - 1:
                opts = self.js("return [...document.querySelectorAll('.k7-menu[data-floating] [data-value]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('data-value'))") or []
                opts = [x for x in opts if x and not x.startswith("__")]
                if opts:
                    pick = opts[-1]
                    self.press(f"Try it: pick '{pick}' on mark {i + 1}", f'.k7-menu[data-floating] [data-value="{pick}"]')
                    time.sleep(0.6)
            else:
                self.typekeys("")  # Escape
                time.sleep(0.4)
        # the ways on, page by page, until the setup pages are gone: the primary each time (or the other action first with --try other)
        for page in range(4):
            if not self.js("return !!document.querySelector('.hx-first-run .k7-setup:not(.k7-setup--out)')"):
                break
            acts = self.js("return [...document.querySelectorAll('.hx-first-run .k7-setup:not(.k7-setup--out) [data-setup]')].filter(e=>e.getClientRects().length).map(e=>[e.getAttribute('data-setup'), e.getAttribute('data-variant'), e.innerText.trim()])") or []
            title = self.js("return (document.querySelector('.hx-first-run .k7-setup:not(.k7-setup--out) h1, .hx-first-run .k7-setup:not(.k7-setup--out) [data-kit-part~=\"SetupTitle\"]')||{}).innerText||''")
            self.ev("setup-page", page=page, title=title, actions=acts)
            self.shot(f"setup-page-{page}")
            prim = [a for a in acts if a[1] == "primary"]
            other = [a for a in acts if a[1] != "primary" and a[0] not in ("skip",)]
            pick = (other if (self.o.try_ == "other" and page == 0) else prim) or prim or other
            if not pick:
                break
            self.press(f"Setup page '{title[:40]}': {pick[0][2]}", f'.hx-first-run .k7-setup:not(.k7-setup--out) [data-setup="{pick[0][0]}"]')
            time.sleep(2.5)

    @staticmethod
    def beat_index(beats: list) -> int:
        """how many distinct beats (by their heading) have shown"""
        seen = []
        for b in beats:
            h = b["title"].split(" ")[0:3]
            if b["key"][0] and (not seen or seen[-1] != h):
                seen.append(h)
        return len(seen)

    def tour(self) -> None:
        """the Sessions tour: each beat timed, its lit part checked against where the mark stands; --poke presses locked things"""
        beats: list = []
        t0 = time.time()
        pokes = [("the sidebar list", "#hx-sidebar-list"), ("the Bots tab", "#hx-tab-bots"), ("the composer", "#hx-view-session .ss-new__zone .k7-composer__text"),
                 ("Settings", "#hx-btn-settings"), ("search", "#hx-btn-search"), ("new session +", "#hx-btn-new")]
        poked = 0
        while time.time() - t0 < 90:
            s = self.screen()
            if s["where"] == "bots":
                break
            careful = self.c(".ss-new__canvas [data-first-careful]")
            key = (s["tour"], "careful" if careful else None, s["text"][:60])
            if not beats or beats[-1]["key"] != list(key):
                geo = self.js("const m=document.querySelector('#hx-view-session .ss-new__canvas .k7-logomark, #hx-view-session boopis-logo'); const lit=document.getElementById('hx-app')?.getAttribute('data-tour-lit');"
                              " const tgt={list:'#hx-sidebar-list, #hx-list-session', composer:'#hx-view-session .ss-new__zone', canvas:'#hx-view-session .ss-new__canvas'}[lit]; const T=tgt?document.querySelector(tgt):null;"
                              " const r=(e)=>{if(!e) return null; const q=e.getBoundingClientRect(); return [Math.round(q.left),Math.round(q.top),Math.round(q.width),Math.round(q.height)]};"
                              " const menu=[...document.querySelectorAll('.k7-menu[data-floating]')].find(e=>e.getClientRects().length);"
                              " return {mark:r(m), lit, target:r(T), menu: menu?menu.innerText.replace(/\\s+/g,' ').slice(0,160):null, draft:(document.querySelector('#hx-view-session .ss-new__zone .k7-composer__text')||{}).innerText||null}")
                beats.append({"t": self.t(), "key": list(key), "title": s["text"][:120], "lit": s["lit"], "geo": geo})
                self.shot("tour-" + str(s["tour"] or ("careful" if careful else "x")))
                self.ev("beat", title=s["text"][:120], tour=s["tour"], lit=s["lit"], geo=geo)
            qa = getattr(self.o, "quit_at_beat", 0)
            if qa and not getattr(self, "_quit_done", False) and len({b["key"][0] for b in beats if b["key"][0]}) >= 1 and len(beats) >= 1 and self.beat_index(beats) >= qa:
                self._quit_done = True
                self.ev("tour-quit", at_beat=self.beat_index(beats), title=s["text"][:80])
                self.relaunch("pickup")
                nxt = self.js("return (document.querySelector('.ss-new__canvas')?.innerText||'').replace(/\\s+/g,' ')")
                self.ev("pickup-page", text=nxt)
                self.shot("pickup-page")
                choice = {"pickup": "pickup", "again": "again", "finish": "finish"}[getattr(self.o, "resume", "pickup")]
                if self.c(f'.ss-new__canvas [data-first="{choice}"]'):
                    self.press(f"Pick-up page: {choice}", f'.ss-new__canvas [data-first="{choice}"]')
                    time.sleep(2)
                    self.shot("after-" + choice)
                    self.ev("after-choice", choice=choice, screen=self.screen())
                    if choice == "finish":
                        return
                else:
                    self.bad("after quitting mid-tour, no Pick up page: " + self.screen()["text"][-200:])
                beats = []
                t0 = time.time()
                continue
            if self.o.poke and s["tour"] and poked < len(pokes):
                self.poke(*pokes[poked])
                poked += 1
            if s["tour"] == "composer":
                mm = self.js("const m=[...document.querySelectorAll('.k7-menu[data-floating]')].find(e=>e.getClientRects().length); return m?m.innerText.replace(/\\s+/g,' ').slice(0,160):null")
                if mm and not getattr(self, "_menu_seen", None):
                    self._menu_seen = mm
                    self.shot("tour-beat3-menu")
                    self.ev("beat3-menu", menu=mm)
            if careful:
                break
            time.sleep(0.3)
        for i in range(len(beats) - 1):
            beats[i]["s"] = round(beats[i + 1]["t"] - beats[i]["t"], 1)
        self.ev("tour", beats=beats)
        if not any(b["key"][0] for b in beats):
            self.bad("no Sessions tour beat was seen (no data-tour on the canvas)")
        # how careful: the countdown, or every row then Use
        if not self.wait("How careful", lambda: self.c(".ss-new__canvas [data-first-careful]") or self.screen()["where"] == "bots", 60):
            self.bad("How careful never came")
            return
        if self.screen()["where"] == "bots":
            self.bad("How careful never showed: the tour went straight to Bots")
            return
        self.shot("careful")
        if self.o.poke:
            for v, name in (("supervised", "Supervised"), ("auto", "Auto"), ("full", "Full access"), ("auto_edits", "Auto-accept edits")):
                if not self.c(f'.ss-new__canvas [data-first-careful="{v}"]'):
                    continue
                self.press(f"How careful: {name}", f'.ss-new__canvas [data-first-careful="{v}"]')
                got = self.wait(f"{name} taken", lambda: self.js("const c=document.querySelector('.ss-new__canvas [data-first-careful][aria-checked=\"true\"]')?.dataset.firstCareful; const b=document.querySelector('.ss-new__canvas [data-first=\"careful\"]')?.innerText||''; return c===arguments[0] && b.includes(arguments[1])", v, name), 3)
                if not got:
                    self.bad(f"How careful: the row {name} did not take: " + self.screen()["text"][-160:])
            self.shot("careful-picked")
            self.press("How careful: Use", '.ss-new__canvas [data-first="careful"]')
        else:
            counts = []
            t1 = time.time()
            while time.time() - t1 < 30 and self.screen()["where"] != "bots":
                cnt = self.js("return document.querySelector('[data-first-count]')?.innerText || ''")
                if cnt and (not counts or counts[-1][1] != cnt):
                    counts.append([self.t(), cnt])
                time.sleep(0.3)
            self.ev("careful-count", counts=counts)
            if not counts:
                self.note("How careful showed no countdown")

    def bots(self) -> None:
        B = "#hx-view-bots "
        self.ev("bots-open", lock=self.js("return {session: document.getElementById('hx-tab-session')?.hasAttribute('inert'), app: document.getElementById('hx-app')?.getAttribute('data-first-run')}"))
        if not self.wait("the bot's greeting", lambda: self.c(B + '[data-ob="greet"] [data-value="yes"]'), 60):
            self.bad("the bot's greeting never came: " + self.screen()["text"][-200:])
            return
        time.sleep(1)
        self.shot("greet")
        self.poke("the Sessions tab (locked in the bot's part)", "#hx-tab-session")
        if self.o.greet == "what":
            self.press("Greet: Tell me what bots are first", B + '[data-ob="greet"] [data-value="what"]')
            if self.wait("what bots are", lambda: self.c(B + '[data-ob="what"] button'), 30):
                time.sleep(2)
                self.shot("what")
                go = self.js("return [...document.querySelectorAll('#hx-view-bots [data-ob=\"what\"] button')].filter(e=>e.getClientRects().length).map(e=>[e.getAttribute('data-value'), e.innerText.trim()])")
                self.ev("what-answers", answers=go)
                on = self.mark(B + '[data-ob="what"] button', "Got it") or (self.mark(B + '[data-ob="what"] button', go[-1][1]) if go else None)
                if on:
                    self.press("What: " + (go[-1][1] if go else "Got it"), on)
            else:
                self.bad("'Tell me what bots are first' led nowhere: " + self.screen()["text"][-200:])
        else:
            self.press("Greet: Yes, let's go", B + '[data-ob="greet"] [data-value="yes"]')
        if not self.wait("goals", lambda: self.c(B + '[data-ob="goals"] .k7-tiles__tile'), 40):
            self.bad("goals never came: " + self.screen()["text"][-200:])
            return
        time.sleep(1)
        if self.o.poke:
            self.press("the composer (a question at the goals step)", B + ".k7-composer__text", expect_change=False)
            self.typekeys("what is a bot exactly?")
            self.typekeys("\ue007")
            got = self.wait("an answer to the question, the goals card still there", lambda: self.js("return document.querySelectorAll('#hx-view-bots [data-kind=\"user\"]').length") and self.c(B + '[data-ob="goals"] .k7-tiles__tile'), 30)
            self.shot("question-at-goals")
            self.ev("question-at-goals", ok=bool(got), screen=self.screen())
        for g in ("Code and reviews", "Research and writing", "Videos and posts"):
            self.press(f"Goals: {g}", B + f'[data-ob="goals"] .k7-tiles__tile[data-value="{g}"]')
            time.sleep(0.3)
        self.shot("goals")
        self.press("Goals: Next", B + '[data-ob="goals"] [data-tiles-act="next"]')
        if not self.wait("place (after the first Next)", lambda: self.c(B + '[data-ob="place"] [data-value="later"]'), 8) and self.c(B + '[data-ob="goals"] [data-tiles-act="next"]'):
            self.shot("goals-next-lost")
            self.bad("Goals: Next was pressed and nothing followed within 8 s (the card still offers Next); pressed again: " + self.screen()["text"][-160:])
            self.press("Goals: Next (again)", B + '[data-ob="goals"] [data-tiles-act="next"]')
        if not self.wait("place", lambda: self.c(B + '[data-ob="place"] [data-value="later"]'), 40):
            self.bad("the place step never came: " + self.screen()["text"][-200:])
            return
        time.sleep(1)
        self.shot("place")
        self.press(f"Place: {self.o.place}", B + f'[data-ob="place"] [data-value="{self.o.place}"]')
        if not self.wait("name", lambda: self.c(B + '[data-ob="name"] [data-value]'), 45):
            self.shot("place-stuck")
            self.bad(f"the place '{self.o.place}' did not lead on to the name within 45 s: " + self.screen()["text"][-220:])
            later = self.mark(B + "button", "Later")
            if later:
                self.press("Place: Later (after it did not go on)", later)
            if not self.wait("name", lambda: self.c(B + '[data-ob="name"] [data-value]'), 30):
                return
        time.sleep(1)
        self.shot("name")
        if self.o.name == "typed":
            self.press("the composer (to type a name)", B + ".k7-composer__text", expect_change=False)
            self.typekeys("Sam")
            self.typekeys("")  # Enter
            time.sleep(1)
        else:
            self.press("Name: the offered name", B + '[data-ob="name"] [data-value="login"]')
        if not self.wait("the team plan", lambda: self.c(B + '[data-ob="team"] [data-value="build"]') or self.js("return /Team plan failed|could not/.test(document.querySelector('#hx-view-bots')?.innerText||'')"), 150):
            self.bad("the team plan never came: " + self.screen()["text"][-300:])
            return
        time.sleep(1.5)
        self.shot("team")
        answers = self.js("return [...document.querySelectorAll('#hx-view-bots [data-ob=\"team\"] button, #hx-view-bots [data-ob=\"connector\"] button')].filter(e=>e.getClientRects().length).map(e=>[e.closest('[data-ob]').dataset.ob, e.getAttribute('data-value')||e.getAttribute('data-ob-act')||'', e.innerText.trim()])")
        self.ev("team-controls", controls=answers)
        con = None if self.o.plain else self.c(B + '[data-ob="connector"] [data-ob-act="connector"]')
        if con:
            name = str(self.js("return document.querySelector('#hx-view-bots [data-ob=\"connector\"] [data-ob-act=\"connector\"]').innerText")).strip()
            self.press(f"Store row: {name}", B + '[data-ob="connector"] [data-ob-act="connector"]')
            self.flow_watch("Add to the first card", lambda: bool(self.mark('#hx-view-bots [data-kit~="AskCard"] button, #hx-view-bots [data-kit~="OptionRow"], #hx-view-bots [role="radio"]', "Local") or self.mark('#hx-view-bots [data-kit~="AskCard"] button', "Review")), 60)
            time.sleep(2.5)
            self.shot("connector")
            t1, seen_c = time.time(), []
            while time.time() - t1 < 90:
                row = self.js("return (document.querySelector('#hx-view-bots [data-ob=\"connector\"]')||{}).innerText||''")
                row = (row or "").replace("\n", " ")[-200:]
                if not seen_c or seen_c[-1][1] != row:
                    seen_c.append([self.t(), row])
                if any(k in row for k in ("added", "Could not add", "sign-in later", "adds once", "not connected")):
                    break
                opts = self.js("return [...document.querySelectorAll('.k7-menu[data-floating] [data-value]')].filter(e=>e.getClientRects().length).map(e=>[e.getAttribute('data-value'), e.innerText.replace(/\\s+/g,' ').trim()])") or []
                card_btns = self.js("const cs=[...document.querySelectorAll('#hx-view-bots [data-kit~=\"AskCard\"]')].filter(c=>/Add .*\\(/.test(c.innerText)||/Context7|connector/i.test(c.innerText)); const c=cs.pop(); if(!c) return []; return [...c.querySelectorAll('button')].filter(e=>e.getClientRects().length && !e.closest('[inert]')).map(e=>[e.innerText.trim(), e.getAttribute('data-variant')||'', e.getAttribute('data-action')||e.getAttribute('data-value')||''])") or []
                ways = self.mark('#hx-view-bots [data-kit~="AskCard"] [role="radio"], #hx-view-bots [data-kit~="AskCard"] .k7-ask__choice, #hx-view-bots [data-kit~="AskCard"] button', "Local")
                if ways and not getattr(self, "_ways_picked", False):
                    self._ways_picked = True
                    self.shot("connector-ways")
                    self.ev("connector-ways", card=self.js("const c=[...document.querySelectorAll('#hx-view-bots [data-kit~=\"AskCard\"]')].filter(c=>/Which way/.test(c.innerText)).pop(); return c?c.innerText.replace(/\\s+/g,' ').slice(0,400):''"))
                    self.press("Connector way: Local", ways)
                    time.sleep(2)
                    continue
                prim = [b for b in card_btns if b[1] == "primary" or b[0] in ("Review", "Add", "Allow", "Save", "Connect") or b[0].startswith("Hold to")]
                if prim and getattr(self, "_con_steps", 0) < 4:
                    self._con_steps = getattr(self, "_con_steps", 0) + 1
                    vis = self.js("const cs=[...document.querySelectorAll('#hx-view-bots [data-kit~=\"AskCard\"]')].filter(c=>/Context7/.test(c.innerText)); const c=cs.pop(); const comp=document.querySelector('#hx-view-bots .k7-composer, #hx-view-bots [data-kit~=\"Composer\"]'); if(!c||!comp) return null; const a=c.getBoundingClientRect(), b=comp.getBoundingClientRect(); return {card_bottom: Math.round(a.bottom), composer_top: Math.round(b.top), in_view: a.bottom <= b.top && a.top >= 0}")
                    self.ev("connector-card", buttons=card_btns, view=vis)
                    self.shot(f"connector-card-{self._con_steps}")
                    sel = self.mark('#hx-view-bots [data-kit~="AskCard"] button', prim[0][0])
                    if sel:
                        self.press(f"Connector card: {prim[0][0]}", sel, hold=1.2 if "Hold" in prim[0][0] else 0)
                        if prim[0][0] == "Review":
                            self.flow_watch("Review to the install card", lambda: bool(self.mark('#hx-view-bots [data-kit~="AskCard"] button', "Hold to install")), 90)
                        if prim[0][0].startswith("Hold"):
                            fs, lastf, t0f = [], None, time.time()
                            while time.time() - t0f < 6:
                                f = self.folded()
                                if f != lastf:
                                    fs.append([round(time.time() - t0f, 2), f, (self.conn_row() or {}).get("key")]); lastf = f
                                time.sleep(0.2)
                            self.ev("folded-after-hold", seen=fs)
                        time.sleep(2)
                if opts and not getattr(self, "_con_picked", False):
                    self._con_picked = True
                    self.ev("connector-asks", options=opts)
                    self.shot("connector-asks")
                    self.press(f"Connector: {opts[0][1][:30]}", f'.k7-menu[data-floating] [data-value="{opts[0][0]}"]')
                asks = self.js("return [...document.querySelectorAll('#hx-view-bots [data-ob] button')].filter(e=>e.getClientRects().length && e.closest('[data-ob=\"connector\"], [data-ob^=\"connector\"]')).map(e=>e.innerText.trim())") or []
                time.sleep(1)
            self.ev("connector-row", timeline=seen_c, settings_open=self.js("return !!document.querySelector('[data-module=settings].is-active, .hx-view.is-active[data-view=settings], [role=dialog][aria-label*=Settings]')"))
            self.shot("connector-end")
            self.ev("connector-did", screen=self.screen(), dialogs=self.js("return [...document.querySelectorAll('[role=dialog], .k7-menu[data-floating], .k7-sheet, [data-kit~=Drawer]')].filter(e=>e.getClientRects().length).map(e=>e.innerText.replace(/\\s+/g,' ').slice(0,200))"))
            self.typekeys("")
            time.sleep(1)
        if not self.o.plain and not getattr(self.o, "no_change", False) and self.c(B + '[data-ob="team"] [data-value="change"]'):
            self.js("document.querySelector('#hx-view-bots [data-ob=\"team\"] [data-value=\"change\"]')?.scrollIntoView({block:'center'})")
            time.sleep(1)
            self.press("Team: Change it", B + '[data-ob="team"] [data-value="change"]')
            time.sleep(1.5)
            ph = self.js("const t=document.querySelector('#hx-view-bots .k7-composer__text'); return [t?.innerText||'', t?.getAttribute('data-placeholder')||t?.getAttribute('aria-placeholder')||'']")
            self.shot("change-it")
            self.ev("change-it-did", composer=ph, screen=self.screen())
            if ph and ph[0].strip():
                self.bad(f"Change it wrote into the composer: {ph[0]!r}")
            self.press("the composer (to say the change)", B + ".k7-composer__text", expect_change=False)
            self.typekeys("make it a starter team with a reviewer")
            self.typekeys("\ue007")
            time.sleep(1)
            self.shot("change-sent")
            if not self.wait("the plan back after Change it", lambda: self.c(B + '[data-ob="team"] [data-value="build"]'), 60):
                self.note("after 'Change it' no plan to hold came back within 60 s")
                return
        self.build()

    def build(self) -> None:
        B = "#hx-view-bots "
        cards = self.js("return [...document.querySelectorAll('#hx-view-bots [data-kit~=\"AskCard\"]')].filter(c=>c.getClientRects().length && /Install Context7/.test(c.innerText)).map(c=>({text: c.innerText.replace(/\\s+/g,' ').slice(0,90)+' … '+c.innerText.replace(/\\s+/g,' ').slice(-140), busy: c.getAttribute('aria-busy')||c.getAttribute('data-state')||'', buttons: [...c.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>[b.innerText.trim(), b.disabled, b.getAttribute('aria-disabled'), !!b.closest('[inert]')])}))")
        if cards:
            self.ev("install-card-before-build", cards=cards, row=self.conn_row())
            self.note("an 'Install Context7' card still stands when the team is to be built: " + str(cards[0]["buttons"])[:200])
        view = self.js("const b=document.querySelector('#hx-view-bots [data-ob=\"team\"] [data-value=\"build\"]'); const c=document.querySelector('#hx-view-bots .k7-composer, #hx-view-bots [data-kit~=\"Composer\"]'); if(!b) return null; const r=b.getBoundingClientRect(); return {top: Math.round(r.top), bottom: Math.round(r.bottom), composer_top: c? Math.round(c.getBoundingClientRect().top): null, in_view: r.top >= 60 && (!c || r.bottom <= c.getBoundingClientRect().top)}")
        folded = self.js("return [...document.querySelectorAll('#hx-view-bots *')].filter(e=>e.children.length<6 && /You chose to add/.test(e.innerText||'') && e.getClientRects().length).map(e=>e.innerText.replace(/\\s+/g,' ').trim().slice(0,160)).slice(-1)[0]||null")
        self.ev("build-in-view", view=view, folded=folded, install_cards=self.install_cards())
        self.shot("before-build")
        self.js("document.querySelector('#hx-view-bots [data-ob=\"team\"] [data-value=\"build\"]')?.scrollIntoView({block:'center'})")
        time.sleep(1)
        self.press("Team: Hold to build this team (1.2 s)", B + '[data-ob="team"] [data-value="build"]', hold=1.2)
        self.build_watch()
        tries = 0
        while not self.c(B + '[data-ob="reach"] [data-value="done"]') and tries < 3:
            retry = self.mark(B + "button", "Hold to try again")
            out = self.mark(B + "button", "Just you and me")
            if self.o.way_out and out:
                self.press("Team: Just you and me (the way out)", out)
                time.sleep(1)
                self.snapshot("right after the way out")
                self.wait("after the way out", lambda: self.c(B + '[data-ob="reach"] [data-value="done"]') or self.js("const l=JSON.parse(localStorage.getItem('hx.v7.onboarding')||'{}'); return l.bots==='done'"), 30)
                self.snapshot("after the way out")
                if not self.c(B + '[data-ob="reach"] [data-value="done"]'):
                    self.note("no reach step after the way out (no bot was made)")
                    self.shot("after-way-out")
                    self.ev("record", ledger=self.js("return localStorage.getItem('hx.v7.onboarding')"))
                    self.o.relaunch_ok = True
                    return
                break
            if not retry:
                break
            tries += 1
            self.press(f"Team: Hold to try again #{tries} (1.2 s)", retry, hold=1.2)
            self.build_watch()
        if not self.c(B + '[data-ob="reach"] [data-value="done"]'):
            self.bad("the bot's part never reached 'Done with this': " + self.screen()["text"][-300:])
            return
        time.sleep(1.5)
        self.shot("reach")
        self.press("Reach: Done with this", B + '[data-ob="reach"] [data-value="done"]')
        if getattr(self.o, "retest_at", None) is not None:
            self.retest_overlap(self.last_act, self.o.retest_at)
        time.sleep(2)
        self.shot("done")
        led = self.js("return localStorage.getItem('hx.v7.onboarding')")
        self.ev("record", ledger=led)
        self.snapshot("after Done")
        self.ev("done-receipt", receipt=self.receipt(), row=self.conn_row())
        t_u, undo_at = time.time(), None
        while time.time() - t_u < 12:
            r = self.receipt() or {}
            if r.get("undo"):
                undo_at = round(time.time() - t_u + 2.0, 1); break
            time.sleep(0.5)
        self.ev("undo-after-done", seconds_after_done=undo_at)
        self.ev("install-card-after-done", cards=self.install_cards())
        if self.o.linger:
            t0, said = time.time(), []
            while time.time() - t0 < self.o.linger:
                t = self.js("return (document.querySelector('#hx-view-bots')?.innerText||'').replace(/\\s+/g,' ')") or ""
                for k in ("for now", "moved to its container", "moved to their container", "still on this computer", "could not move", "move_failed"):
                    if k in t and k not in [x[1] for x in said]:
                        said.append([self.t(), k])
                        self.shot("linger-" + k.replace(" ", "-"))
                if any(x[1] in ("moved to its container", "moved to their container") for x in said):
                    break
                time.sleep(1)
            self.ev("linger", said=said, tail=(self.js("return (document.querySelector('#hx-view-bots')?.innerText||'').replace(/\\s+/g,' ').slice(-400)") or ""))
            self.snapshot("after the linger")
        self.o.relaunch_ok = True

    def build_watch(self) -> None:
        B = "#hx-view-bots "
        t0, seen, moved = time.time(), [], False
        while time.time() - t0 < 300:
            s = self.screen()
            txt = s["text"][-260:]
            if not seen or seen[-1][1] != txt:
                seen.append([self.t(), txt, s["busy"]])
            if "moved to their container" in txt:
                moved = True
            fw = self.folded()
            if fw and (not getattr(self, "_folds", None) or self._folds[-1][1] != fw):
                self._folds = getattr(self, "_folds", []) + [[self.t(), fw, (self.conn_row() or {}).get("key")]]
            if "Built at" in txt and not getattr(self, "_built_snaps", False):
                self._built_snaps = True
                tb = time.time()
                for off in (1, 5, 15):
                    time.sleep(max(0, tb + off - time.time()))
                    rows = self.js("return [...document.querySelectorAll('#hx-list-bots [data-value]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('data-value'))") or []
                    self.ev("built-sidebar", after_s=off, rows=rows)
                    self.ev("built-row", after_s=off, row=self.conn_row(), receipt=self.receipt())
                    if len([r for r in rows if r != "boopis"]) < 1:
                        self.bad(f"{off} s after 'Built at…' the sidebar shows no bot of the team ({rows})")
                    if off == 1:
                        self.shot("built-plus1s")
            if self.mark(B + "button", "Hold to try again"):
                rows = self.js("return [...document.querySelectorAll('#hx-list-bots [data-value]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('data-value'))") or []
                self.ev("failed-card-sidebar", rows=rows)
                if len([r for r in rows if r != "boopis"]):
                    self.bad(f"while the failed card stands the sidebar shows the half-made bot ({rows})")
            if self.c(B + '[data-ob="reach"] [data-value="done"]') or self.mark(B + "button", "Hold to try again"):
                break
            time.sleep(0.5)
        self.ev("build", s=round(time.time() - t0, 1), timeline=seen[:40], moved=moved)
        self.ev("folded-during-build", seen=getattr(self, "_folds", []))
        if time.time() - t0 > 2:
            self.slow.append(f"{self.t() - (time.time() - t0):.1f}-{self.t():.1f}s the team build ({time.time() - t0:.1f} s): " + " >> ".join(f"[{x[0]}] {x[1][-80:]}" for x in seen[-5:]))
        self.snapshot("after build attempt")
        if self.mark(B + "button", "Hold to try again"):
            self.shot("build-failed")
            self.note("the build failed and offered Hold to try again: " + seen[-1][1][-200:])

    def snapshot(self, when: str) -> None:
        """the sidebar's bots, the host's making.json, and each bot's terminal.backend in its own config.yaml"""
        root = self.a.home / ".local/share/dev.aphesist.boopis/engine"
        making = None
        for f in [root / "boopis" / "making.json", *root.glob("**/making.json")]:
            if f.exists():
                try:
                    making = {"path": str(f.relative_to(self.a.home)), "data": json.loads(f.read_text())}
                except Exception as e:
                    making = {"path": str(f), "error": repr(e)}
                break
        backends = {}
        for cfg in sorted((root / "profiles").glob("*/config.yaml")):
            t = cfg.read_text(errors="replace")
            import re
            m = re.search(r"(?ms)^terminal:\n(.*?)(?=^\S)", t + "\nzz:")
            backends[cfg.parent.name] = (re.search(r"backend:\s*(\S+)", m.group(1)).group(1) if m and re.search(r"backend:\s*(\S+)", m.group(1)) else None)
        try:
            rows = self.js("return [...document.querySelectorAll('#hx-list-bots [data-value]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('data-value')+': '+e.innerText.replace(/\\s+/g,' ').trim())")
        except Exception:
            rows = None
        self.ev("snapshot", when=when, sidebar=rows, making=making, backends=backends)

    # --- chats and the connector across a relaunch (b14 extra) ---
    def thread(self) -> str:
        return (self.js("const s=document.querySelector('#hx-view-bots .bt-scroll')||document.querySelector('#hx-view-bots'); return (s?.innerText||'').replace(/\\s+/g,' ')") or "")

    def open_bot(self, name: str) -> None:
        if self.c('#hx-tab-bots') and not self.js("return !!document.querySelector('#hx-view-bots.is-active')"):
            self.press('the Bots tab', '#hx-tab-bots')
            time.sleep(1.5)
        self.press(f"Sidebar: open {name}", f'#hx-list-bots [data-value="{name}"]')
        time.sleep(2.5)

    def send(self, text: str, expect: str | None, limit: float = 90) -> bool:
        B = "#hx-view-bots "
        self.press("composer", B + ".k7-composer__text", expect_change=False)
        self.typekeys(text)
        self.typekeys("\ue007")
        self.ev("sent", text=text)
        if not expect:
            return True
        ok = self.wait(f"the reply '{expect}'", lambda: expect in self.thread(), limit)
        self.ev("reply", text=expect, ok=bool(ok))
        if not ok:
            self.bad(f"no reply '{expect}' to '{text}' within {limit:.0f} s: " + self.thread()[-200:])
        return bool(ok)

    def end_of(self, name: str, tag: str, order: list[str]) -> dict:
        """the thread's end (text and a still) and where each of `order` stands in it"""
        time.sleep(1.5)
        t = self.thread()
        pos = {k: t.find(k) for k in order}
        scroll = self.js("const s=document.querySelector('#hx-view-bots .bt-scroll'); return s? Math.round(s.scrollHeight - s.clientHeight - s.scrollTop):null")
        found = [k for k in order if pos[k] >= 0]
        in_order = [pos[k] for k in found] == sorted(pos[k] for k in found)
        self.shot(f"{tag}-{name}-end")
        r = {"bot": name, "tag": tag, "tail": t[-700:], "pos": pos, "missing": [k for k in order if pos[k] < 0], "in_order": in_order, "left_to_scroll": scroll}
        self.ev("thread-end", **r)
        return r

    def connectors(self, tag: str) -> dict:
        """Settings › Connectors as listed, and the engine's own config files naming context7"""
        got = {"tag": tag}
        try:
            self.js("window.__hx_emit_settings = true")
            btn = self.js("const b=[...document.querySelectorAll('button,[role=button]')].filter(e=>e.getClientRects().length && /settings/i.test((e.getAttribute('aria-label')||'')+' '+(e.getAttribute('data-act')||'')+' '+(e.title||''))); if(!b.length) return null; b[0].setAttribute('data-pass-settings','1'); return (b[0].getAttribute('aria-label')||b[0].getAttribute('data-act')||'')")
            got["button"] = btn
            if btn is not None:
                self.press("Settings", '[data-pass-settings="1"]')
                time.sleep(2)
                if self.c('#hx-set-nav-connectors'):
                    self.press("Settings: Connectors", '#hx-set-nav-connectors')
                    t0 = time.time()
                    while time.time() - t0 < 20:
                        txt = self.js("return (document.querySelector('#hx-settings-page')?.innerText||'').replace(/\\s+/g,' ')") or ""
                        if "Context7" in txt or "No connectors" in txt or len(txt) > 200 and time.time() - t0 > 6:
                            break
                        time.sleep(0.5)
                    time.sleep(1.5)
                    got["page"] = (self.js("return (document.querySelector('#hx-settings-page')?.innerText||'').replace(/\\s+/g,' ')") or "")[:1500]
                    self.shot(f"connectors-{tag}")
                    for p in ("kai",):
                        if self.c(f'#hx-settings-page [data-value="{p}"]'):
                            got["for_kai_button"] = True
                self.typekeys("")  # Escape
                time.sleep(1.5)
                if self.js("return !!document.querySelector('#hx-settings-card')?.getClientRects().length"):
                    self.typekeys("")
                    time.sleep(1)
        except Exception as e:
            got["error"] = repr(e)[:300]
        root = self.a.home / ".local/share/dev.aphesist.boopis/engine"
        files = {}
        for f in [*root.glob("config.yaml"), *root.glob("profiles/*/config.yaml"), *root.glob("**/mcp*.json")]:
            try:
                t = f.read_text(errors="replace")
            except Exception:
                continue
            if "context7" in t.lower():
                i = t.lower().find("context7")
                files[str(f.relative_to(self.a.home))] = t[max(0, i - 200): i + 300]
        got["engine_files"] = files
        self.ev("connectors", **got)
        return got

    def chat_keep(self) -> None:
        B = "#hx-view-bots "
        time.sleep(2)
        first_end = ["Keeping up without this window"]
        self.connectors("before-quit")
        self.open_bot("boopis")
        self.send("first question for boopis", "First answer from boopis.")
        self.send("second question for boopis", "Second answer from boopis.")
        b_order = first_end + ["first question for boopis", "First answer from boopis.", "second question for boopis", "Second answer from boopis."]
        self.end_of("boopis", "before-quit", b_order)
        rows = self.js("return [...document.querySelectorAll('#hx-list-bots [data-value]')].map(e=>e.getAttribute('data-value'))") or []
        other = next((r for r in rows if r != "boopis"), "kai")
        self.open_bot(other)
        self.send(f"a question for {other}", "An answer from kai.")
        k_order = [f"a question for {other}", "An answer from kai."]
        self.end_of(other, "before-quit", k_order)
        self.relaunch(pause=5)
        self.open_bot("boopis")
        r1 = self.end_of("boopis", "relaunch1", b_order)
        self.open_bot(other)
        r2 = self.end_of(other, "relaunch1", k_order)
        for r in (r1, r2):
            if r["missing"]:
                self.bad(f"after the relaunch {r['bot']}'s thread lacks {r['missing']}")
            elif not r["in_order"]:
                self.bad(f"after the relaunch {r['bot']}'s thread is out of order: {r['pos']}")
        self.connectors("after-relaunch")
        # a quit in the middle of a reply (the stand-in takes 25 s over a message that says 'take your time')
        self.open_bot("boopis")
        self.send("third question, take your time", None)
        time.sleep(1)
        self.ev("mid-reply", what="quit one second after sending", thread=self.thread()[-400:])
        self.shot("mid-reply-before-quit")
        self.relaunch(pause=5)
        self.open_bot("boopis")
        r3 = self.end_of("boopis", "relaunch2", b_order + ["third question, take your time"])
        if "third question, take your time" in r3["missing"]:
            self.bad("after quitting mid-reply the person's message is gone from the thread")
        time.sleep(40)
        r4 = self.end_of("boopis", "relaunch2-40s", b_order + ["third question, take your time", "Third answer from boopis."])
        self.ev("mid-reply-after", tail=r4["tail"][-400:])

    # --- b15: read-back, the store row's truth, the receipt's Undo ---
    def folded(self):
        return self.js(r"""const e=[...document.querySelectorAll('#hx-view-bots *')].filter(e=>e.children.length<6 && /You chose to add/.test(e.innerText||'') && e.getClientRects().length).pop(); return e? e.innerText.replace(/\s+/g,' ').trim().slice(0,160): null""")

    def flow_text(self):
        return self.js(r"""const f=[...document.querySelectorAll('#hx-view-bots .hx-ob__flow, #hx-view-bots [data-kit~="AskCard"]')].filter(e=>e.getClientRects().length).pop(); if(!f) return ''; const busy=[...f.querySelectorAll('[aria-busy="true"], [data-busy], .is-busy')].map(b=>(b.innerText||'').trim()).filter(Boolean); const st=[...document.querySelectorAll('#hx-view-bots [data-kit~="StatusLine"], #hx-view-bots .k7-status')].filter(e=>e.getClientRects().length).map(e=>e.innerText.replace(/\s+/g,' ').trim()).slice(-2); return (st.join(' | ')+' || '+f.innerText.replace(/\s+/g,' ').trim().slice(0,90)+(busy.length?' [busy: '+busy.join(',')+']':'')).slice(0,300)""")

    def flow_watch(self, label: str, done, limit: float) -> float | None:
        t0, seen, last = time.time(), [], None
        while time.time() - t0 < limit:
            try:
                x = self.flow_text()
            except Exception:
                x = None
            if x != last:
                seen.append([round(time.time() - t0, 2), x]); last = x
            if done():
                self.ev("flow-watch", label=label, s=round(time.time() - t0, 2), seen=seen[:30])
                return round(time.time() - t0, 2)
            time.sleep(0.2)
        self.ev("flow-watch", label=label, s=None, seen=seen[:30])
        return None

    def install_cards(self):
        return self.js(r"""return [...document.querySelectorAll('#hx-view-bots [data-kit~="AskCard"]')].filter(c=>c.getClientRects().length && /Install Context7/.test(c.innerText)).map(c=>c.innerText.replace(/\s+/g,' ').slice(-200))""")

    def conn_row(self):
        return self.js("const r=document.querySelector('#hx-view-bots [data-ob=\"connector\"]'); if(!r||!r.getClientRects().length) return null; return {text: r.innerText.replace(/\\s+/g,' ').trim().slice(-260), add: [...r.querySelectorAll('[data-ob-act=\"connector\"]')].some(b=>b.getClientRects().length), key: r.getAttribute('data-key')}")

    def receipt(self):
        return self.js(r"""const ls=[...document.querySelectorAll('#hx-view-bots [data-kit~="SystemLine"], #hx-view-bots .k7-system-line, #hx-view-bots [role="status"], #hx-view-bots div')].filter(e=>e.getClientRects().length && /^Built at/.test((e.innerText||'').trim()) && (e.innerText||'').length<140); const l=ls[ls.length-1]; const u=[...document.querySelectorAll('#hx-view-bots [data-ob-act="undo"], #hx-view-bots button')].filter(b=>b.getClientRects().length && /^Undo$/.test(b.innerText.trim()) && !b.closest('[inert]')).length; return {text: l? l.innerText.replace(/\s+/g,' ').trim(): null, undo: u}""")

    def sids(self, prof: str, texts: list[str]) -> dict:
        import sqlite3
        db = self.a.home / ".local/share/dev.aphesist.boopis/engine/profiles" / prof / "state.db"
        out = {}
        try:
            c = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=5)
            for t in texts:
                out[t] = [r[0][-8:] + ":" + r[1] for r in c.execute("select session_id, role from messages where content = ? order by rowid", (t,))]
            out["_sessions"] = [(r[0][-8:], r[1]) for r in c.execute("select id, source from sessions order by rowid")]
            c.close()
        except Exception as e:
            out["_error"] = repr(e)[:200]
        self.ev("sids", prof=prof, **{k: v for k, v in out.items()})
        return out

    def watch_open(self, tag: str, sel: str, secs: float = 8.0, force: bool = False) -> list:
        """press `sel`, then note each distinct state of the thread every 0.15 s: the reading line, the empty state, the tail"""
        self.press(f"{tag}", sel, expect_change=False, force=force)
        t0, seen, last = time.time(), [], None
        while time.time() - t0 < secs:
            st = self.js("const v=document.querySelector('#hx-view-bots'); const t=(v?.innerText||'').replace(/\\s+/g,' '); return {who: (document.querySelector('#hx-view-bots .k7-composer__text')?.getAttribute('data-placeholder')||document.querySelector('#hx-view-bots .k7-composer__text')?.getAttribute('aria-placeholder')||''), reading: /Reading your conversation/.test(t), empty: !!v?.querySelector('.bt-empty') || /Ask \\w+ anything/.test(t), tail: t.slice(-160)}") or {}
            key = (st.get("reading"), st.get("empty"), st.get("tail"))
            if key != last:
                seen.append([round(time.time() - t0, 2), st])
                last = key
                if len(seen) <= 3:
                    self.shot(f"{tag.replace(' ', '-')}-{len(seen)}")
            time.sleep(0.15)
        self.ev("first-open", tag=tag, timeline=seen)
        return seen

    def connectors2(self, tag: str) -> dict:
        """Settings › Connectors for the main profile and for kai, and the engine's own mcp_servers"""
        import re
        got = {"tag": tag}
        try:
            self.js("const b=[...document.querySelectorAll('button,[role=button]')].filter(e=>e.getClientRects().length && /settings/i.test((e.getAttribute('aria-label')||'')+' '+(e.getAttribute('data-act')||''))); b[0]?.setAttribute('data-pass-settings','1')")
            self.press("Settings", '[data-pass-settings="1"]')
            time.sleep(2)
            self.press("Settings: Connectors", '#hx-set-nav-connectors')
            page = lambda: (self.js("return (document.querySelector('#hx-settings-page')?.innerText||'').replace(/\\s+/g,' ')") or "")
            self.wait("the connectors list", lambda: "Installed" in page() or "No connectors" in page(), 20)
            time.sleep(1.5)
            got["main"] = page()[:700]
            self.shot(f"connectors-{tag}-main")
            pick = self.mark('#hx-settings-page button, #hx-settings-page [role=button], #hx-settings-page [role=combobox]', "The main profile")
            if pick:
                self.press("Connectors for: open the picker", pick)
                time.sleep(1)
                kai = '[data-pass-kai="1"]' if self.js("const e=[...document.querySelectorAll('.k7-menu[data-floating] [data-value], [role=menu] [role=menuitem], [role=listbox] [role=option]')].filter(e=>e.getClientRects().length && !e.closest('#hx-list-bots') && e.innerText.trim()==='kai').pop(); if(!e) return false; e.setAttribute('data-pass-kai','1'); return true") else None
                got["picker"] = self.js("return [...document.querySelectorAll('.k7-menu[data-floating] [data-value], [role=menu] [role=menuitem], [role=listbox] [role=option]')].filter(e=>e.getClientRects().length).map(e=>e.innerText.replace(/\\s+/g,' ').trim())")
                if kai:
                    self.press("Connectors for: kai", kai)
                    time.sleep(1)
                    self.wait("kai's connectors", lambda: "Installed" in page() or "No connectors" in page() or "kai" in page()[:300], 20)
                    time.sleep(2)
                    got["kai"] = page()[:700]
                    self.shot(f"connectors-{tag}-kai")
            for _ in range(2):
                if self.js("return !!document.querySelector('#hx-settings-card')?.getClientRects().length"):
                    self.typekeys("")
                    time.sleep(1.2)
        except Exception as e:
            got["error"] = repr(e)[:300]
        root = self.a.home / ".local/share/dev.aphesist.boopis/engine"
        def servers(f):
            if not f.exists():
                return None
            m = re.search(r"(?ms)^mcp_servers:\n(.*?)(?=^\S)", f.read_text(errors="replace") + "\nzz:")
            return re.findall(r"(?m)^  (\S+):", m.group(1)) if m else []
        got["engine"] = {"main": servers(root / "config.yaml"), **{p.parent.name: servers(p) for p in sorted((root / "profiles").glob("*/config.yaml"))}}
        self.ev("connectors", **got)
        return got

    def chat_keep2(self) -> None:
        B = "#hx-view-bots "
        time.sleep(2)
        q1, a1, q2, a2 = "first question for boopis", "First answer from boopis.", "second question for boopis", "Second answer from boopis."
        kq, ka = "a question for kai", "An answer from kai."
        q4, a4 = "continue question for boopis", "Continued answer from boopis."
        q3, a3 = "third question, take your time", "Third answer from boopis."
        q5, a5 = "last question for boopis", "Last answer from boopis."
        self.open_bot("boopis")
        self.send(q1, a1)
        self.send(q2, a2)
        border = ["Keeping up without this window", q1, a1, q2, a2]
        self.end_of("boopis", "before-quit", border)
        self.open_bot("kai")
        self.send(kq, ka)
        self.end_of("kai", "before-quit", [kq, ka])
        self.sids("boopis", [q1, q2])
        self.sids("kai", [kq])
        self.open_bot("boopis")   # the one selected at the quit, so kai's first open after the relaunch is from the sidebar
        time.sleep(1)
        self.relaunch(pause=5)
        r1 = self.end_of("boopis", "relaunch1", border)
        self.watch_open("relaunch1 kai from the sidebar", '#hx-list-bots [data-value="kai"]')
        r2 = self.end_of("kai", "relaunch1", [kq, ka])
        for r in (r1, r2):
            if r["missing"]:
                self.bad(f"after the relaunch {r['bot']}'s thread lacks {r['missing']}")
            elif not r["in_order"]:
                self.bad(f"after the relaunch {r['bot']}'s thread is out of order: {r['pos']}")
        self.open_bot("boopis")
        self.send(q4, a4)
        s = self.sids("boopis", [q1, q4])
        if s.get(q1) and s.get(q4) and s[q1][0].split(":")[0] != s[q4][0].split(":")[0]:
            self.bad(f"after the relaunch the next message started a new session ({s[q4][0]} vs {s[q1][0]})")
        self.send(q3, None)
        time.sleep(1)
        self.shot("mid-reply-before-quit")
        self.ev("mid-reply", what="quit one second after sending", thread=self.thread()[-300:])
        self.relaunch(pause=5)
        # kai first from the dock (Sessions tab)
        if self.c('#hx-tab-session'):
            self.press("the Sessions tab", '#hx-tab-session')
            time.sleep(2)
        if self.wait("kai in the dock", lambda: self.c('.k7-dock__orb[data-bot="kai"]'), 15):
            self.press("Dock: kai", '.k7-dock__orb[data-bot="kai"]', force=True)
            t0, seen, last = time.time(), [], None
            while time.time() - t0 < 6:
                d = (self.js("const c=document.querySelector('.k7-dock'); return (c?.innerText||'').replace(/\\s+/g,' ').slice(-300)") or "")
                if d != last:
                    seen.append([round(time.time() - t0, 2), d]); last = d
                time.sleep(0.2)
            self.shot("relaunch2-dock-kai-card")
            self.ev("dock-card", timeline=seen)
            if self.c('[data-act="open-chat"]'):
                self.watch_open("relaunch2 kai from the dock (Open chat)", '[data-act="open-chat"]', force=True)
                self.end_of("kai", "relaunch2-dock", [kq, ka])
        else:
            self.ev("dock-card", timeline=[], note="no kai orb in the dock")
            self.shot("relaunch2-no-dock")
        self.open_bot("boopis")
        self.wait("the cut-off message's line", lambda: "did not get to answer" in self.thread(), 20)
        r3 = self.end_of("boopis", "relaunch2", border + [q4, a4, q3, "boopis did not get to answer this."])
        if r3["missing"]:
            self.bad(f"after quitting mid-reply the thread lacks {r3['missing']}")
        again = ('#hx-view-bots [data-again] [data-line]' if self.c('#hx-view-bots [data-again] [data-line]') else None) or self.mark('#hx-view-bots [data-again] button', "Ask again")
        if again:
            self.press("Ask again", again)
            ok = self.wait("the reply after Ask again", lambda: a3 in self.thread(), 90)
            self.ev("ask-again", ok=bool(ok))
            if not ok:
                self.bad("Ask again: no reply within 90 s")
            self.end_of("boopis", "after-ask-again", border + [q4, a4, q3, a3])
        else:
            self.bad("no Ask again under the cut-off message")
        self.send(q5, a5)
        s = self.sids("boopis", [q1, q4, q3, a3, q5, a5])
        ids = {v.split(":")[0] for k, vs in s.items() if not k.startswith("_") for v in vs}
        self.ev("one-session", ids=sorted(ids))
        if len(ids) > 1:
            self.bad(f"the boopis bot's messages are in {len(ids)} sessions: {sorted(ids)}")
        self.end_of("boopis", "final", border + [q4, a4, q3, a3, q5, a5])

    def dock_first(self) -> None:
        time.sleep(2)
        self.open_bot("kai")
        self.send("a question for kai", "An answer from kai.")
        self.open_bot("boopis")
        time.sleep(1)
        self.relaunch(pause=5)
        if self.c('#hx-tab-session'):
            self.press("the Sessions tab", '#hx-tab-session')
            time.sleep(2)
        if not self.wait("kai in the dock", lambda: self.c('.k7-dock__orb[data-bot="kai"]'), 15):
            self.bad("no kai orb in the dock"); return
        self.press("Dock: kai", '.k7-dock__orb[data-bot="kai"]', force=True)
        t0, seen, last = time.time(), [], None
        while time.time() - t0 < 6:
            d = (self.js("const c=document.querySelector('.k7-dock'); return (c?.innerText||'').replace(/\\s+/g,' ').slice(-300)") or "")
            if d != last:
                seen.append([round(time.time() - t0, 2), d]); last = d
                if len(seen) <= 3:
                    self.shot(f"dock-kai-card-{len(seen)}")
            time.sleep(0.15)
        self.ev("dock-card", timeline=seen)
        if self.c('[data-act="open-chat"]'):
            self.watch_open("kai from the dock (Open chat)", '[data-act="open-chat"]', force=True)
            self.end_of("kai", "dock", ["a question for kai", "An answer from kai."])
        else:
            self.bad("the dock card has no Open chat")

    def retest(self) -> None:
        sel = '#hx-view-bots [data-ob="connector"] [data-ob-act="retest"]'
        if not self.c(sel):
            self.ev("retest", found=False, row=self.conn_row()); self.note("no Test again on the row: " + str((self.conn_row() or {}).get("text"))[:160]); return
        self.js("document.querySelector('#hx-view-bots [data-ob=\"connector\"]')?.scrollIntoView({block:'center'})"); time.sleep(0.8)
        self.press("Row: Test again", sel)
        t0, seen, last = time.time(), [], None
        while time.time() - t0 < 40:
            r = self.conn_row() or {}
            k = (r.get("key"), r.get("text"))
            if k != last:
                seen.append([round(time.time() - t0, 2), r.get("key"), (r.get("text") or "")[40:220], r.get("add")]); last = k
                if len(seen) <= 4:
                    self.shot(f"retest-{len(seen)}")
            if len(seen) > 1 and r.get("key", "").endswith(("broken", "added", "signin")) and time.time() - t0 > 3:
                break
            time.sleep(0.2)
        self.ev("retest", found=True, timeline=seen)

    def library(self, bot: str, tag: str) -> dict:
        self.press(f"Sidebar: open {bot} (for its Library)", f'#hx-list-bots [data-value="{bot}"]', expect_change=False)
        time.sleep(2)
        got = {"bot": bot, "tag": tag}
        b = '[data-tip="Show details"]'
        if self.c(b):
            self.press("Show details", b, expect_change=False, force=True)
            time.sleep(2.5)
        tab = self.mark('[role=tab], [role=radio], button', "Library")
        if tab:
            self.press("Details: Library", tab, expect_change=False, force=True)
            time.sleep(2.5)
        got["pane"] = (self.js("const p=[...document.querySelectorAll('.k7-pane, [data-kit~=\"Pane\"], #hx-details, aside')].filter(e=>e.getClientRects().length && /Library|Recent sessions|has not run/.test(e.innerText)); return p.length? p[p.length-1].innerText.replace(/\\s+/g,' ').slice(0,700): null") or None)
        got["sessions"] = self.js("return [...document.querySelectorAll('[data-session]')].filter(e=>e.getClientRects().length).map(e=>e.innerText.replace(/\\s+/g,' ').trim())")
        self.shot(f"library-{bot}-{tag}")
        self.ev("library", **got)
        if self.c('[data-tip="Hide details"]'):
            self.press("Hide details", '[data-tip="Hide details"]', expect_change=False, force=True)
            time.sleep(1)
        return got

    def quiet_check(self) -> None:
        """nothing said to boopis after Done: relaunch, its thread ends at the first run, its Library has no proposal session"""
        time.sleep(2)
        self.relaunch(pause=5)
        self.open_bot("boopis")
        time.sleep(4)
        t = self.thread()
        bad = "Propose a starter team" in t or "Job: onboarding" in t
        self.ev("quiet-thread", tail=t[-300:], propose_shown=bad, ends_at_first_run=t.rstrip().endswith("Done with this"))
        self.shot("quiet-boopis-end")
        if bad:
            self.bad("after the relaunch the boopis chat shows the team proposal's prompt")
        lib = self.library("boopis", "after-relaunch")
        if any("starter team" in x.lower() or "onboarding" in x.lower() for x in (lib.get("sessions") or [])):
            self.bad(f"boopis's Library lists the proposal session: {lib.get('sessions')}")

    def settings_add(self) -> None:
        """after the first run: Settings › Connectors for kai, Add Context7 from the collection, its waits, the install and the test line"""
        time.sleep(2)
        self.js("const b=[...document.querySelectorAll('button,[role=button]')].filter(e=>e.getClientRects().length && /settings/i.test((e.getAttribute('aria-label')||'')+' '+(e.getAttribute('data-act')||''))); b[0]?.setAttribute('data-pass-settings','1')")
        self.press("Settings", '[data-pass-settings="1"]')
        time.sleep(2)
        self.press("Settings: Connectors", '#hx-set-nav-connectors')
        page = lambda: (self.js("return (document.querySelector('#hx-settings-page')?.innerText||'').replace(/\\s+/g,' ')") or "")
        self.wait("the connectors list", lambda: "Installed" in page() or "No connectors" in page(), 20)
        pick = self.mark('#hx-settings-page button, #hx-settings-page [role=button], #hx-settings-page [role=combobox]', "The main profile")
        if pick:
            self.press("Connectors for: open the picker", pick)
            time.sleep(1)
            if self.js("const e=[...document.querySelectorAll('.k7-menu[data-floating] [data-value], [role=menu] [role=menuitem], [role=listbox] [role=option]')].filter(e=>e.getClientRects().length && !e.closest('#hx-list-bots') && e.innerText.trim()==='kai').pop(); if(!e) return false; e.setAttribute('data-pass-kai','1'); return true"):
                self.press("Connectors for: kai", '[data-pass-kai="1"]')
                time.sleep(3)
        self.shot("settings-kai-before")
        add = '#hx-settings-page [data-add-entry="context7"]'
        if not self.c(add):
            self.bad("Settings › Connectors for kai: no Add on Context7: " + page()[:200]); return
        self.js(f"document.querySelector('{add}')?.scrollIntoView({{block:'center'}})"); time.sleep(0.8)
        self.press("Settings: Add Context7", add)
        snap = lambda: (self.js(r"""const d=document.querySelector('#hx-settings-card')||document; const fl=[...document.querySelectorAll('.k7-menu[data-floating]')].filter(e=>e.getClientRects().length).map(e=>e.innerText.replace(/\s+/g,' ')); const busy=[...d.querySelectorAll('[aria-busy="true"]')].filter(e=>e.getClientRects().length).map(e=>(e.innerText||'').replace(/\s+/g,' ').trim().slice(0,40)); const st=[...d.querySelectorAll('[data-kit~="StatusLine"], .k7-status')].filter(e=>e.getClientRects().length).map(e=>e.innerText.replace(/\s+/g,' ').trim()); const inst=(d.querySelector('#hx-settings-page')?.innerText||'').replace(/\s+/g,' ').match(/Installed.{0,140}/); return {status: st.slice(-3), busy, menu: fl, installed: inst? inst[0]: null, page: (d.querySelector('#hx-settings-page')?.innerText||'').replace(/\s+/g,' ').slice(0,160)}""") or {})
        t0, seen, last, did = time.time(), [], None, set()
        times = {}
        while time.time() - t0 < 150:
            x = snap()
            k = json.dumps(x, sort_keys=True)
            if k != last:
                seen.append([round(time.time() - t0, 2), x]); last = k
                if len(seen) <= 12:
                    self.shot(f"settings-add-{len(seen)}")
            if "local" not in did:
                m = self.mark('.k7-menu[data-floating] [data-value], [data-kit~="OptionRow"], [role="radio"]', "Local")
                if m:
                    did.add("local"); times["local"] = round(time.time() - t0, 2); self.press("Settings add: Local", m, expect_change=False); continue
            if "review" not in did:
                m = self.mark('#hx-settings-card button, [data-kit~="AskCard"] button, dialog button', "Review")
                if m:
                    did.add("review"); times["review"] = round(time.time() - t0, 2); self.press("Settings add: Review", m, expect_change=False); continue
            if "hold" not in did:
                m = self.mark('#hx-settings-card button, [data-kit~="AskCard"] button, dialog button', "Hold to install")
                if m:
                    did.add("hold"); times["install_card"] = round(time.time() - t0, 2); self.press("Settings add: Hold to install", m, hold=1.2, expect_change=False); times["held"] = round(time.time() - t0, 2); continue
            inst = (x.get("installed") or "") + " " + page()
            if "hold" in did and ("Connection test" in inst or "failed to connect" in inst or "not connected" in inst) and time.time() - t0 - times.get("held", 0) > 4:
                times["result"] = round(time.time() - t0, 2)
                break
            time.sleep(0.25)
        self.shot("settings-add-end")
        self.ev("settings-add", times=times, seen=seen[:40], page=page()[:600])
        if "hold" not in did:
            self.bad("Settings add: never reached Hold to install: " + str(seen[-1:])[:300])
        root = self.a.home / ".local/share/dev.aphesist.boopis/engine/profiles/kai/config.yaml"
        self.ev("settings-add-engine", kai_has_context7=("context7" in root.read_text()) if root.exists() else None)

    # --- build 18 ---
    def rec_start(self, name: str, expr: str, secs: float) -> None:
        """an in-page recorder: `expr` (a function body returning a string) each animation frame, its changes with performance.now(), and pointer downs/ups"""
        self.js("""const name=arguments[0], secs=arguments[2]; const f=function(){ """ + expr + """ }; const r={t0: performance.now(), wall: Date.now(), log: [], last: null};
          (window.__rec=window.__rec||{})[name]=r;
          const ptr=(e)=>{ r.log.push([Math.round(performance.now()-r.t0), e.type]); };
          document.addEventListener('pointerdown', ptr, true); document.addEventListener('pointerup', ptr, true);
          const tick=()=>{ let s; try { s=String(f()); } catch(e) { s='ERR '+e; } if (s!==r.last) { r.log.push([Math.round(performance.now()-r.t0), s]); r.last=s; }
            if (performance.now()-r.t0 < secs*1000 && !r.stop) requestAnimationFrame(tick); else { document.removeEventListener('pointerdown', ptr, true); document.removeEventListener('pointerup', ptr, true); } };
          requestAnimationFrame(tick);""", name, expr, secs)
        self.rec_wall = getattr(self, "rec_wall", {})
        self.rec_wall[name] = (time.time(), self.t())

    def rec_read(self, name: str, stop: bool = True) -> list:
        try:
            got = self.js("const r=(window.__rec||{})[arguments[0]]; if(!r) return null; if(arguments[1]) r.stop=true; return r.log", name, stop) or []
        except Exception as e:
            got = [["ERR", repr(e)[:200]]]
        return got

    def handoff_read(self) -> None:
        log = self.rec_read("handoff")
        # [ms, "view|tab|composer|placeholder"]: the view's opacity once active, the tab selected, the composer's opacity, its placeholder ('' empty, '#' text)
        view_on = next((x[0] for x in log if isinstance(x[1], str) and x[1].split("|")[0] not in ("0", "ERR") and not x[1].startswith(("pointer", "ERR"))), None)
        full = next((x[0] for x in log if isinstance(x[1], str) and x[1].split("|")[0] == "1"), None)
        tab_on = next((x[0] for x in log if isinstance(x[1], str) and len(x[1].split("|")) > 1 and x[1].split("|")[1] == "true"), None)
        ph = next((x[0] for x in log if isinstance(x[1], str) and len(x[1].split("|")) > 3 and x[1].split("|")[2] not in ("0", "") and x[1].split("|")[3] not in ("", "#")), None)
        ph_full = next((x[0] for x in log if isinstance(x[1], str) and len(x[1].split("|")) > 3 and x[1].split("|")[2] == "1" and x[1].split("|")[3] not in ("", "#")), None)
        rel = lambda a: None if a is None or view_on is None else a - view_on
        t_wall, t_vid = self.rec_wall.get("handoff", (0, 0))
        self.ev("handoff-gap", view_shown_video_s=None if view_on is None else round(t_vid + view_on / 1000, 2), tab_selected_ms=rel(tab_on), view_full_ms=rel(full),
                placeholder_ms=rel(ph), placeholder_full_ms=rel(ph_full), log=[x for x in log if not (isinstance(x[1], str) and x[1].startswith("0|false|0|"))][:80])

    def probe_lines(self) -> list:
        import re
        try:
            t = (self.out / "host.log").read_text(errors="replace")
        except OSError:
            return []
        t = re.sub(r"\x1b\[[0-9;]*m", "", t)
        return [l.strip() for l in t.splitlines() if "connector probe" in l]

    def retest_overlap(self, t_done: float, off: float) -> None:
        """Test again on the row `off` s after Done (or as soon after as it is offered); the row each 0.15 s until it settles"""
        sel = '#hx-view-bots [data-ob="connector"] [data-ob-act="retest"]'
        seen, last, pressed, offered_at, settled = [], None, None, None, None
        while time.time() - t_done < off + 75:
            r = self.conn_row() or {}
            k = (r.get("key"), r.get("text"))
            now = round(time.time() - t_done, 2)
            if k != last:
                seen.append([now, r.get("key"), (r.get("text") or "")[40:240]]); last = k
            if offered_at is None and self.c(sel):
                offered_at = now
            if pressed is None and now >= off and self.c(sel):
                self.js("document.querySelector('#hx-view-bots [data-ob=\"connector\"]')?.scrollIntoView({block:'center'})")
                self.press(f"Row: Test again ({off} s after Done)", sel, expect_change=False)
                pressed = round(self.last_act - t_done, 2)
                self.shot(f"retest-pressed-{off}")
                continue
            if pressed is not None and now > pressed + 3 and (r.get("key") or "").endswith(("broken", "added", "signin", "failed", "idle")):
                if settled is None:
                    settled = now
                elif now - settled > 6:
                    break
            elif pressed is not None:
                settled = None
            time.sleep(0.15)
        self.shot(f"retest-end-{off}")
        end = self.conn_row() or {}
        lines = self.probe_lines()
        (self.out / "probe-lines.txt").write_text("\n".join(lines) + "\n")
        import datetime as _dt
        utc = lambda w: _dt.datetime.fromtimestamp(w, _dt.timezone.utc).strftime("%H:%M:%S.%f")[:-3]
        self.ev("retest-overlap", done_utc=utc(t_done), pressed_utc=None if pressed is None else utc(t_done + pressed), asked_s=off, offered_at_s=offered_at, pressed_s=pressed, timeline=seen, end=end, probes=lines)
        txt = end.get("text") or ""
        if pressed is None:
            self.bad(f"Test again was never offered within {off + 75:.0f} s of Done (row: {txt[-160:]})")
        if "It did not connect" in txt or "It needs npm and node." not in txt:
            self.bad(f"after Test again at {pressed} s the row ends on: {txt[-160:]}")
        if any("It did not connect" in (x[2] or "") for x in seen):
            self.bad("the row showed 'It did not connect.' at " + ", ".join(f"{x[0]} s" for x in seen if "It did not connect" in (x[2] or "")))

    def retest_after(self) -> None:
        time.sleep(2)
        self.relaunch(pause=5)
        self.open_bot("boopis")
        time.sleep(3)
        self.js("document.querySelector('#hx-view-bots [data-ob=\"connector\"]')?.scrollIntoView({block:'center'})")
        time.sleep(1)
        row = self.conn_row() or {}
        self.shot("retest-row-after-relaunch")
        lines = self.probe_lines()
        (self.out / "probe-lines.txt").write_text("\n".join(lines) + "\n")
        self.ev("retest-row-after-relaunch", row=row, probes=lines)
        if "It needs npm and node." not in (row.get("text") or ""):
            self.bad(f"after the relaunch the row says: {(row.get('text') or '')[-160:]}")

    def scan(self, tag: str) -> dict:
        """every text in Settings › Connectors (shown, hidden, attributes) and any floating menu, for the engine's words"""
        got = self.js(r"""const p=document.querySelector('#hx-settings-page'); if(!p) return null;
          const roots=[p, ...document.querySelectorAll('.k7-menu[data-floating], [role=tooltip]')];
          const re=/hermes|gateway|pm install|connection test|not installed|traceback|stderr|mcp_servers|exit (code|status)|errno|\bnpx\b|\buvx\b|\brun `|\bMCP\b|prompt cache|\bexec\b/ig;
          const hits=[]; const look=(where, s)=>{ if(!s) return; let m; re.lastIndex=0; while((m=re.exec(s))){ hits.push({where, word: m[0], text: s.slice(Math.max(0,m.index-70), m.index+90).replace(/\s+/g,' ')}); } };
          for (const r of roots) { look('shown', r.innerText); look('all text', r.textContent);
            for (const e of [r, ...r.querySelectorAll('*')]) for (const a of e.attributes) if (!/^(class|style|id|data-pass.*)$/.test(a.name)) look('attr '+a.name+' on '+e.tagName.toLowerCase(), a.value); }
          const seen=new Set(); const uniq=hits.filter(h=>{ const k=h.word.toLowerCase()+'|'+h.text; if(seen.has(k)) return false; seen.add(k); return true; });
          return {hits: uniq.slice(0,40), shown: p.innerText.replace(/\s+/g,' ').slice(0,1500), row: (p.querySelector('[data-conn-row="context7"]')?.innerText||'').replace(/\s+/g,' '), status: (p.querySelector('[data-conn-status]')?.innerText||'')}""") or {}
        self.ev("scan", tag=tag, **got)
        must = [h for h in (got.get("hits") or []) if h["word"].lower() in ("hermes", "gateway", "pm install")]
        for h in must[:6]:
            self.bad(f"Settings › Connectors ({tag}) shows the engine word '{h['word']}' [{h['where']}]: {h['text']}")
        for h in [h for h in (got.get("hits") or []) if h not in must][:6]:
            self.note(f"Settings › Connectors ({tag}) has '{h['word']}' [{h['where']}]: {h['text']}")
        return got

    def settings_add2(self) -> None:
        """the Settings add for kai: hold to fold, the card's word over time, the Installing line, the result; a scan; More > Test; a scan"""
        time.sleep(2)
        self.js("const b=[...document.querySelectorAll('button,[role=button]')].filter(e=>e.getClientRects().length && /settings/i.test((e.getAttribute('aria-label')||'')+' '+(e.getAttribute('data-act')||''))); b[0]?.setAttribute('data-pass-settings','1')")
        self.press("Settings", '[data-pass-settings="1"]')
        time.sleep(2)
        self.press("Settings: Connectors", '#hx-set-nav-connectors')
        page = lambda: (self.js("return (document.querySelector('#hx-settings-page')?.innerText||'').replace(/\\s+/g,' ')") or "")
        self.wait("the connectors list", lambda: "Installed" in page() or "No connectors" in page(), 20)
        pick = self.mark('#hx-settings-page button, #hx-settings-page [role=button], #hx-settings-page [role=combobox]', "The main profile")
        if pick:
            self.press("Connectors for: open the picker", pick)
            time.sleep(1)
            if self.js("const e=[...document.querySelectorAll('.k7-menu[data-floating] [data-value], [role=menu] [role=menuitem], [role=listbox] [role=option]')].filter(e=>e.getClientRects().length && !e.closest('#hx-list-bots') && e.innerText.trim()==='kai').pop(); if(!e) return false; e.setAttribute('data-pass-kai','1'); return true"):
                self.press("Connectors for: kai", '[data-pass-kai="1"]')
                time.sleep(3)
        self.shot("settings-kai-before")
        add = '#hx-settings-page [data-add-entry="context7"]'
        if not self.c(add):
            self.bad("Settings › Connectors for kai: no Add on Context7: " + page()[:200]); return
        self.js(f"document.querySelector('{add}')?.scrollIntoView({{block:'center'}})"); time.sleep(0.8)
        self.press("Settings: Add Context7", add)
        t0, did, times = time.time(), set(), {}
        while time.time() - t0 < 60 and "hold" not in did:
            if "local" not in did:
                m = self.mark('.k7-menu[data-floating] [data-value], [data-kit~="OptionRow"], [role="radio"]', "Local")
                if m:
                    did.add("local"); times["local"] = round(time.time() - t0, 2); self.press("Settings add: Local", m, expect_change=False); continue
            if "review" not in did:
                m = self.mark('#hx-settings-page button, [data-kit~="AskCard"] button, dialog button', "Review")
                if m:
                    did.add("review"); times["review"] = round(time.time() - t0, 2); self.press("Settings add: Review", m, expect_change=False); continue
            m = self.mark('#hx-settings-page button, [data-kit~="AskCard"] button, dialog button', "Hold to install")
            if m:
                times["install_card"] = round(time.time() - t0, 2)
                self.shot("settings-install-card")
                self.rec_start("sadd", SADD, 150)
                self.press("Settings add: Hold to install (1.2 s)", m, hold=1.2, expect_change=False)
                did.add("hold"); times["released"] = round(self.last_act - t0, 2)
                break
            time.sleep(0.25)
        if "hold" not in did:
            self.bad("Settings add: never reached Hold to install: " + page()[:300]); return
        t1, shots, last, res = time.time(), 0, None, None
        while time.time() - t1 < 120:
            p = page()
            if p != last and shots < 10:
                shots += 1; self.shot(f"settings-add-{shots}"); last = p
            if res is None and ("It needs npm and node." in p or "It did not connect" in p or "is added" in p or " added " in p) and "Installing" not in p:
                res = time.time()
            if res and time.time() - res > 4:
                break
            time.sleep(0.25)
        log = self.rec_read("sadd")
        self.shot("settings-add-end")
        up = next((x[0] for x in log if x[1] == "pointerup"), None)
        rel = lambda a: None if a is None or up is None else a - up
        st = [(x[0], x[1].split("¦")) for x in log if "¦" in str(x[1])]
        fold = next((t for t, s in st if s[0]), None)
        words = []
        for t, s in st:
            w = s[1]
            if not words or words[-1][1] != w:
                words.append([rel(t), w])
        inst_on = next((t for t, s in st if s[2] == "1"), None)
        inst_off = next((t for t, s in st if inst_on is not None and t > inst_on and s[2] == "0"), None)
        result = next((t for t, s in st if s[3]), None)
        result_text = next((s[3] for t, s in st if s[3]), None)
        self.ev("settings-add2", times=times, fold_ms=rel(fold), card=next((s[0] for t, s in st if s[0]), None), words=words, installing_on_ms=rel(inst_on), installing_off_ms=rel(inst_off),
                result_ms=rel(result), result=result_text, log=[[rel(x[0]), x[1]] for x in log][:120], page=page()[:900])
        if fold is None or (rel(fold) or 0) > 400:
            self.bad(f"Settings add: the card folded {rel(fold)} ms after the hold's release (or never)")
        if inst_on is None:
            self.note("Settings add: no 'Installing' line was seen under the folded card")
        if inst_on is not None and inst_off is None:
            self.bad("Settings add: the 'Installing' line stays after the result")
        if not any(w[1] == "adding" for w in words):
            self.note("Settings add: the folded card never said 'adding': " + str(words))
        if not any(w[1] in ("added", "not added") for w in words):
            self.bad("Settings add: the folded card's word never became added / not added: " + str(words))
        self.scan("after the add's result")
        root = self.a.home / ".local/share/dev.aphesist.boopis/engine/profiles/kai/config.yaml"
        self.ev("settings-add-engine", kai_has_context7=("context7" in root.read_text()) if root.exists() else None)
        # More > Test, from the installed list
        more = '#hx-settings-page [data-conn-more="context7"]'
        if not self.c(more):
            back = self.mark('#hx-settings-page button', "Done") or self.mark('#hx-settings-page button', "Back to connectors")
            if back:
                self.press("Settings add: Done", back, expect_change=False)
            self.wait("the installed list", lambda: self.c(more), 15)
            time.sleep(1)
            self.shot("settings-list-after-add")
            self.scan("the list after the add")
        if not self.c(more):
            self.bad("Settings › Connectors for kai: no More on the installed context7 row"); return
        self.js(f"document.querySelector('{more}')?.scrollIntoView({{block:'center'}})"); time.sleep(0.8)
        self.press("Settings: More for context7", more, expect_change=False, force=True)
        time.sleep(0.8)
        self.shot("settings-more-menu")
        test = '[data-conn-test="context7"]'
        if not self.c(test):
            self.bad("Settings: the More menu has no Test"); return
        self.press("Settings: More › Test", test, expect_change=False, force=True)
        t2, seen, lastk = time.time(), [], None
        while time.time() - t2 < 40:
            x = self.js("const p=document.querySelector('#hx-settings-page'); return [(p?.querySelector('[data-conn-row=\"context7\"]')?.innerText||'').replace(/\\s+/g,' '), (p?.querySelector('[data-conn-status]')?.innerText||'').replace(/\\s+/g,' ')]") or ["", ""]
            if x != lastk:
                seen.append([round(time.time() - t2, 2), *x]); lastk = x
                if len(seen) <= 4:
                    self.shot(f"settings-test-{len(seen)}")
            if len(seen) > 1 and time.time() - t2 > 6 and time.time() - t2 - seen[-1][0] > 4:
                break
            time.sleep(0.2)
        self.ev("settings-more-test", timeline=seen)
        self.scan("after More › Test")
        lines = self.probe_lines()
        (self.out / "probe-lines.txt").write_text("\n".join(lines) + "\n")
        self.ev("probes", lines=lines)

    def conn_check(self) -> None:
        time.sleep(2)
        self.retest()
        self.connectors2("after-done")
        self.relaunch(pause=5)
        self.open_bot("boopis")
        time.sleep(3)
        row = self.conn_row()
        self.ev("row-after-relaunch", row=row, receipt=self.receipt())
        if row and row.get("add"):
            self.bad(f"after the relaunch the row offers to add an installed connector: {row['text'][-120:]}")
        self.js("document.querySelector('#hx-view-bots [data-ob=\"connector\"]')?.scrollIntoView({block:'center'})")
        time.sleep(1)
        self.shot("row-after-relaunch")
        t = self.thread()
        self.ev("quiet-thread", tail=t[-300:], propose_shown=("Propose a starter team" in t or "Job: onboarding" in t))
        if "Propose a starter team" in t or "Job: onboarding" in t:
            self.bad("after the relaunch the boopis chat shows the team proposal's prompt")
        self.connectors2("after-relaunch")
        self.library("boopis", "after-relaunch")

    def after(self) -> None:
        B = "#hx-view-bots "
        if getattr(self.o, "chat_keep2", False):
            self.chat_keep2()
            return
        if getattr(self.o, "retest_at", None) is not None:
            self.retest_after()
            return
        if getattr(self.o, "settings_add2", False):
            self.settings_add2()
            return
        if getattr(self.o, "settings_add", False):
            self.settings_add()
            return
        if getattr(self.o, "quiet_check", False):
            self.quiet_check()
            return
        if getattr(self.o, "dock_first", False):
            self.dock_first()
            return
        if getattr(self.o, "conn_check", False):
            self.conn_check()
            return
        if getattr(self.o, "chat_keep", False):
            self.chat_keep()
            return
        time.sleep(2)
        rows = self.js("return [...document.querySelectorAll('#hx-list-bots [data-value]')].filter(e=>e.getClientRects().length).map(e=>e.getAttribute('data-value'))") or []
        self.ev("sidebar-bots", rows=rows)
        if len([r for r in rows if r != "boopis"]) < 1:
            self.bad("after Done the sidebar shows no bot of the team")
        other = next((r for r in rows if r != "boopis"), None)
        if other:
            self.press(f"Sidebar: open {other}", f'#hx-list-bots [data-value="{other}"]')
            time.sleep(2)
            self.shot("bot-" + other)
        self.press("Sidebar: open boopis", '#hx-list-bots [data-value="boopis"]')
        time.sleep(2)
        self.press("boopis composer", B + ".k7-composer__text", expect_change=False)
        self.typekeys("hello boopis")
        self.typekeys("")
        got = self.wait("the boopis bot answers", lambda: "Your team is ready" in (self.js("return document.querySelector('#hx-view-bots')?.innerText||''") or ""), 90)
        self.shot("chat-answer")
        if not got:
            self.bad("the boopis bot did not answer a message after the first run: " + self.screen()["text"][-200:])
        if self.o.relaunch:
            self.relaunch()
        if self.o.replay:
            self.replay()

    def replay(self) -> None:
        B = "#hx-view-bots "
        if self.c('#hx-tab-bots') and not self.js("return !!document.querySelector('#hx-view-bots.is-active')"):
            self.press('the Bots tab', '#hx-tab-bots')
            time.sleep(1.5)
        if self.c('#hx-list-bots [data-value="boopis"]'):
            self.press('Sidebar: open boopis', '#hx-list-bots [data-value="boopis"]')
            time.sleep(1.5)
        self.press("boopis composer", B + ".k7-composer__text", expect_change=False)
        self.typekeys("please show me the tour again")
        self.typekeys("")
        ok = self.wait("the replay starts", lambda: self.js("return !!document.querySelector('.hx-first-run') || !!document.querySelector('#hx-view-session.is-active .ss-new__canvas[data-tour]')"), 90)
        self.shot("replay")
        self.ev("replay", started=bool(ok), screen=self.screen())
        if not ok:
            self.bad("asking the boopis bot to show the tour again did not replay it: " + self.screen()["text"][-200:])
        else:
            time.sleep(15)
            self.shot("replay-later")
            if getattr(self.o, "replay_quit", False):
                self.ev("replay-quit", what="quit in the middle of the replayed tour")
                tl = self.relaunch("app")
                if any("Pick up" in x[2] for x in tl):
                    self.bad("after quitting mid-replay the relaunch asked 'Pick up where we left off?'")

    def relaunch(self, expect: str = "app", pause: float = 4) -> list:
        """quit and start again; `expect`: "app" (no first run, bots kept) or "pickup" (the Pick up page). Returns the timeline"""
        self.ev("relaunch", what="quit the app and start it again on the same home", expect=expect)
        self.w.quit()
        time.sleep(pause)
        self.ev("procs-after-quit", ps=sh(f"pgrep -af '{self.a.root}' | grep -v xvfb | cut -c1-160"))
        self.relaunch_at = self.t()
        self.ev("relaunch-start", at=self.relaunch_at)
        self.w.new_session(self.a.app, [], timeout=180)
        self.w.call("POST", self.w.s("/window/rect"), {"width": 1440, "height": 900})
        (self.out / "state.json").write_text(json.dumps({"port": self.w.port, "sid": self.w.sid, "home": str(self.a.home), "root": str(self.a.root), "display": self.a.display}))
        t0 = time.time()
        timeline, last = [], None
        while time.time() - t0 < 120:
            s = self.screen()
            if s["text"] != last:
                timeline.append([self.t(), s["where"], s["text"][-160:], s["busy"]])
                last = s["text"]
            if expect == "pickup" and self.c('.ss-new__canvas [data-first="pickup"]'):
                break
            if expect == "app" and s["where"] in ("sessions", "bots") and s["text"] and "not answering" not in s["text"] and not self.js("return !!document.querySelector('.hx-first-run')"):
                if time.time() - t0 > 8:
                    break
            time.sleep(0.5)
        self.ev("relaunched", timeline=timeline[:30])
        self.shot("relaunched")
        if expect != "app":
            return timeline
        txt = " ".join(x[2] for x in timeline)
        if "not answering" in txt:
            self.bad("after the relaunch: 'engine is not answering' was shown")
        if "Let’s start" in txt or "This is Sessions" in txt or "Pick up where" in txt or "A model to think with" in txt:
            self.bad("after the relaunch the first run played again")
        if self.c('#hx-tab-bots') and not self.js("return !!document.querySelector('#hx-view-bots.is-active')"):
            self.press('after the relaunch: the Bots tab', '#hx-tab-bots')
            time.sleep(2)
        rows = self.js("return [...document.querySelectorAll('#hx-list-bots [data-value]')].map(e=>e.getAttribute('data-value'))") or []
        time.sleep(1.5)
        tail = self.js("const s=document.querySelector('#hx-view-bots .bt-scroll'); const live=[...document.querySelectorAll('#hx-view-bots [data-kit~=\"AskCard\"]')].filter(c=>c.getClientRects().length && [...c.querySelectorAll('button')].some(b=>/Hold to|Change it|Later/.test(b.innerText) && !b.closest('[inert]'))).map(c=>c.innerText.replace(/\\s+/g,' ').slice(0,160)); return {left_to_scroll: s? Math.round(s.scrollHeight - s.clientHeight - s.scrollTop):null, live}")
        self.ev("relaunch-thread", **(tail or {}))
        self.ev("relaunch-receipt", receipt=self.receipt(), row=self.conn_row())
        rs, lastr, t0r = [], None, time.time()
        while time.time() - t0r < 10:
            r = self.conn_row() or {}
            k = (r.get("key"), (r.get("text") or "")[40:200])
            if k != lastr:
                rs.append([round(time.time() - t0r, 2), r.get("key"), (r.get("text") or "")[40:200]]); lastr = k
            time.sleep(0.25)
        self.ev("relaunch-row", seen=rs)
        if tail and tail.get("live"):
            self.bad(f"after the relaunch the thread holds a live card: {tail['live'][0][:120]}")
        if tail and (tail.get("left_to_scroll") or 0) > 40:
            self.bad(f"after the relaunch the chat did not open at its end ({tail['left_to_scroll']} px left to scroll)")
        self.shot("relaunched-bots")
        if len(rows) < 2:
            self.bad(f"after the relaunch the bots are not in the sidebar ({rows})")
        self.ev("relaunch-bots", rows=rows)
        return timeline


def contact(out: Path) -> None:
    """one frame per second, 6 columns, 480 px wide each, time-stamped: sheet-01.jpg, ... (30 s a sheet)"""
    font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    vf = (f"fps=1,scale=480:-1,drawtext=fontfile={font}:text='%{{pts\\:hms}}':x=8:y=8:fontsize=22:fontcolor=yellow:box=1:boxcolor=black@0.7,"
          "tile=6x5:padding=4:color=gray")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(out / "pass.mp4"), "-vf", vf, "-q:v", "3", str(out / "sheet-%02d.jpg")], check=False)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("app")
    ap.add_argument("--out", required=True)
    ap.add_argument("--try", dest="try_", default="primary", choices=["primary", "other", "skip"])
    ap.add_argument("--poke", action="store_true")
    ap.add_argument("--greet", default="yes", choices=["yes", "what"])
    ap.add_argument("--place", default="later", choices=["later", "here"])
    ap.add_argument("--docker", type=float, default=None)
    ap.add_argument("--name", default="offered", choices=["offered", "typed"])
    ap.add_argument("--fail-enable", type=int, default=0)
    ap.add_argument("--way-out", action="store_true")
    ap.add_argument("--relaunch", action="store_true")
    ap.add_argument("--replay", action="store_true")
    ap.add_argument("--hold", action="store_true")
    ap.add_argument("--linger", type=float, default=0, help="after Done, watch the chat this long for the move to the container")
    ap.add_argument("--rest-centre", action="store_true", help="the pointer goes back to the window's centre after every press")
    ap.add_argument("--replay-quit", action="store_true", help="quit in the middle of the replayed tour, then relaunch")
    ap.add_argument("--quit-at-beat", type=int, default=0, help="quit during the real first run's tour at this beat, then relaunch")
    ap.add_argument("--resume", default="pickup", choices=["pickup", "again", "finish"])
    ap.add_argument("--no-change", action="store_true", help="do not press Change it (the stand-in proposes the same plan again)")
    ap.add_argument("--plain", action="store_true", help="do not press the store row or Change it (known UI defects; keeps the run on the build)")
    ap.add_argument("--chat-keep", action="store_true", help="after Done: two exchanges with boopis, one with kai, quit, relaunch; then quit mid-reply and relaunch; Settings › Connectors before and after")
    ap.add_argument("--chat-keep2", action="store_true", help="b15: exchanges, relaunch, read-back (sidebar and dock first opens), a cut-off message with Ask again, one session in state.db")
    ap.add_argument("--conn-check", action="store_true", help="b15: the store row and Settings › Connectors (main and kai) after Done and after a relaunch")
    ap.add_argument("--dock-first", action="store_true", help="b15: kai's first open after a relaunch from the dock")
    ap.add_argument("--quiet-check", action="store_true", help="b16: nothing said to boopis after Done, relaunch: no proposal bubble, Library")
    ap.add_argument("--disk-full", action="store_true", help="b16: Let's start on a data folder too small for the runtime (PASS_SMALL_DATA_MB); the setup page")
    ap.add_argument("--retest-at", type=float, default=None, help="b18: press the row's Test again this many s after Done, watch it end, then relaunch")
    ap.add_argument("--settings-add2", action="store_true", help="b18: the Settings add for kai with its fold, words, Installing line, a DOM scan, then More > Test and a scan")
    ap.add_argument("--settings-add", action="store_true", help="b17: after the first run, add Context7 for kai from Settings › Connectors")
    o = ap.parse_args()
    o.relaunch_ok = False
    if o.place == "here" and o.docker is None:
        o.docker = 120
    out = Path(o.out).resolve()
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    app = o.app
    if app.endswith(".AppImage"):
        dest = out.parent / ("appimage-" + Path(app).resolve().parent.name)
        if not (dest / "squashfs-root" / "AppRun").exists():
            dest.mkdir(parents=True, exist_ok=True)
            subprocess.run([str(Path(app).resolve()), "--appimage-extract"], cwd=dest, stdout=subprocess.DEVNULL, check=True)
        app = str(dest / "squashfs-root" / "AppRun")
    pa = PassApp(app, out, docker=o.docker)
    p = None
    try:
        pa.start()
        (out / "state.json").write_text(json.dumps({"port": pa.wd.port, "sid": pa.wd.sid, "home": str(pa.home), "root": str(pa.root), "display": pa.display}))
        p = P(pa, out, o)
        try:
            p.run()
        except Exception as e:
            p.bad(f"the pass broke: {e!r}"[:400])
        if o.hold:
            print("holding; touch", out / "stop", flush=True)
            while not (out / "stop").exists():
                time.sleep(1)
    finally:
        pa.close()
        if p:
            contact(out)
            cuts = subprocess.run([sys.executable, "-I", str(HERE / "cuts.py"), str(out / "pass.mp4"), "--min", "0.12"], capture_output=True, text=True).stdout
            presses = [json.loads(l) for l in (out / "events.jsonl").read_text().splitlines() if '"kind": "press"' in l]
            dead = [f"{e['t']}s {e['label']}" for e in presses if not e.get("reacted")]
            (out / "report.md").write_text(
                "# Pass " + out.name + "\n\n## Problems (video time)\n" + "\n".join("- " + x for x in p.problems) +
                "\n\n## Notes\n" + "\n".join("- " + x for x in p.notes) +
                "\n\n## Waits over 2 s and what the screen showed\n" + "\n".join("- " + x for x in p.slow) +
                "\n\n## Presses with no visible reaction within 1 s\n" + "\n".join("- " + x for x in dead) +
                "\n\n## Cuts and still stretches (cuts.py; a cut is >12% of the window changing in one frame)\n```\n" + cuts + "```\n")
    return 1 if (p is None or p.problems) else 0


if __name__ == "__main__":
    sys.exit(main())
