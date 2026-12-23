"""Every frame of a stretch of a pass's video (30 fps): a strip, and between each pair of neighbouring frames how much of the window
changed and where. A neighbouring pair that differs by most of the window (a whole view) or by a whole card-sized block at once is a cut.

    python3 -I motion.py <video> <start s> <dur s> <out prefix> [crop x:y:w:h]
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def main() -> None:
    video, start, dur, prefix = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
    crop = (",crop=" + sys.argv[5]) if len(sys.argv) > 5 else ""
    n = int(dur * 30)
    cols = 10
    vf = (f"fps=30{crop},scale=288:-1,drawtext=fontfile={FONT}:text='%{{pts\\:hms}}':x=4:y=4:fontsize=14:fontcolor=yellow:box=1:boxcolor=black@0.7,"
          f"tile={cols}x{(n + cols - 1) // cols}:padding=2:color=gray")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{start:.3f}", "-i", video, "-t", f"{dur:.3f}", "-vf", vf, "-frames:v", "1", "-q:v", "3", prefix + "-strip.jpg"], check=False)
    rows = []
    with tempfile.TemporaryDirectory() as t:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{start:.3f}", "-i", video, "-t", f"{dur:.3f}", "-vf", f"fps=30{crop},scale=720:-1,format=gray", f"{t}/f%04d.png"], check=False)
        fs = sorted(Path(t).glob("f*.png"))
        prev = None
        for i, f in enumerate(fs):
            im = Image.open(f)
            if prev is not None:
                d = ImageChops.difference(prev, im).point(lambda v: 255 if v > 28 else 0)
                frac = sum(d.histogram()[255:]) / (im.width * im.height)
                box = d.getbbox()
                area = ((box[2] - box[0]) * (box[3] - box[1]) / (im.width * im.height)) if box else 0
                rows.append({"t": round(start + i / 30, 3), "changed": round(frac, 3), "bbox_area": round(area, 3), "bbox": box})
            prev = im
    big = [r for r in rows if r["changed"] >= 0.25]
    blocky = [r for r in rows if 0.04 <= r["changed"] < 0.25]
    out = {"frames": len(rows) + 1, "whole_view_jumps": big, "card_size_jumps": blocky, "max_changed": max((r["changed"] for r in rows), default=0)}
    Path(prefix + "-frames.json").write_text(json.dumps({"summary": out, "pairs": rows}, indent=1))
    print(json.dumps({k: (v if not isinstance(v, list) else [(r["t"], r["changed"], r["bbox_area"]) for r in v]) for k, v in out.items()}))


if __name__ == "__main__":
    main()
