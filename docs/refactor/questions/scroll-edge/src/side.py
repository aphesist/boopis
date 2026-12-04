#!/usr/bin/python3.12
"""Columns of the top and bottom edge crops, one per treatment, labelled: side.py OUT.png '[{png, r, label}, ...]' (r in CSS px)."""
import json, sys
from PIL import Image, ImageDraw, ImageFont

out, cols = sys.argv[1], json.loads(sys.argv[2])
s, band, w = 2, 96, 380
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 22)
small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 18)
head, gap, sep = 50, 30, 16
H = head + band * s + gap + band * s + 34
canvas = Image.new('RGB', (len(cols) * (w * s + sep) - sep, H), (40, 40, 40))
d = ImageDraw.Draw(canvas)
for i, c in enumerate(cols):
    im, r, x = Image.open(c['png']).convert('RGB'), c['r'], i * (w * s + sep)
    L = int((r['left'] + 24) * s)
    top = im.crop((L, int(r['top'] * s), L + w * s, int((r['top'] + band) * s)))
    bot = im.crop((L, int((r['bottom'] - band) * s), L + w * s, int(r['bottom'] * s)))
    d.text((x + 12, 12), c['label'], fill=(235, 235, 235), font=font)
    canvas.paste(top, (x, head))
    d.text((x + 12, head + band * s + 5), 'bottom edge, at the composer', fill=(190, 190, 190), font=small)
    canvas.paste(bot, (x, head + band * s + gap))
d.text((12, H - 28), 'the chat, dark, Chromium, 2x, the same scroll position; the edge is 28 px (56 device px); top crop above, bottom below', fill=(200, 200, 200), font=small)
canvas.save(out, optimize=True)
