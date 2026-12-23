"""N fresh launches to Hello's "Let's start": is it reachable (the top element at its centre), how long until it is, and whether the
launch page ever stood over it. Each launch is a new home; the window is recorded.

    python3 -I launches.py <AppRun> <out dir> [N]
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from passapp import PassApp  # noqa: E402

PROBE = (HERE / "probe.js").read_text()


def one(app: str, out: Path) -> dict:
    a = PassApp(app, out)
    res = {"ok": False}
    try:
        a.start()
        w = a.wd
        w.call("POST", w.s("/window/rect"), {"width": 1440, "height": 900})
        t0 = time.time()
        covered_seen, timeline = False, []
        while time.time() - t0 < 45:
            st = w.js("return {launch: !!document.querySelector('.hx-first-run[data-fr-launch]'), hello: !!document.querySelector('.hx-first-run [data-setup=\"start\"]'),"
                      " text: (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,80)}")
            if not timeline or timeline[-1][1:] != [st["launch"], st["hello"], st["text"]]:
                timeline.append([round(time.time() - t0, 2), st["launch"], st["hello"], st["text"]])
            if st["hello"]:
                p = w.js(PROBE, '.hx-first-run [data-setup="start"]')
                it = (p.get("items") or [None])[0]
                if st["launch"]:
                    covered_seen = True
                if it and it["hitIsIt"] and not it["blockers"]:
                    res = {"ok": True, "s": round(time.time() - t0, 2), "covered_seen": covered_seen}
                    break
            time.sleep(0.2)
        res["timeline"] = timeline
        if not res["ok"]:
            res["covered_seen"] = covered_seen
    finally:
        a.close()
    return res


def main() -> None:
    app, out, n = sys.argv[1], Path(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 6
    out.mkdir(parents=True, exist_ok=True)
    results = []
    for i in range(n):
        r = one(app, out / f"launch-{i + 1}")
        results.append(r)
        print(f"launch {i + 1}: {'reachable' if r['ok'] else 'NOT reachable'} after {r.get('s')} s; launch page over Hello seen: {r.get('covered_seen')}", flush=True)
    (out / "launches.json").write_text(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()
