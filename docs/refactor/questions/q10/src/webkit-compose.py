# Joins the three WebKitGTK grabs (drop-shadow, feMorphology, blur and cut) into one labelled still. Usage: python3 -I webkit-compose.py A B C OUT
import sys
from PIL import Image, ImageDraw, ImageFont
F = lambda n: ImageFont.load_default(size=n)
ims = [Image.open(f).convert('RGB').crop((20, 20, 440, 300)) for f in sys.argv[1:4]]
W = Image.new('RGB', (1400, 480), (14, 14, 14)); d = ImageDraw.Draw(W)
d.text((20, 14), 'Q-10 · option D in WebKitGTK 2.52.6, dark', font=F(22), fill=(245, 245, 245))
d.text((20, 44), 'CPU path (WEBKIT_DISABLE_DMABUF_RENDERER=1), 2x, every shape selected; the page is src/perf.html', font=F(15), fill=(170, 170, 170))
cols = [('drop-shadow chain', '16 shadows at 1 px (under 1 px they draw as 0 here):', 'a ring about 2 px wide, 2 px out'),
        ('SVG, feMorphology', 'a square dilation: flat sides', 'on round shapes'),
        ('SVG, blur and cut (used)', '2 px gap, 1.5 px ring,', 'colours from the tokens')]
for i, (t, u, v) in enumerate(cols):
    x = 20 + i * 460
    d.text((x, 84), t, font=F(20), fill=(245, 245, 245)); d.text((x, 112), u, font=F(14), fill=(170, 170, 170)); d.text((x, 130), v, font=F(14), fill=(170, 170, 170))
    W.paste(ims[i], (x, 170))
W.save(sys.argv[4], optimize=True)
