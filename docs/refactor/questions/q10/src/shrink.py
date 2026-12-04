# Shrinks a still to a 256-colour PNG (the renders are flat UI; the size cap is 250 KB). Usage: python3 -I shrink.py FILE
import sys
from PIL import Image
f = sys.argv[1]
Image.open(f).convert('RGB').quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(f, optimize=True)
