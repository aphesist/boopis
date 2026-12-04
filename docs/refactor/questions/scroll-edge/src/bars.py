#!/usr/bin/python3.12
"""The scroller's right side, full height, before beside after, so the bar's column and where the edges stop can be seen:
bars.py BEFORE.png BEFORE.json AFTER.png AFTER.json LABEL OUT.png (frame-shots.mjs's screenshots and stage results)."""
import json, sys
from PIL import Image, ImageDraw, ImageFont

def strip(png, js):
    r, s, w = json.load(open(js))['r'], 2, 160
    return Image.open(png).convert('RGB').crop((int((r['right'] - w) * s), int(r['top'] * s), int(r['right'] * s), int(r.get('sbottom', r['bottom']) * s)))

a, b = strip(sys.argv[1], sys.argv[2]), strip(sys.argv[3], sys.argv[4])
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 22)
head, gap = 84, 24
c = Image.new('RGB', (a.width + gap + b.width, head + max(a.height, b.height)), (40, 40, 40))
d = ImageDraw.Draw(c)
d.text((12, 10), sys.argv[5], fill=(235, 235, 235), font=font)
d.text((12, 46), 'before', fill=(200, 200, 200), font=font)
d.text((a.width + gap + 12, 46), 'after', fill=(200, 200, 200), font=font)
c.paste(a, (0, head))
c.paste(b, (a.width + gap, head))
c.save(sys.argv[6], optimize=True)
