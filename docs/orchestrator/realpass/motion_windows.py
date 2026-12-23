"""The four motion windows of a pass2 run recorded at 30 fps: the hand-off, a card folding, the team card arriving, the build finishing.
For each: every-frame stats (motion.py) and a larger 15 fps tile sheet to look at.

    python3 -I motion_windows.py <pass dir>
"""
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main() -> None:
    d = Path(sys.argv[1])
    ev = [json.loads(l) for l in (d / "events.jsonl").read_text().splitlines()]
    w = {}
    cc = next((e for e in ev if e["kind"] == "careful-count"), None)
    bo = next((e for e in ev if e["kind"] == "bots-open"), None)
    if cc and bo:
        one = next((t for t, s in cc["counts"] if "Opening Bots in 1" in s), cc["counts"][-1][0])
        w["handoff"] = (one - 0.2, bo["t"] + 3.0 - (one - 0.2))
    gr = next((e for e in ev if e["kind"] == "press" and e.get("label", "").startswith("Greet")), None)
    if gr:
        w["fold"] = (gr["t"] - 0.1, 1.8)
    nm = next((e for e in ev if e["kind"] == "press" and e.get("label", "").startswith("Name")), None)
    pw = next((e for e in ev if e["kind"] == "wait" and "team plan" in e.get("label", "")), None)
    if nm:
        end = (pw["t"] if pw else nm["t"] + 3) + 1.5
        w["teamcard"] = (nm["t"], end - nm["t"])
    bs = next((e for e in ev if e["kind"] == "built-sidebar"), None)
    if bs:
        w["built"] = (bs["t"] - 3.0, 3.5)
    out = {}
    for k, (s, dur) in w.items():
        r = subprocess.run([sys.executable, "-I", str(HERE / "motion.py"), str(d / "pass.mp4"), f"{s:.2f}", f"{dur:.2f}", str(d / f"m-{k}")], capture_output=True, text=True)
        out[k] = {"window": [round(s, 2), round(s + dur, 2)], "stats": json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else r.stderr[-300:]}
        n = int(dur * 15)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{s:.2f}", "-i", str(d / "pass.mp4"), "-t", f"{dur:.2f}", "-vf",
                        f"fps=15,scale=640:-1,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='%{{pts\\:hms}}':x=6:y=6:fontsize=16:fontcolor=yellow:box=1:boxcolor=black@0.7,tile=5x{(n + 4) // 5}:padding=3",
                        "-frames:v", "1", "-q:v", "3", str(d / f"look-{k}.jpg")], check=False)
    (d / "motion.json").write_text(json.dumps(out, indent=1))
    print(json.dumps({k: {"window": v["window"], "max_changed": (v["stats"] or {}).get("max_changed") if isinstance(v["stats"], dict) else v["stats"],
                          "whole_view_jumps": len(v["stats"].get("whole_view_jumps", [])) if isinstance(v["stats"], dict) else None,
                          "card_size_jumps": [(x[0], x[1]) for x in v["stats"].get("card_size_jumps", [])][:8] if isinstance(v["stats"], dict) else None} for k, v in out.items()}, indent=1))


if __name__ == "__main__":
    main()
