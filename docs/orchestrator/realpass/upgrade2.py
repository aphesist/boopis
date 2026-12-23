"""The owner's upgrade, with the bundled engine: the OLD build is set up (Hello, the model, Try it) and left on the Sessions part,
the app quits (its engine lives on), then the NEW build starts on the same home and the first run is played to the end from
wherever the new build takes it (Hello again, a pick-up question, or the part it resumes).

    python3 -I upgrade2.py <old AppRun|AppImage> <new AppRun> --out DIR [pass2 variant flags]

Same outputs as pass2.py (video, sheets, report.md); report.md also says what the new build showed first and how long the window
stayed silent.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import pass2  # noqa: E402
from passapp import PassApp  # noqa: E402


def main() -> int:
    old, new = sys.argv[1], sys.argv[2]
    sys.argv = [sys.argv[0], new] + sys.argv[3:]
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("app")
    ap.add_argument("--out", required=True)
    ap.add_argument("--try", dest="try_", default="skip")
    ap.add_argument("--poke", action="store_true")
    ap.add_argument("--greet", default="yes")
    ap.add_argument("--place", default="later")
    ap.add_argument("--docker", type=float, default=None)
    ap.add_argument("--name", default="offered")
    ap.add_argument("--fail-enable", type=int, default=0)
    ap.add_argument("--way-out", action="store_true")
    ap.add_argument("--relaunch", action="store_true")
    ap.add_argument("--replay", action="store_true")
    ap.add_argument("--rest-centre", action="store_true")
    ap.add_argument("--plain", action="store_true")
    ap.add_argument("--linger", type=float, default=0)
    o = ap.parse_args()
    o.relaunch_ok = False
    out = Path(o.out)
    if out.exists():
        import shutil
        shutil.rmtree(out)
    out.mkdir(parents=True)
    a = PassApp(old, out)
    p = None
    try:
        a.start()
        p = pass2.P(a, out, o)
        w = a.wd
        w.call("POST", w.s("/window/rect"), {"width": 1440, "height": 900})
        p.ev("OLD", app=old)
        p.wait("old Hello", lambda: p.c('.hx-first-run [data-setup="start"]'), 180)
        time.sleep(1)
        p.press("OLD: Let's start", '.hx-first-run [data-setup="start"]')
        p.wait("old model", lambda: p.c('.hx-first-run [data-setup="use"]') or p.c('.hx-first-run [data-setup="skip-try"]'), 300)
        if p.c('.hx-first-run [data-setup="use"]'):
            p.press("OLD: Use", '.hx-first-run [data-setup="use"]')
            p.wait("old Try it", lambda: p.c('.hx-first-run [data-setup="skip-try"]'), 300)
        time.sleep(2)
        p.press("OLD: Skip the example", '.hx-first-run [data-setup="skip-try"]')
        p.wait("old Sessions", lambda: p.screen()["where"] == "sessions", 60)
        time.sleep(5)
        p.shot("old-sessions")
        p.ev("old-quit", ps=subprocess.run(f"pgrep -af '{a.root}' | grep -v xvfb | cut -c1-160", shell=True, capture_output=True, text=True).stdout)
        w.quit()
        time.sleep(5)
        p.ev("after-old-quit", ps=subprocess.run(f"pgrep -af '{a.root}' | grep -v xvfb | cut -c1-160", shell=True, capture_output=True, text=True).stdout)
        a.app = str(Path(new).resolve())
        w.new_session(a.app, [], timeout=180)
        w.call("POST", w.s("/window/rect"), {"width": 1440, "height": 900})
        p.ev("NEW", app=new)
        t0 = time.time()
        first, timeline, last = None, [], None
        while time.time() - t0 < 180:
            s = p.screen()
            if s["text"] != last:
                timeline.append([p.t(), s["where"], s["text"][-160:]])
                last = s["text"]
            if "not answering" in s["text"]:
                p.bad("the new build shows 'engine is not answering'")
            if p.c('.hx-first-run [data-setup="start"]'):
                first = "hello"; break
            if p.c('.ss-new__canvas [data-first="pickup"]'):
                first = "pickup"; break
            if s["where"] in ("sessions", "bots") and (s["tour"] or p.c(".ss-new__canvas [data-first-careful]") or s["where"] == "bots"):
                first = s["where"]; break
            time.sleep(0.5)
        p.ev("new-first", first=first, s=round(time.time() - t0, 1), timeline=timeline[:20])
        p.note(f"the new build first showed: {first} after {time.time() - t0:.1f} s")
        p.shot("new-first")
        if first == "hello":
            p.run()
        elif first in ("pickup", "sessions", "bots"):
            if first == "pickup":
                p.press("NEW: Pick up", '.ss-new__canvas [data-first="pickup"]')
            if p.screen()["where"] == "sessions":
                p.tour()
                p.wait("the hand-off opens Bots", lambda: p.js("return !!document.querySelector('#hx-view-bots.is-active')"), 60)
            p.bots()
            if o.relaunch_ok:
                p.after()
        else:
            p.bad("the new build showed nothing usable within 180 s: " + json.dumps(timeline[-3:]))
    except Exception as e:
        if p:
            p.bad(f"the pass broke: {e!r}"[:300])
    finally:
        a.close()
        if p:
            pass2.contact(out)
            (out / "report.md").write_text("# Upgrade " + out.name + "\n\n## Problems\n" + "\n".join("- " + x for x in p.problems) +
                                           "\n\n## Notes\n" + "\n".join("- " + x for x in p.notes) +
                                           "\n\n## Waits over 2 s\n" + "\n".join("- " + x for x in p.slow) + "\n")
    return 1 if (p is None or p.problems) else 0


if __name__ == "__main__":
    sys.exit(main())
