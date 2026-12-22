#!/usr/bin/env python3
"""Warung Madura 3D - procedural PBR helper textures (numpy + PIL, no Blender).
Outputs to blender/textures/ (embedded into kit.glb by build_warung.py).
  floor_tile_albedo.png 1024 (2x2 = 60cm of 30cm ceramic tiles)  floor_tile_rough.png 512
  wall_plaster.jpg 512  ceiling_eternit.jpg 512  wood_board.jpg 512  wood_dark.jpg 512
  labels.png 512 (2x2 fictional brand labels: ROKOK API / ROKOK LAUT / KOPI JOS / MIE GEBRAK)
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "blender", "textures")
os.makedirs(OUT, exist_ok=True)


def pnoise(n, sig, seed):
    r = np.random.default_rng(seed)
    w = r.standard_normal((n, n))
    F = np.fft.fft2(w)
    fy = np.fft.fftfreq(n)[:, None] * sig
    fx = np.fft.fftfreq(n)[None, :] * sig
    o = np.fft.ifft2(F * np.exp(-2 * np.pi ** 2 * (fx ** 2 + fy ** 2))).real
    o -= o.mean()
    return o / (o.std() + 1e-9)


def save(arr, name, q=90):
    a = np.clip(arr, 0, 255).astype(np.uint8)
    p = os.path.join(OUT, name)
    im = Image.fromarray(a)
    if name.endswith(".jpg"):
        im.convert("RGB").save(p, quality=q, optimize=True)
    else:
        im.save(p, optimize=True)
    print("WROTE", name, im.size if len(a.shape) < 3 else (a.shape[1], a.shape[0]), a.shape, os.path.getsize(p) // 1024, "KB")


def floor():
    N = 1024
    per = N // 2
    y, x = np.mgrid[0:N, 0:N]
    ti = (x // per) + 2 * (y // per)
    lx = (x % per) / per
    ly = (y % per) / per
    bases = np.array([[214, 203, 180], [206, 200, 189], [219, 210, 190], [200, 196, 186]], np.float32)
    col = bases[ti].copy()
    # per-tile mottling + speckles
    mott = 0.55 * pnoise(N, 55, 1) + 0.45 * pnoise(N, 14, 2) + 0.35 * pnoise(N, 3, 3)
    col += mott[..., None] * 5.0
    # subtle dirty blotches / stains (periodic, low frequency)
    stain = np.clip(pnoise(N, 90, 4) * 0.9 - 0.2, 0, 3)
    col -= stain[..., None] * np.array([7.0, 8.0, 10.0], np.float32)
    # grout: 5px gap (N per tile -> gap ~ 10px total between tiles)
    g = 9
    edge = (x % per) < g
    edge |= (y % per) < g
    edge |= (x % per) > per - g
    edge |= (y % per) > per - g
    # soft dark bevel just inside the tile edge
    bevel = np.minimum(np.minimum(x % per, per - 1 - x % per), np.minimum(y % per, per - 1 - y % per))
    col -= np.clip(1 - bevel / 14.0, 0, 1)[..., None] * 16.0
    grout_col = np.array([92, 86, 76], np.float32) + pnoise(N, 2, 5)[..., None] * 8.0
    col = np.where(edge[..., None], grout_col, col)
    save(col, "floor_tile_albedo.png")

    # roughness: tiles 0.36-0.56 (scuffed patches), grout 0.92-0.97
    R = 512
    per2 = R // 2
    y2, x2 = np.mgrid[0:R, 0:R]
    e2 = ((x2 % per2) < 4) | ((y2 % per2) < 4) | ((x2 % per2) > per2 - 4) | ((y2 % per2) > per2 - 4)
    n1 = pnoise(R, 60, 11)
    n2 = pnoise(R, 16, 12)
    scuff = np.clip(pnoise(R, 40, 13), 0, 2) * 0.05
    r = 0.46 + 0.05 * n1 + 0.03 * n2 - scuff
    r = np.where(e2, 0.94 + 0.02 * pnoise(R, 3, 14), r)
    save(np.clip(r, 0, 1) * 255, "floor_tile_rough.png")


def plaster():
    N = 512
    base = np.array([229, 223, 208], np.float32)
    n = 0.6 * pnoise(N, 90, 21) + 0.4 * pnoise(N, 18, 22)
    fine = pnoise(N, 2.5, 23)
    col = base[None, None, :] + (n[..., None] * 5.5 + fine[..., None] * 2.0)
    # faint vertical water/dirt streaks near (periodic) — very subtle
    streak = pnoise(N, 120, 24) * pnoise(N, 6, 25)
    col -= np.clip(streak, 0, 2)[..., None] * np.array([5, 6, 7], np.float32)
    save(col, "wall_plaster.jpg", 88)


def eternit():
    N = 512
    per = N // 2
    y, x = np.mgrid[0:N, 0:N]
    base = np.array([233, 229, 219], np.float32)
    col = base[None, None, :] + (pnoise(N, 30, 31)[..., None] * 3.5 + pnoise(N, 1.5, 32)[..., None] * 3.0)
    # gypsum fibre flecks
    fib = pnoise(N, 1.4, 33)
    col -= np.clip(fib - 1.2, 0, 3)[..., None] * 10
    edge = ((x % per) < 5) | ((y % per) < 5) | ((x % per) > per - 5) | ((y % per) > per - 5)
    col = np.where(edge[..., None], np.array([198, 194, 184], np.float32), col)
    save(col, "ceiling_eternit.jpg", 88)


def wood(name, base, seed, dark_edge=0.62):
    N = 512
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    # vertical planks (4 boards across) with warp
    warp = pnoise(N, 70, seed) * 22.0
    grain = np.sin((x + warp) * 2 * np.pi * 22 / N) * 0.5 + 0.5
    grain2 = np.sin((x + warp * 1.7) * 2 * np.pi * 57 / N + pnoise(N, 40, seed + 1)) * 0.5 + 0.5
    streak = pnoise(N, 150, seed + 2)
    val = 0.86 + 0.10 * grain + 0.06 * grain2 + 0.05 * streak
    col = np.array(base, np.float32)[None, None, :] * val[..., None]
    # board seams
    seam = (x % (N // 4)) < 3
    col = np.where(seam[..., None], col * dark_edge, col)
    # knots
    r = np.random.default_rng(seed + 5)
    for _ in range(5):
        cx, cy = r.uniform(0, N), r.uniform(0, N)
        d = ((x - cx) / 9.0) ** 2 + ((y - cy) / 14.0) ** 2
        col *= (1 - 0.35 * np.exp(-d))[..., None]
    save(col, name, 88)


def labels():
    S = 512
    im = Image.new("RGB", (S, S), (240, 240, 240))
    d = ImageDraw.Draw(im)
    def font(sz):
        for p in ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Helvetica.ttc"]:
            try:
                return ImageFont.truetype(p, sz)
            except Exception:
                pass
        return ImageFont.load_default()
    cells = [
        ((0, 0), (200, 45, 40), (255, 236, 210), "ROKOK", "API"),
        ((256, 0), (38, 76, 148), (240, 244, 250), "ROKOK", "LAUT"),
        ((0, 256), (88, 52, 30), (244, 222, 176), "KOPI", "JOS"),
        ((256, 256), (236, 182, 36), (70, 28, 18), "MIE", "GEBRAK"),
    ]
    for (ox, oy), bg, fg, t1, t2 in cells:
        d.rectangle((ox, oy, ox + 255, oy + 255), fill=bg)
        d.rectangle((ox + 14, oy + 14, ox + 241, oy + 241), outline=fg, width=5)
        d.text((ox + 128, oy + 88), t1, fill=fg, font=font(52), anchor="mm")
        d.text((ox + 128, oy + 160), t2, fill=fg, font=font(72), anchor="mm")
        d.text((ox + 128, oy + 222), "ASLI  WARUNG", fill=fg, font=font(22), anchor="mm")
    im.save(os.path.join(OUT, "labels.png"), optimize=True)
    print("WROTE labels.png", os.path.getsize(os.path.join(OUT, "labels.png")) // 1024, "KB")


floor()
plaster()
eternit()
wood("wood_board.jpg", (146, 96, 56), 41)
wood("wood_dark.jpg", (92, 62, 40), 47, 0.55)
labels()
