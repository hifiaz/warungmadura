#!/usr/bin/env python3
"""Warung Madura 3D - unified draw-call atlas for build_warung.py (system python: PIL).

    python3 blender/scripts/gen_kit_atlas.py blender/textures/_kit_atlas.json

atlas.png (1024x1024, 8x8 grid cells 128 px):
  cols 0-1, rows 0-1  (256x256)  : labels.png (4 fictional labels, resized 2x)
  cols 0-5, rows 2-5  (768x512)  : floor tiles baked over the whole 6.12x4.12 m floor
  remaining 36 cells             : flat colour swatches (JSON: {"colors": ["#rrggbb", ...]})
"""
import json
import sys

from PIL import Image

HERE = __file__.rsplit("/", 1)[0]
TEX = HERE.rsplit("/", 2)[0] + "/blender/textures"

N = 1024
CELL = N // 8


def main():
    cfg = json.load(open(sys.argv[1]))
    colors = cfg["colors"]
    atlas = Image.new("RGB", (N, N), (128, 128, 128))

    # 1) labels -> 256x256 top-left
    labels = Image.open(TEX + "/labels.png").convert("RGB").resize((2 * CELL, 2 * CELL), Image.LANCZOS)
    atlas.paste(labels, (0, 0))

    # 2) floor tiles -> 768x512 block (cols 0-5, rows 2-5); source 1024 = 2x2 tiles = 1.2 m
    quad = round((6 * CELL) / (6.12 / 1.2))  # ~151 px per 1.2 m quad (6 cols = 6.12 m)
    src = Image.open(TEX + "/floor_tile_albedo.png").convert("RGB").resize((quad, quad), Image.LANCZOS)
    block = Image.new("RGB", (6 * CELL, 4 * CELL))
    for iy in range(4):
        for ix in range(6):
            block.paste(src, (ix * quad, iy * quad))
    atlas.paste(block.crop((0, 0, 6 * CELL, 4 * CELL)), (0, 2 * CELL))

    # 3) colour swatches in the remaining cells
    cells = []
    used = set()
    for r in range(2):
        for c in range(2, 8):
            cells.append((c, r))
    for r in range(2, 8):
        for c in range(6, 8):
            cells.append((c, r))
    for r in range(6, 8):
        for c in range(0, 6):
            cells.append((c, r))
    assert len(cells) == 36, len(cells)
    assert len(colors) <= len(cells), f"{len(colors)} colors > {len(cells)} cells"
    for (c, r), hx in zip(cells, colors):
        rgb = tuple(int(hx.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
        atlas.paste(Image.new("RGB", (CELL, CELL), rgb), (c * CELL, r * CELL))
        used.add((c, r))
    atlas.save(TEX + "/atlas.png", optimize=True)
    print("ATLAS atlas.png colors=%d cells_used=%d" % (len(colors), len(used)))


if __name__ == "__main__":
    main()
