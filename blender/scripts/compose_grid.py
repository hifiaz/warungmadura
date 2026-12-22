#!/usr/bin/env python3
"""Horizontally compose pose frames into a grid strip (system python: PIL).
    python3 compose_grid.py OUT.jpg COLS FRAME1.png FRAME2.png ...
"""
import sys

from PIL import Image

out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert("RGB") for f in files]
w, h = ims[0].size
rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (w * cols, h * rows), (18, 16, 14))
for i, im in enumerate(ims):
    sheet.paste(im, ((i % cols) * w, (i // cols) * h))
sheet.save(out, quality=90)
print("GRID", out, sheet.size)
