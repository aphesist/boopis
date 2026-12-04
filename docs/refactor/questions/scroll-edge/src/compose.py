#!/usr/bin/python3.12
"""Crops the top and bottom edge of a scroller from a 2x screenshot and stacks them under a label: compose.py SHOT RECT_JSON LABEL OUT.png
RECT_JSON is stage.js's result in CSS px (left, right, top, bottom); each crop is the 96 px beside its edge."""
import json, sys
from PIL import Image, ImageDraw, ImageFont

shot, rect, label, out = sys.argv[1], json.loads(sys.argv[2]), sys.argv[3], sys.argv[4]
im = Image.open(shot).convert('RGB')
s, band = 2, 96
L, R = int(rect['left'] * s), int(rect['right'] * s)
top = im.crop((L, int(rect['top'] * s), R, int((rect['top'] + band) * s)))
bot = im.crop((L, int((rect['bottom'] - band) * s), R, int(rect['bottom'] * s)))
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 26)
small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 20)
head, gap, w = 56, 36, R - L
canvas = Image.new('RGB', (w, head + top.height + gap + bot.height), (40, 40, 40))
d = ImageDraw.Draw(canvas)
d.text((16, 14), label, fill=(235, 235, 235), font=font)
canvas.paste(top, (0, head))
d.text((16, head + top.height + 7), 'bottom edge (above: top edge; 28 px edge = 56 device px)', fill=(190, 190, 190), font=small)
canvas.paste(bot, (0, head + top.height + gap))
canvas.save(out, optimize=True)
