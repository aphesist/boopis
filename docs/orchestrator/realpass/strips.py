"""Strips from a pass2 run's video, at the moments the events name: the hand-off and Bots opening (10 fps), one answered card folding
(10 fps), and a relaunch (2 fps, with when the window first paints anything and when the first real view shows).

    python3 -I strips.py <pass dir>
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageStat

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def strip(video: Path, start: float, dur: float, fps: int, out: Path, cols: int = 6, width: int = 480) -> None:
    vf = (f"fps={fps},scale={width}:-1,drawtext=fontfile={FONT}:text='%{{pts\\:hms}}':x=6:y=6:fontsize=18:fontcolor=yellow:box=1:boxcolor=black@0.7,"
          f"tile={cols}x{max(1, int(dur * fps / cols + 0.999))}:padding=3:color=gray")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{max(0, start):.2f}", "-i", str(video), "-t", f"{dur:.2f}",
                    "-vf", vf, "-frames:v", "1", "-q:v", "3", str(out)], check=False)


def paint(video: Path, start: float, dur: float) -> list:
    """per 0.1 s from `start`: how much the frame varies (an empty window is one flat colour: stddev near 0)"""
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{start:.2f}", "-i", str(video), "-t", f"{dur:.2f}", "-vf", "fps=10,scale=360:-1,format=gray", f"{t}/f%04d.png"], check=False)
        return [round(ImageStat.Stat(Image.open(f)).stddev[0], 1) for f in sorted(Path(t).glob("f*.png"))]


def main() -> None:
    d = Path(sys.argv[1])
    video = d / "pass.mp4"
    ev = [json.loads(l) for l in (d / "events.jsonl").read_text().splitlines()]
    out = {}
    bo = next((e for e in ev if e["kind"] == "bots-open"), None)
    if bo:
        strip(video, bo["t"] - 8, 10, 10, d / "strip-handoff-10fps.jpg", cols=10, width=288)
        out["handoff"] = f"{bo['t'] - 8:.1f}-{bo['t'] + 2:.1f}s"
    gr = next((e for e in ev if e["kind"] == "press" and e.get("label", "").startswith("Greet")), None)
    if gr:
        strip(video, gr["t"] - 0.3, 2.4, 10, d / "strip-card-fold-10fps.jpg", cols=8, width=360)
        out["card-fold"] = f"{gr['t'] - 0.3:.1f}-{gr['t'] + 2.1:.1f}s"
    for i, rl in enumerate(e for e in ev if e["kind"] == "relaunch-start"):
        strip(video, rl["t"], 30, 2, d / f"strip-relaunch{i + 1}-2fps.jpg", cols=10, width=288)
        sd = paint(video, rl["t"], 30)
        first = next((k for k, v in enumerate(sd) if v > 1.0), None)
        real = next((k for k, v in enumerate(sd) if v > 12.0), None)
        empty_after = [k / 10 for k, v in enumerate(sd) if first is not None and k > first + 3 and v <= 1.0]
        out[f"relaunch{i + 1}"] = {"from": rl["t"], "first_paint_s": first / 10 if first is not None else None,
                                   "first_view_s": real / 10 if real is not None else None,
                                   "empty_frames_after_first_paint_s": empty_after[:20], "stddev_per_0.1s": sd[:120]}
    (d / "strips.json").write_text(json.dumps(out, indent=1))
    print(json.dumps({k: (v if not isinstance(v, dict) else {kk: vv for kk, vv in v.items() if kk != "stddev_per_0.1s"}) for k, v in out.items()}, indent=1))


if __name__ == "__main__":
    main()
