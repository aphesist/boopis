#!/usr/bin/python3.12
"""Lay out a journey's frames as one small labelled JPEG: strip.py OUT.jpg TITLE 'LABEL=FRAME.jpg' ..."""
import io, sys
from PIL import Image, ImageDraw

out, title, items = sys.argv[1], sys.argv[2], [a.rsplit('=', 1) for a in sys.argv[3:]]
COLS, TW = 3, 480
frames = [(lab, Image.open(p).convert('RGB')) for lab, p in items]
th = round(frames[0][1].height * TW / frames[0][1].width)
rows = (len(frames) + COLS - 1) // COLS
sheet = Image.new('RGB', (COLS * TW, 18 + rows * (th + 16)), (20, 20, 20))
d = ImageDraw.Draw(sheet)
d.text((4, 3), title, fill=(230, 230, 230))
for i, (lab, im) in enumerate(frames):
    x, y = (i % COLS) * TW, 18 + (i // COLS) * (th + 16)
    sheet.paste(im.resize((TW, th), Image.LANCZOS), (x, y + 14))
    d.text((x + 4, y + 1), lab, fill=(255, 210, 90))
# under ~150 KB: lower the quality before the size
for q in (70, 60, 50, 40):
    buf = io.BytesIO()
    sheet.save(buf, 'JPEG', quality=q, optimize=True)
    if buf.tell() < 150_000:
        break
open(out, 'wb').write(buf.getvalue())
