#!/usr/bin/python3.12
"""Before beside after, cropped to the scene's region, labelled: side.py BEFORE.png AFTER.png REGION_JSON LABEL OUT.png (2x screenshots, region in CSS px)."""
import json, sys
from PIL import Image, ImageDraw, ImageFont

b, a, r, label, out = sys.argv[1], sys.argv[2], json.loads(sys.argv[3]), sys.argv[4], sys.argv[5]
s = 2
box = (int(r['left'] * s), int(r['top'] * s), int(r['right'] * s), int(r['bottom'] * s))
ims = [Image.open(p).convert('RGB').crop(box) for p in (b, a)]
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 22)
head, gap = 84, 24
c = Image.new('RGB', (ims[0].width + gap + ims[1].width, head + ims[0].height), (40, 40, 40))
d = ImageDraw.Draw(c)
d.text((12, 10), label, fill=(235, 235, 235), font=font)
d.text((12, 46), 'before (2cfe1a3a)', fill=(200, 200, 200), font=font)
d.text((ims[0].width + gap + 12, 46), 'after', fill=(200, 200, 200), font=font)
c.paste(ims[0], (0, head))
c.paste(ims[1], (ims[0].width + gap, head))
c.save(out, optimize=True)
