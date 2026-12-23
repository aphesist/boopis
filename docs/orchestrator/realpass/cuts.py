"""Find cuts in a pass's video: moments where a large part of the window changes in one frame (0.1 s at 10 fps) with the frames
before and after it still, which a person sees as content replaced at once (no motion). Also long still stretches.

    python3 -I cuts.py <pass.mp4> [--min 0.12] > cuts.txt
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops


def frames(video: str, d: Path) -> list[Path]:
    subprocess.run(["ffmpeg", "-loglevel", "error", "-i", video, "-vf", "fps=10,scale=360:-1,format=gray", str(d / "f%05d.png")], check=True)
    return sorted(d.glob("f*.png"))


def changed(a: Image.Image, b: Image.Image) -> float:
    diff = ImageChops.difference(a, b).point(lambda v: 255 if v > 24 else 0)
    return sum(diff.histogram()[255:]) / (a.width * a.height)


def main() -> None:
    video = sys.argv[1]
    lim = float(sys.argv[sys.argv.index("--min") + 1]) if "--min" in sys.argv else 0.12
    with tempfile.TemporaryDirectory() as t:
        fs = frames(video, Path(t))
        imgs = [Image.open(f) for f in fs]
        ch = [0.0] + [changed(imgs[i - 1], imgs[i]) for i in range(1, len(imgs))]
    for i in range(2, len(ch) - 2):
        # one frame carries a large change, its neighbours almost none: a cut, not a transition
        if ch[i] >= lim and ch[i - 1] < lim / 4 and ch[i + 1] < lim / 4:
            print(f"{i / 10:7.1f}s cut: {ch[i] * 100:.0f}% of the window changed in one frame")
    still, start = 0, 0
    for i, c in enumerate(ch):
        if c < 0.002:
            if not still:
                start = i
            still += 1
        else:
            if still >= 50:
                print(f"{start / 10:7.1f}s still for {still / 10:.1f} s")
            still = 0


if __name__ == "__main__":
    main()
