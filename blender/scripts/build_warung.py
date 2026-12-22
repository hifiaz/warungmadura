#!/usr/bin/env python3
"""
Warung Madura 3D - interior kit builder (headless Blender).

    Blender -b --factory-startup -P blender/scripts/build_warung.py -- [--no-ao] [--no-render]

Builds the 6x4x2.6 m warung interior (semi-realistic, generic/fictional brands),
bakes Cycles AO to vertex colour (COLOR_0), exports public/assets/models/warung/kit.glb
(Y-up, metres, pivot tiap node di pusat bawah, pintu di +Z), saves blender/warung_kit.blend
and renders multi-angle proof shots to docs/screenshots/warung_kit_*.jpg.

Layout (Blender Z-up; X = lebar 6 m, Y = kedalaman 4 m, -Y = depan/pintu -> glTF +Z):
  back wall y=+2 : shelf_back_1..3 (x -2.73..0.93) + cooler (x 1.33..2.58)
  left wall x=-3 : shelf_side_1..2
  front wall y=-2: window kisi (x -2.4..-0.5), door (x 1.85..2.85), sign WARUNG MADURA
  counter (0.53..1.83, y -1.87..-1.23) + register, cigarette rack di dinding kanan
  hanging snack strips di atas tepi depan counter, 3 bohlam gantung, neon "24 JAM" di dinding belakang
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
TEX = os.path.join(ROOT, "blender", "textures")
GLB = os.path.join(ROOT, "public", "assets", "models", "warung", "kit.glb")
SHOTS = os.path.join(ROOT, "docs", "screenshots")
BLEND = os.path.join(ROOT, "blender", "warung_kit.blend")
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
NO_AO = "--no-ao" in ARGV
NO_RENDER = "--no-render" in ARGV
rng = random.Random(27)

# --------------------------------------------------------------------------- maths / material
def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


MATS = {}
MAT_DEF = {}


def mat(name, color=None, rough=0.6, metal=0.0, tex=None, rough_tex=None, emit=None, emit_strength=1.0, alpha=1.0, tex_scale=(1, 1)):
    if name in MATS:
        return MATS[name]
    MAT_DEF[name] = dict(color=color)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    col = srgb(color) if isinstance(color, str) else color
    bsdf.inputs["Base Color"].default_value = (*col, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if tex:
        img = bpy.data.images.load(os.path.join(TEX, tex))
        img.colorspace_settings.name = "sRGB"
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        if tex_scale != (1, 1):
            tc = nt.nodes.new("ShaderNodeTexCoord")
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (tex_scale[0], tex_scale[1], 1)
            nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
            nt.links.new(mp.outputs["Vector"], node.inputs["Vector"])
        nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    if rough_tex:
        img = bpy.data.images.load(os.path.join(TEX, rough_tex))
        img.colorspace_settings.name = "Non-Color"
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.links.new(node.outputs["Color"], bsdf.inputs["Roughness"])
    if emit:
        ecol = srgb(emit) if isinstance(emit, str) else emit
        bsdf.inputs["Emission Color"].default_value = (*ecol, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        for attr, val in (("blend_method", "BLEND"), ("surface_render_method", "BLENDED")):
            try:
                setattr(m, attr, val)
            except Exception:
                pass
    MATS[name] = m
    return m


def build_materials():
    mat("floor_tile", "#ffffff", rough=0.5, tex="floor_tile_albedo.png", rough_tex="floor_tile_rough.png")
    mat("wall_paint", "#ffffff", rough=0.86, tex="wall_plaster.jpg")
    mat("ceiling_eternit", "#ffffff", rough=0.82, tex="ceiling_eternit.jpg")
    mat("wall_base", "#5b5a56", rough=0.42)
    mat("metal_dark", "#25272b", rough=0.42, metal=0.85)
    mat("metal_grey", "#8d9196", rough=0.38, metal=0.9)
    mat("shelf_wood", "#ffffff", rough=0.62, tex="wood_board.jpg")
    mat("counter_wood", "#ffffff", rough=0.48, tex="wood_board.jpg")
    mat("wood_dark", "#ffffff", rough=0.6, tex="wood_dark.jpg")
    mat("register_dark", "#26282c", rough=0.35, metal=0.15)
    mat("register_body", "#d8d4c8", rough=0.42)
    mat("register_screen", "#0f2a22", rough=0.25, emit="#37f0b0", emit_strength=1.6)
    mat("plastic_red", "#c23a30", rough=0.38)
    mat("plastic_blue", "#2c5fa8", rough=0.38)
    mat("plastic_green", "#3a8a52", rough=0.38)
    mat("plastic_orange", "#d97a2b", rough=0.4)
    mat("plastic_white", "#e7e5de", rough=0.42)
    mat("plastic_cream", "#ded6c2", rough=0.45)
    mat("cooler_frame", "#1b1d20", rough=0.38, metal=0.55)
    mat("cooler_inner", "#e9e6dc", rough=0.5)
    mat("cooler_glass", "#a9d2de", rough=0.06, alpha=0.16)
    mat("cooler_light", "#fff1d6", rough=0.4, emit="#fff1d6", emit_strength=3.2)
    mat("bottle_blue", "#7fb6d8", rough=0.22)
    mat("bottle_green", "#5aa07a", rough=0.24)
    mat("bottle_cap_red", "#c9352c", rough=0.4)
    mat("bottle_cap_blue", "#22508f", rough=0.4)
    mat("can_metal", "#b9bcc0", rough=0.26, metal=0.9)
    mat("can_red", "#b8342c", rough=0.3, metal=0.35)
    mat("can_green", "#2f7d4d", rough=0.3, metal=0.35)
    mat("can_blue", "#2b5ba6", rough=0.3, metal=0.35)
    mat("label_atlas", "#ffffff", rough=0.55, tex="labels.png")
    mat("susu_can", "#e4dfd0", rough=0.34, metal=0.25)
    mat("susu_band", "#2f7a4c", rough=0.36, metal=0.2)
    mat("mie_red", "#b23327", rough=0.5)
    mat("mie_green", "#3f8a45", rough=0.5)
    mat("mie_yellow", "#e0b23a", rough=0.5)
    mat("snack_yellow", "#e3b533", rough=0.38)
    mat("snack_orange", "#d8682b", rough=0.38)
    mat("snack_pink", "#cc4a6a", rough=0.38)
    mat("coffee_brown", "#5d3a22", rough=0.52)
    mat("sachet_cream", "#e4d6b4", rough=0.55)
    mat("roti_gold", "#e2b25a", rough=0.45)
    mat("roti_cream", "#f2e4c2", rough=0.5)
    mat("cardboard", "#a8845a", rough=0.82)
    mat("tape", "#c9b384", rough=0.5)
    mat("rattan", "#a9793f", rough=0.74)
    mat("egg_shell", "#d9b98f", rough=0.6)
    mat("tray_pulp", "#8a8274", rough=0.88)
    mat("broom_straw", "#b5924a", rough=0.86)
    mat("galon_blue", "#6e9cc4", rough=0.2)
    mat("sign_red", "#9c1f18", rough=0.5)
    mat("sign_yellow", "#f0c040", rough=0.45, emit="#ffcf4a", emit_strength=1.4)
    mat("neon_red", "#2a0608", rough=0.4, emit="#ff2a3c", emit_strength=7.0)
    mat("neon_cyan", "#04202a", rough=0.4, emit="#2fd8ff", emit_strength=6.0)
    mat("bulb_glass", "#3a2a12", rough=0.3, emit="#ffb86b", emit_strength=14.0)
    mat("bulb_socket", "#8a6a34", rough=0.35, metal=0.9)
    mat("cord", "#1c1b19", rough=0.7)
    mat("basket_dark", "#6f4d27", rough=0.78)



# --------------------------------------------------------------------------- material + draw-call merge (M2b)
# Kontrak v2: <=20 material, emissive terpisah, doubleSided hanya kaca.
# M2b: 98 prim -> <=20 prim. Semua material non-emissive yang berwarna/bertekstur
# ringan dilebur ke SATU atlas 1024 (blender/textures/atlas.png, dibuat oleh
# gen_kit_atlas.py): label fiktif (256 kuadrat kiri-atas), lantai keramik 6.12x4.12 m
# (blok 768x512), dan 36 swatch warna datar. Metal memakai palet kecil sendiri
# (palette.png, 6 warna) supaya tetap metallic. Dinding+plafon memakai plester,
# semua kayu memakai wood_board. Setelah AO, merge_geometry() menggabungkan mesh
# statis per material (10 mesh) dan menyisakan 10 node product_<sku> (1 prim each).
ATLAS = "atlas.png"
# HEX_ALIAS: satukan warna yang nyaris sama supaya swatch muat 36 sel
HEX_ALIAS = {
    "#e9e6dc": "#e7e5de",   # cooler_inner -> plastic_white
    "#d8d4c8": "#ded6c2",   # register_body -> plastic_cream
    "#f2e4c2": "#e4d6b4",   # roti_cream -> sachet_cream
    "#c9352c": "#c23a30",   # bottle_cap_red -> plastic_red
    "#b23327": "#c23a30",   # mie_red -> plastic_red
    "#d8682b": "#d97a2b",   # snack_orange -> plastic_orange
    "#2f7a4c": "#2f7d4d",   # susu_band -> can_green
    "#3f8a45": "#c23a30" if False else "#3a8a52",   # mie_green -> plastic_green
    "#2c5fa8": "#2b5ba6",   # plastic_blue -> can_blue
    "#e4dfd0": "#e4d6b4",   # susu_can -> sachet_cream
    "#e2b25a": "#d97a2b" if False else "#e2b25a",
}
KEEP_EMISSIVE = {"bulb_glass", "neon_red", "neon_cyan", "cooler_light", "register_screen"}
METAL_OLD = {"metal_dark", "metal_grey", "cooler_frame", "bulb_socket", "ceiling_frame"}
PLAIN_OLD = {"wall_paint": "wall_plaster", "ceiling_eternit": "wall_plaster",
             "shelf_wood": "wood", "counter_wood": "wood", "wood_dark": "wood"}
# layout atlas (1024, grid 8x8 sel 128 px)
ATLAS_LABEL = (0.0, 0.75, 0.25, 1.0)   # u,v kiri-bawah..kanan-atas (kiri-atas 256px)
ATLAS_FLOOR = (0.0, 0.25, 0.75, 0.75)  # kolom 0..5, baris 2..5 (768x512)
FLOOR_X0, FLOOR_X1, FLOOR_Y0, FLOOR_Y1 = -3.06, 3.06, -2.06, 2.06
ATLAS_CELLS = ([(c, r) for r in range(2) for c in range(2, 8)]
               + [(c, r) for r in range(2, 8) for c in range(6, 8)]
               + [(c, r) for r in range(6, 8) for c in range(0, 6)])


def _png_rgb(path, w, h, rows):
    import struct
    import zlib

    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    raw = b"".join(b"\x00" + bytes(r) for r in rows)
    blob = (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(blob)


def _build_palette_png(colors, path, grid=8, size=1024):
    cell = size // grid
    rows = [bytearray(size * 3) for _ in range(size)]
    for idx, hx in enumerate(colors):
        h = hx.lstrip("#")
        rgb = bytes(int(h[i:i + 2], 16) for i in (0, 2, 4))
        col, rr = idx % grid, idx // grid
        x0, y0 = col * cell, rr * cell
        seg = rgb * cell
        for y in range(y0, y0 + cell):
            rows[y][x0 * 3:(x0 + cell) * 3] = seg
    _png_rgb(path, size, size, rows)


def _resolve(old):
    """(nama material final, mode UV) untuk material lama."""
    if old == "floor_tile":
        return "atlas", "floor"
    if old == "label_atlas":
        return "atlas", "label"
    if old in PLAIN_OLD:
        return PLAIN_OLD[old], "keep"
    if old == "cooler_glass":
        return "glass", "keep"
    if old in KEEP_EMISSIVE:
        return old, "keep"
    if old in METAL_OLD:
        return "metal", "swatch_metal"
    return "atlas", "swatch_atlas"


def merge_materials():
    import json
    import subprocess

    # 1) kumpulkan warna swatch dari material lama yang benar-benar dipakai
    used_old = set()
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            for m in o.data.materials:
                used_old.add(m.name)
    atlas_colors, metal_colors = [], []
    for old in sorted(used_old):
        fin, mode = _resolve(old)
        if mode == "swatch_atlas":
            c = HEX_ALIAS.get(MAT_DEF[old]["color"], MAT_DEF[old]["color"])
            if c not in atlas_colors:
                atlas_colors.append(c)
        elif mode == "swatch_metal":
            c = MAT_DEF[old]["color"]
            if c not in metal_colors:
                metal_colors.append(c)
    assert len(atlas_colors) <= len(ATLAS_CELLS), f"atlas swatches {len(atlas_colors)} > {len(ATLAS_CELLS)}"
    atlas_uv = {}
    for (c, r), hx in zip(ATLAS_CELLS, atlas_colors):
        atlas_uv[hx] = ((c + 0.5) / 8.0, 1.0 - (r + 0.5) / 8.0)
    cfg_path = os.path.join(TEX, "_kit_atlas.json")
    with open(cfg_path, "w") as f:
        json.dump({"colors": atlas_colors}, f)
    subprocess.run(["python3", os.path.join(HERE, "gen_kit_atlas.py"), cfg_path], check=True)
    atlas_img = bpy.data.images.load(os.path.join(TEX, ATLAS))
    atlas_img.colorspace_settings.name = "sRGB"
    # metal palette kecil
    _build_palette_png(metal_colors, os.path.join(TEX, "palette.png"))
    metal_uv = {hx: ((i % 8 + 0.5) / 8.0, 1.0 - (i // 8 + 0.5) / 8.0) for i, hx in enumerate(metal_colors)}
    pal_img = bpy.data.images.load(os.path.join(TEX, "palette.png"))
    pal_img.colorspace_settings.name = "sRGB"

    def new_mat(name, color=None, rough=0.5, metal=0.0, tex=None, palette=False, alpha=1.0, cull=True):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        col = srgb(color) if color else (1, 1, 1)
        bsdf.inputs["Base Color"].default_value = (*col, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        if palette or tex:
            node = nt.nodes.new("ShaderNodeTexImage")
            if palette:
                node.image = pal_img
            else:
                node.image = bpy.data.images.load(os.path.join(TEX, tex))
                node.image.colorspace_settings.name = "sRGB"
            nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha < 1.0:
            bsdf.inputs["Alpha"].default_value = alpha
            for attr, val in (("blend_method", "BLEND"), ("surface_render_method", "BLENDED")):
                try:
                    setattr(m, attr, val)
                except Exception:
                    pass
        m.use_backface_culling = cull
        return m

    old_cat, old_color = {}, {}
    for m in bpy.data.materials:
        if m.name in MAT_DEF:
            old_cat[m] = _resolve(m.name)
            old_color[m] = MAT_DEF[m.name]["color"]
    # hindari tabrakan nama dengan material lama
    for nm in ("atlas", "wall_plaster", "wood", "metal", "glass"):
        if nm in bpy.data.materials:
            bpy.data.materials[nm].name = nm + "__legacy"
    finals = {
        "atlas": new_mat("atlas", rough=0.45, tex=ATLAS),
        "wall_plaster": new_mat("wall_plaster", "#ffffff", rough=0.86, tex="wall_plaster.jpg"),
        "wood": new_mat("wood", "#ffffff", rough=0.55, tex="wood_board.jpg"),
        "metal": new_mat("metal", rough=0.38, metal=0.72, palette=True),
        "glass": new_mat("glass", "#a9d2de", rough=0.06, alpha=0.16, cull=False),
    }
    for nm in KEEP_EMISSIVE:
        mm = bpy.data.materials[nm]
        mm.use_backface_culling = True
        finals[nm] = mm

    # 2) remap tiap mesh: material + UV
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH"]:
        me = o.data
        old_slots = list(me.materials)
        used, slot_of, target = [], {}, []
        uvdata = me.uv_layers.active.data
        loc = o.location
        for poly in me.polygons:
            om = old_slots[poly.material_index]
            fin, mode = old_cat[om]
            if fin not in slot_of:
                slot_of[fin] = len(used)
                used.append(fin)
            target.append(slot_of[fin])
            if mode == "swatch_atlas":
                c = HEX_ALIAS.get(old_color[om], old_color[om])
                u, v = atlas_uv[c]
                for li in poly.loop_indices:
                    uvdata[li].uv = (u, v)
            elif mode == "swatch_metal":
                u, v = metal_uv[old_color[om]]
                for li in poly.loop_indices:
                    uvdata[li].uv = (u, v)
            elif mode == "label":
                lu, lv, hu, hv = ATLAS_LABEL
                for li in poly.loop_indices:
                    u, v = uvdata[li].uv
                    uvdata[li].uv = (lu + u * (hu - lu), lv + v * (hv - lv))
            elif mode == "floor":
                lu, lv, hu, hv = ATLAS_FLOOR
                for li in poly.loop_indices:
                    co = me.vertices[me.loops[li].vertex_index].co
                    wx, wy = co.x + loc.x, co.y + loc.y
                    fx = (wx - FLOOR_X0) / (FLOOR_X1 - FLOOR_X0)
                    fy = (wy - FLOOR_Y0) / (FLOOR_Y1 - FLOOR_Y0)
                    uvdata[li].uv = (lu + fx * (hu - lu), lv + fy * (hv - lv))
        me.materials.clear()
        for c in used:
            me.materials.append(finals[c])
        for poly, ti in zip(me.polygons, target):
            poly.material_index = ti
        me.update()

    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    final_names = sorted({m.name for m in bpy.data.materials if m.users > 0})
    for m in bpy.data.materials:
        if m.users > 0:
            m.use_backface_culling = (m.name != "glass")
    print(f"MERGED materials={len(final_names)} atlas_colors={len(atlas_colors)} metal_colors={len(metal_colors)} -> {','.join(final_names)}")


# --------------------------------------------------------------------------- mesh builder
class B:
    def __init__(self, name, bevel=0.0, subdiv=0):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.mats = []
        self.midx = {}
        self.bevel = bevel
        self.subdiv = subdiv

    def slot(self, material):
        if material.name not in self.midx:
            self.midx[material.name] = len(self.mats)
            self.mats.append(material)
        return self.midx[material.name]

    def poly(self, pts, material, uvs, smooth=False):
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        f.material_index = self.slot(material)
        f.smooth = smooth
        for l, uv in zip(f.loops, uvs):
            l[self.uv].uv = uv
        return f

    @staticmethod
    def xf(rot, c, p):
        if rot != (0, 0, 0):
            p = Euler(rot, "XYZ").to_matrix() @ Vector(p)
        return (p[0] + c[0], p[1] + c[1], p[2] + c[2])

    def box(self, c, s, material, rot=(0, 0, 0), uv_scale=1.0, uv_rect=None, smooth=False):
        sx, sy, sz = s[0] / 2, s[1] / 2, s[2] / 2
        loc = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
               (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
        P = [self.xf(rot, c, p) for p in loc]
        # (face verts idx, local uv per vertex)
        faces = [
            ((0, 3, 2, 1), [(0, 0), (sy * 2, 0), (sy * 2, sx * 2), (0, sx * 2)]),
            ((4, 5, 6, 7), [(0, 0), (sx * 2, 0), (sx * 2, sy * 2), (0, sy * 2)]),
            ((0, 1, 5, 4), [(0, 0), (sx * 2, 0), (sx * 2, sz * 2), (0, sz * 2)]),
            ((2, 3, 7, 6), [(0, 0), (sx * 2, 0), (sx * 2, sz * 2), (0, sz * 2)]),
            ((1, 2, 6, 5), [(0, 0), (sy * 2, 0), (sy * 2, sz * 2), (0, sz * 2)]),
            ((3, 0, 4, 7), [(0, 0), (sy * 2, 0), (sy * 2, sz * 2), (0, sz * 2)]),
        ]
        for idxs, _ in faces:
            if uv_rect is None:
                # world-space box projection so tiling textures line up across boxes
                pts = [Vector(P[i]) for i in idxs]
                n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
                ax = max(range(3), key=lambda k: abs(n[k]))
                if ax == 2:
                    uvs = [(p.x * uv_scale, p.y * uv_scale) for p in pts]
                elif ax == 0:
                    uvs = [(p.y * uv_scale, p.z * uv_scale) for p in pts]
                else:
                    uvs = [(p.x * uv_scale, p.z * uv_scale) for p in pts]
            else:
                u0, v0, u1, v1 = uv_rect
                uvs = []
                for i in idxs:
                    lx, ly, lz = loc[i]
                    if i in (0, 3, 2, 1):
                        a, b = (lx / (2 * sx) + 0.5), (ly / (2 * sy) + 0.5)
                    elif i in (4, 5, 6, 7):
                        a, b = (lx / (2 * sx) + 0.5), (ly / (2 * sy) + 0.5)
                    elif i in (0, 1, 5, 4, 2, 3, 7, 6):
                        a, b = ((lx + sx) / (2 * sx)) if abs(ly + sy) > sy - 1e-6 or abs(ly - sy) > sy - 1e-6 else ((ly + sy) / (2 * sy)), (lz + sz) / (2 * sz)
                    else:
                        a, b = 0.5, 0.5
                    uvs.append((u0 + a * (u1 - u0), v0 + b * (v1 - v0)))
            self.poly([P[i] for i in idxs], material, uvs, smooth)

    def cyl(self, c, r, h, material, axis="Z", seg=16, r2=None, rot=(0, 0, 0), caps=True, smooth=True, uv_scale=1.0):
        r2 = r if r2 is None else r2
        base, top = [], []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            ca, sa = math.cos(a), math.sin(a)
            base.append((c[0] + ca * r, c[1] + sa * r, c[2] - h / 2))
            top.append((c[0] + ca * r2, c[1] + sa * r2, c[2] + h / 2))
        # generic rotation: build around c then apply axis rotation
        def tf(p):
            v = Vector(p) - Vector(c)
            if axis == "X":
                v = Euler((0, math.pi / 2, 0)).to_matrix() @ v
            elif axis == "Y":
                v = Euler((math.pi / 2, 0, 0)).to_matrix() @ v
            if rot != (0, 0, 0):
                v = Euler(rot, "XYZ").to_matrix() @ v
            return tuple(v + Vector(c))
        base = [tf(p) for p in base]
        top = [tf(p) for p in top]
        for i in range(seg):
            j = (i + 1) % seg
            uvs = [(i / seg * 2 * math.pi * r * uv_scale, 0), (j / seg * 2 * math.pi * r * uv_scale, 0),
                   (j / seg * 2 * math.pi * r * uv_scale, h * uv_scale), (i / seg * 2 * math.pi * r * uv_scale, h * uv_scale)]
            self.poly([base[i], base[j], top[j], top[i]], material, uvs, smooth)
        if caps:
            self.poly(list(reversed(base)), material, [(0, 0)] * seg)
            self.poly(top, material, [(0, 0)] * seg)

    def sphere(self, c, r, material, seg=14, rings=8, scale=(1, 1, 1), rot=(0, 0, 0)):
        def tf(p):
            v = Vector((p[0] * scale[0], p[1] * scale[1], p[2] * scale[2]))
            if rot != (0, 0, 0):
                v = Euler(rot, "XYZ").to_matrix() @ v
            return tuple(v + Vector(c))
        grid = []
        for ri in range(rings + 1):
            phi = math.pi * ri / rings
            row = []
            for si in range(seg):
                th = 2 * math.pi * si / seg
                row.append((math.sin(phi) * math.cos(th) * r, math.sin(phi) * math.sin(th) * r, math.cos(phi) * r))
            grid.append(row)
        for ri in range(rings):
            for si in range(seg):
                sj = (si + 1) % seg
                quad = [grid[ri][si], grid[ri + 1][si], grid[ri + 1][sj], grid[ri][sj]]
                if ri == 0:
                    self.poly([tf(grid[0][0]), tf(grid[1][sj]), tf(grid[1][si])], material, [(0, 0)] * 3, True)
                elif ri == rings - 1:
                    pass
                else:
                    self.poly([tf(p) for p in quad], material, [(0, 0)] * 4, True)
        for si in range(seg):
            sj = (si + 1) % seg
            self.poly([tf(grid[rings - 1][si]), tf(grid[rings - 1][sj]), tf(grid[rings][sj])], material, [(0, 0)] * 3, True)

    def finish(self):
        bm = self.bm
        if self.subdiv:
            bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=self.subdiv, use_grid_fill=True)
        if self.bevel > 0:
            edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.6]
            if edges:
                bmesh.ops.bevel(bm, geom=edges, offset=self.bevel, offset_type="OFFSET", segments=1,
                                profile=0.5, affect="EDGES", clamp_overlap=True)
        bm.normal_update()
        me = bpy.data.meshes.new(self.name)
        bm.to_mesh(me)
        bm.free()
        for m in self.mats:
            me.materials.append(m)
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        # pivot: bottom centre of bounding box (Blender Z-up; exports as glTF base-centre)
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        cx, cy, mz = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)
        for v in me.vertices:
            v.co.x -= cx
            v.co.y -= cy
            v.co.z -= mz
        obj.location = (cx, cy, mz)
        return obj


# --------------------------------------------------------------------------- helpers
def text_mesh(name, text, size, material, extrude=0.01, align="CENTER"):
    cu = bpy.data.curves.new(name + "_c", "FONT")
    cu.body = text
    cu.size = size
    cu.extrude = extrude
    cu.align_x = align
    cu.align_y = "CENTER"
    ob = bpy.data.objects.new(name, cu)
    ob.data.materials.append(material)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    ob.select_set(False)
    return ob


def merge_into(target_b, src_obj, matrix):
    """append src_obj mesh (transformed) into Builder target_b with its material."""
    me = src_obj.data
    material = me.materials[0] if me.materials else None
    bm2 = bmesh.new()
    bm2.from_mesh(me)
    bm2.transform(matrix)
    uv2 = bm2.loops.layers.uv.active
    vmap = {}
    for v in bm2.verts:
        vmap[v.index] = target_b.bm.verts.new(v.co)
    target_b.bm.verts.index_update()
    for f in bm2.faces:
        nf = target_b.bm.faces.new([vmap[v.index] for v in f.verts])
        nf.material_index = target_b.slot(material)
        nf.smooth = f.smooth
        for l_src, l_dst in zip(f.loops, nf.loops):
            l_dst[target_b.uv].uv = l_src[uv2].uv if uv2 else (0, 0)
    bm2.free()
    bpy.data.objects.remove(src_obj, do_unlink=True)


# --------------------------------------------------------------------------- room
def build_room():
    # floor 6x4, top z=0
    b = B("floor", subdiv=17)
    b.box((0, 0, -0.04), (6.12, 4.12, 0.08), mat("floor_tile"), uv_scale=1 / 0.6)
    b.finish()

    # back wall (inner face y=+2.0), with skirting
    b = B("wall_back", subdiv=6)
    b.box((0, 2.06, 1.3), (6.12, 0.12, 2.6), mat("wall_paint"), uv_scale=1 / 1.1)
    b.box((0, 1.992, 0.045), (6.0, 0.016, 0.09), mat("wall_base"), uv_scale=2)
    b.finish()

    # left wall (inner x=-3)
    b = B("wall_left", subdiv=4)
    b.box((-3.06, 0, 1.3), (0.12, 4.12, 2.6), mat("wall_paint"), uv_scale=1 / 1.1)
    b.box((-2.992, 0, 0.045), (0.016, 4.0, 0.09), mat("wall_base"), uv_scale=2)
    b.finish()

    # right wall (inner x=+3)
    b = B("wall_right", subdiv=4)
    b.box((3.06, 0, 1.3), (0.12, 4.12, 2.6), mat("wall_paint"), uv_scale=1 / 1.1)
    b.box((2.992, 0, 0.045), (0.016, 4.0, 0.09), mat("wall_base"), uv_scale=2)
    b.finish()

    # front wall with window (x -2.4..-0.5, z 0.95..2.05) and door (x 1.85..2.85, z 0..2.05)
    b = B("wall_front", subdiv=2)
    wp, base = mat("wall_paint"), mat("wall_base")
    segs = [
        ((-3.06, -2.4), 0.0, 2.6),
        ((-0.5, 1.85), 0.0, 2.6),
        ((-2.4, -0.5), 2.05, 2.6),
        ((1.85, 2.85), 2.05, 2.6),
        ((2.85, 3.06), 0.0, 2.6),
    ]
    for (x0, x1), z0, z1 in segs:
        b.box(((x0 + x1) / 2, -2.06, (z0 + z1) / 2), (x1 - x0, 0.12, z1 - z0), wp, uv_scale=1 / 1.1)
    for (x0, x1) in [(-3.0, -2.4), (-0.5, 1.85), (2.85, 3.0)]:
        b.box(((x0 + x1) / 2, -1.992, 0.045), (x1 - x0, 0.016, 0.09), base, uv_scale=2)
    b.finish()

    # ceiling + rangka
    b = B("ceiling")
    b.box((0, 0, 2.63), (6.12, 4.12, 0.06), mat("ceiling_eternit"), uv_scale=1 / 1.2)
    md = mat("ceiling_frame", "#4c4f55", rough=0.5, metal=0.75)
    for i in range(9):
        x = -2.4 + i * 0.6
        b.box((x, 0, 2.588), (0.02, 4.0, 0.025), md, uv_scale=1)
    for j in range(6):
        y = -1.5 + j * 0.6
        b.box((0, y, 2.585), (6.0, 0.02, 0.02), md, uv_scale=1)
    b.finish()


# --------------------------------------------------------------------------- shelving
def shelf(name, cx, cy, w, d, h, board_tops, rotz=0.0, bevel=0.003, seed=0):
    """Open steel/wood shelf. local: width X, depth Y (front = -Y)."""
    r = random.Random(seed)
    b = B(name, bevel=bevel)
    frame, wood = mat("metal_dark"), mat("shelf_wood")

    def T(p):
        if rotz:
            ca, sa = math.cos(rotz), math.sin(rotz)
            return (cx + p[0] * ca - p[1] * sa, cy + p[0] * sa + p[1] * ca, p[2])
        return (cx + p[0], cy + p[1], p[2])

    # 4 corner posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            lp = (sx * (w / 2 - 0.018), sy * (d / 2 - 0.018), h / 2)
            b.box(T(lp), (0.032, 0.032, h), frame, rot=(0, 0, rotz))
    # top rails (front/back) + side rails under top
    for sy in (-1, 1):
        lp = (0, sy * (d / 2 - 0.018), h - 0.02)
        b.box(T(lp), (w, 0.03, 0.035), frame, rot=(0, 0, rotz))
    # shelf boards (slightly crooked / shifted for a lived-in look)
    for k, zt in enumerate(board_tops):
        jx = r.uniform(-0.018, 0.018)
        jr = r.uniform(-0.012, 0.012) if k < len(board_tops) - 1 else 0.0
        lp = (jx, 0, zt - 0.014)
        b.box(T(lp), (w - 0.02, d - 0.012, 0.028), wood, rot=(jr, r.uniform(-0.008, 0.008), rotz), uv_scale=1 / 0.55)
    # side cross braces at back
    for sx in (-1, 1):
        lp = (sx * (w / 2 - 0.012), d / 2 - 0.03, h * 0.5)
        b.box(T(lp), (0.016, 0.03, h * 0.9), frame, rot=(0.0, 0.0, rotz))
    return b.finish()


# --------------------------------------------------------------------------- products
def bottle(b, x, y, z, h=0.23, r=0.033, body=None, cap=None, label=None):
    body = body or mat("bottle_blue")
    cap = cap or mat("bottle_cap_blue")
    b.cyl((x, y, z + h * 0.40), r, h * 0.80, body, seg=12)
    b.cyl((x, y, z + h * 0.86), r * 0.45, h * 0.12, body, seg=10)
    b.cyl((x, y, z + h * 0.95), r * 0.5, h * 0.10, cap, seg=10)
    if label:
        b.cyl((x, y, z + h * 0.42), r * 1.03, h * 0.30, label, seg=12, caps=False)


def can(b, x, y, z, h=0.115, r=0.033, body=None, metal=None):
    body = body or mat("can_red")
    metal = metal or mat("can_metal")
    b.cyl((x, y, z + h / 2), r, h, body, seg=12)
    b.cyl((x, y, z + h + 0.002), r * 0.86, 0.004, metal, seg=12)
    b.cyl((x, y, z - 0.001), r * 0.86, 0.003, metal, seg=12)


def pack(b, x, y, z, w=0.12, d=0.05, h=0.17, material=None, rotz=0.0, uv_rect=None):
    b.box((x, y, z + h / 2), (w, d, h), material, rot=(0, 0, rotz), uv_rect=uv_rect)


def product_row_boxes(b, x0, x1, y, z, count, w, d, h, mats, rot_jitter=0.08, uv_rects=None):
    dx = (x1 - x0) / max(1, count - 1) if count > 1 else 0
    for i in range(count):
        x = x0 + i * dx + rng.uniform(-0.004, 0.004)
        m = mats[i % len(mats)]
        ur = uv_rects[i % len(uv_rects)] if uv_rects else None
        pack(b, x, y + rng.uniform(-0.008, 0.008), z, w, d, h, m, rng.uniform(-rot_jitter, rot_jitter), ur)


def build_products():
    """10 SKU kanonik (kontrak v2). Node `product_<sku>` = deret utama (satu rak, baris
    depan) -> pivot tengah-bawah tepat di papan/meja, gampang di-tap. Penempatan kedua
    (baris belakang, rak samping kiri, baris belakang counter) masuk node opsional
    `product_display_<sku>` sesuai kontrak."""
    tops = [0.30, 0.82, 1.34, 1.84]
    bx = [-2.15, -0.90, 0.35]      # pusat shelf_back_1..3
    rf = 1.712                     # baris depan (dekat tepi papan; tepi depan papan ~1.626)
    builders = {}

    def pb(sku, display=False, bevel=0.0015):
        key = ("product_display_" if display else "product_") + sku
        if key not in builders:
            builders[key] = B(key, bevel=bevel)
        return builders[key]

    R = (rf, rf + 0.10)
    R11 = (rf, rf + 0.105)
    R12 = (rf, rf + 0.125)

    # ---------- MIE instan (bungkus tidur 0.12 x 0.085 x 0.17)
    def mie(b, cx, z, rows):
        for yy in rows:
            for i in range(8):
                m = [mat("mie_red"), mat("mie_green"), mat("mie_red"), mat("mie_yellow")][i % 4]
                pack(b, cx - 0.455 + i * 0.13, yy + rng.uniform(-0.006, 0.006), z, 0.12, 0.085, 0.17, m, rng.uniform(-0.10, 0.10))
    mie(pb("mie"), bx[0], tops[0], [rf])
    mie(pb("mie", True), bx[0], tops[0], R11[1:])

    # ---------- KOPI sachet (kotak coklat/krem 0.11 x 0.07 x 0.15, rak atas)
    def kopi(b, cx, z, rows, n=7, x0=-0.42, step=0.13, w=0.11, h=0.15, jit=0.09):
        for row, yy in enumerate(rows):
            for i in range(n):
                pack(b, cx + x0 + i * step, yy, z, w, 0.07, h, mat("coffee_brown") if (i + row) % 3 else mat("sachet_cream"), rng.uniform(-jit, jit))
    kopi(pb("kopi"), bx[0], tops[3], [rf])
    kopi(pb("kopi", True), bx[0], tops[3], R11[1:])
    kopi(pb("kopi", True), bx[2], tops[3], [rf], n=5, x0=-0.34, step=0.17, w=0.13, h=0.16, jit=0.08)
    kopi(pb("kopi", True), bx[2], tops[3], R[1:], n=5, x0=-0.34, step=0.17, w=0.13, h=0.16, jit=0.08)
    for i in range(3):
        pack(pb("kopi", True), -2.82, -0.75 - 0.3 + i * 0.3, tops[3], 0.12, 0.16, 0.18, mat("coffee_brown"), rng.uniform(-0.08, 0.08))

    # ---------- SUSU kental manis (kaleng krem 0.105 + pita hijau)
    def susu(b, cx, z, rows):
        for yy in rows:
            for i in range(7):
                x = cx - 0.42 + i * 0.13
                can(b, x, yy, z, 0.105, 0.036, mat("susu_can"))
                b.cyl((x, yy, z + 0.062), 0.0365, 0.014, mat("susu_band"), seg=12, caps=False)
    susu(pb("susu"), bx[0], tops[1], [rf])
    susu(pb("susu", True), bx[0], tops[1], R[1:])
    b = pb("susu", True)
    for r_ in range(2):
        for i in range(6):
            x, y = -2.82 - 0.07 + r_ * 0.12, -0.75 - 0.42 + i * 0.17
            can(b, x, y, tops[2], 0.105, 0.036, mat("susu_can"))
            b.cyl((x, y, tops[2] + 0.062), 0.0365, 0.014, mat("susu_band"), seg=12, caps=False)

    # ---------- SNACK keripik (kantong 0.12 x 0.07 x 0.18-0.19)
    cols = [mat("snack_yellow"), mat("snack_orange"), mat("snack_pink")]
    b = pb("snack")
    for i in range(7):
        pack(b, bx[0] - 0.44 + i * 0.135, rf, tops[2], 0.12, 0.07, 0.19, cols[i % 3], rng.uniform(-0.12, 0.12))
    b = pb("snack", True)
    for i in range(7):
        pack(b, bx[0] - 0.44 + i * 0.135, rf + 0.10, tops[2], 0.12, 0.07, 0.19, cols[(i + 1) % 3], rng.uniform(-0.12, 0.12))
    for yy, k in ((rf, 1), (rf + 0.10, 2)):
        for i in range(5):
            pack(b, bx[2] - 0.34 + i * 0.17, yy, tops[1], 0.12, 0.07, 0.18, cols[(i + k) % 3], rng.uniform(-0.12, 0.12))
    for i in range(5):
        pack(b, -2.82, 0.75 - 0.4 + i * 0.2, tops[3], 0.07, 0.14, 0.17, cols[i % 3], rng.uniform(-0.12, 0.12))
    for i in range(6):
        pack(b, -2.82, -0.75 - 0.46 + i * 0.18, tops[1], 0.07, 0.13, 0.19, [cols[2], cols[0], cols[1]][i % 3], rng.uniform(-0.14, 0.14))

    # ---------- AIR mineral (botol biru 0.24, rak atas)
    def botol(b, cx, z, rows):
        for yy in rows:
            for i in range(7):
                bottle(b, cx - 0.42 + i * 0.14, yy, z, 0.24, 0.034, mat("bottle_blue"), mat("bottle_cap_blue"))
    botol(pb("air"), bx[1], tops[3], [rf])
    botol(pb("air", True), bx[1], tops[3], R11[1:])
    b = pb("air", True)
    for r_ in range(2):
        for i in range(6):
            bottle(b, -2.82 - 0.07 + r_ * 0.12, 0.75 - 0.45 + i * 0.18, tops[1], 0.24, 0.034, mat("bottle_green") if i % 2 else mat("bottle_blue"), mat("bottle_cap_red"))

    # ---------- KALENG minuman (0.115, merah/hijau/biru)
    can_cols = [mat("can_red"), mat("can_green"), mat("can_blue")]
    def kaleng(b, cx, z, rows):
        for row, yy in enumerate(rows):
            for i in range(8):
                can(b, cx - 0.455 + i * 0.13, yy, z, 0.115, 0.033, can_cols[(i + row) % 3], mat("can_metal"))
    kaleng(pb("kaleng"), bx[1], tops[1], [rf])
    kaleng(pb("kaleng", True), bx[1], tops[1], R[1:])
    b = pb("kaleng", True)
    for r_ in range(2):
        for i in range(7):
            can(b, -2.82 - 0.06 + r_ * 0.11, 0.75 - 0.48 + i * 0.16, tops[2], 0.115, 0.033, [mat("can_blue"), mat("can_red"), mat("can_green")][i % 3])

    # ---------- TEH celup (kotak hijau 0.125 x 0.065 x 0.13 + pita krem)
    def teh(b, cx, z, rows, band=True):
        for row, yy in enumerate(rows):
            for i in range(6):
                x = cx - 0.375 + i * 0.15
                pack(b, x, yy, z, 0.125, 0.065, 0.13, mat("plastic_green") if (i + row) % 4 else mat("mie_green"), rng.uniform(-0.07, 0.07))
                if band and row == 0:
                    b.box((x, yy - 0.0345, z + 0.065), (0.10, 0.006, 0.05), mat("sachet_cream"))
    teh(pb("teh"), bx[1], tops[2], [rf])
    teh(pb("teh", True), bx[1], tops[2], R[1:], band=False)
    b = pb("teh", True)
    for i in range(8):
        pack(b, -2.84 - 0.0, 0.75 - 0.5 + i * 0.14, tops[0], 0.06, 0.14, 0.16, mat("plastic_green") if i % 2 else mat("sachet_cream"), rng.uniform(-0.08, 0.08))

    # ---------- ROTI manis (pak bantal rebahan 0.16 x 0.10 x 0.085, emas + pita krem)
    def roti(b, cx, z, rows, trim=True):
        for row, yy in enumerate(rows):
            for i in range(6):
                x = cx - 0.375 + i * 0.15
                y = yy + rng.uniform(-0.004, 0.004)
                b.box((x, y, z + 0.0425), (0.16, 0.10, 0.085), mat("roti_gold"), rot=(0, 0, rng.uniform(-0.05, 0.05)))
                if trim and row == 0:
                    b.box((x, y - 0.052, z + 0.0425), (0.11, 0.008, 0.042), mat("roti_cream"))
                    for sx in (-1, 1):
                        b.box((x + sx * 0.085, y, z + 0.0425), (0.022, 0.06, 0.045), mat("roti_cream"))
    roti(pb("roti", bevel=0.012), bx[1], tops[0], [rf])
    roti(pb("roti", True, bevel=0.012), bx[1], tops[0], R12[1:], trim=False)

    # ---------- SABUN mandi (karton 0.11 x 0.07 x 0.11, biru muda/putih/krem + pita kontras)
    soap_sets = [(mat("bottle_blue"), mat("plastic_white")), (mat("plastic_white"), mat("bottle_blue")),
                 (mat("plastic_cream"), mat("snack_pink")), (mat("bottle_blue"), mat("plastic_white")),
                 (mat("plastic_white"), mat("bottle_blue")), (mat("plastic_cream"), mat("snack_pink"))]
    def sabun(b, cx, z, rows, band=True, off=0):
        for row, yy in enumerate(rows):
            for i in range(6):
                x = cx - 0.40 + i * 0.16
                body, bd = soap_sets[(i + row * 3 + off) % 6]
                b.box((x, yy, z + 0.055), (0.11, 0.07, 0.11), body, rot=(0, 0, rng.uniform(-0.06, 0.06)))
                if band and row == 0:
                    b.box((x, yy - 0.036, z + 0.055), (0.085, 0.008, 0.038), bd)
    sabun(pb("sabun", bevel=0.008), bx[2], tops[0], [rf])
    sabun(pb("sabun", True, bevel=0.008), bx[2], tops[0], R11[1:], band=False, off=3)

    # ---------- ROKOK ketengan (bungkus fiktif ROKOK API / ROKOK LAUT, atlas label)
    rects = [(0.0, 0.5, 0.5, 1.0), (0.5, 0.5, 1.0, 1.0)]
    # kanonik: baris depan di atas counter kasir (paling dekat pelanggan, gampang di-tap)
    b = pb("rokok")
    for i in range(8):
        b.box((0.635 + i * 0.072, -1.762, 0.95 + 0.0425), (0.058, 0.026, 0.085), mat("label_atlas"), uv_rect=rects[i % 2])
    # display: baris belakang counter + rak_back_3 lvl2 (2 baris)
    b = pb("rokok", True)
    for i in range(7):
        b.box((0.675 + i * 0.072, -1.718, 0.95 + 0.0425), (0.058, 0.026, 0.085), mat("label_atlas"), uv_rect=rects[(i + 1) % 2])
    for row, (yy, cnt, x0) in enumerate([(rf - 0.01, 7, bx[2] - 0.225), (rf + 0.04, 6, bx[2] - 0.19)]):
        for i in range(cnt):
            b.box((x0 + i * 0.075, yy, tops[2] + 0.0425), (0.058, 0.026, 0.085), mat("label_atlas"), uv_rect=rects[(i + row) % 2])

    for bb in builders.values():
        bb.finish()
    print("PRODUCTS", len(builders), sorted(builders))


# --------------------------------------------------------------------------- counter / register / rack
def build_counter():
    b = B("counter", bevel=0.008)
    wood = mat("counter_wood")
    cx, cy = 1.18, -1.55
    b.box((cx, cy, 0.95 - 0.025), (1.32, 0.66, 0.05), wood, uv_scale=1 / 0.7)
    b.box((cx, cy, 0.45), (1.22, 0.56, 0.90), wood, uv_scale=1 / 0.7)
    b.box((cx, cy - 0.285, 0.16), (1.22, 0.03, 0.32), mat("wood_dark"), uv_scale=1 / 0.6)
    b.finish()

    b = B("register", bevel=0.004)
    rx, ry, rz = 1.42, -1.58, 0.95
    dark, body = mat("register_dark"), mat("register_body")
    b.box((rx, ry, rz + 0.05), (0.38, 0.32, 0.10), dark)
    b.box((rx, ry, rz + 0.112), (0.30, 0.24, 0.024), body)
    b.box((rx - 0.06, ry - 0.02, rz + 0.128), (0.15, 0.19, 0.012), mat("plastic_white"))  # keypad
    for i in range(3):
        for j in range(3):
            b.box((rx - 0.105 + i * 0.045, ry - 0.075 + j * 0.045, rz + 0.138), (0.032, 0.032, 0.01), mat("register_dark"))
    # tilted display
    b.box((rx + 0.06, ry + 0.06, rz + 0.24), (0.20, 0.03, 0.15), dark, rot=(-0.3, 0, 0))
    b.box((rx + 0.06, ry + 0.035, rz + 0.235), (0.17, 0.012, 0.115), mat("register_screen"), rot=(-0.3, 0, 0))
    b.box((rx + 0.06, ry + 0.075, rz + 0.165), (0.05, 0.05, 0.07), dark)
    b.finish()

    # cigarette rack on the right wall behind the cashier (fictional packs: label atlas)
    b = B("cigarette_rack", bevel=0.003)
    wx, wy0, wy1 = 2.9265, -0.92, -0.12
    z0, z1 = 1.22, 1.94
    frame = mat("metal_dark")
    # back board + frame rails
    b.box((wx - 0.0125, (wy0 + wy1) / 2, (z0 + z1) / 2), (0.025, wy1 - wy0 + 0.04, z1 - z0), mat("wood_dark"), uv_scale=1 / 0.5)
    for zz in (z0, z0 + 0.24, z0 + 0.48, z1):
        b.box((wx - 0.06, (wy0 + wy1) / 2, zz), (0.10, wy1 - wy0 + 0.04, 0.018), frame)
    for yy in (wy0 - 0.01, wy1 + 0.01):
        b.box((wx - 0.06, yy, (z0 + z1) / 2), (0.10, 0.018, z1 - z0), frame)
    rects = [(0.0, 0.5, 0.5, 1.0), (0.5, 0.5, 1.0, 1.0), (0.0, 0.0, 0.5, 0.5), (0.5, 0.0, 1.0, 0.5)]
    for li, zb in enumerate((z0 + 0.018, z0 + 0.258, z0 + 0.498)):
        for i in range(10):
            yy = wy0 + 0.045 + i * 0.077
            # packs face -X (towards interior); width along Y, depth along X
            x = wx - 0.075
            _, rc = (0, rects[(li + i) % 3]) if (li + i) % 3 != 2 else (0, rects[2])
            b.box((x, yy, zb + 0.0425), (0.024, 0.056, 0.085), mat("label_atlas"), rot=(0, 0, 0), uv_rect=rc)
            b.box((x + 0.02, yy, zb + 0.0425), (0.018, 0.058, 0.087), mat("plastic_white"))
    b.finish()


# --------------------------------------------------------------------------- cooler
def build_cooler():
    b = B("cooler", bevel=0.006)
    cx, cy = 1.95, 1.635
    W, D, H = 1.25, 0.67, 1.88
    yf, yb = cy - D / 2, cy + D / 2
    fr, inner, glass = mat("cooler_frame"), mat("cooler_inner"), mat("cooler_glass")
    # shell: base, top header, sides, back
    b.box((cx, cy, 0.09), (W, D, 0.18), fr)
    b.box((cx, cy, H - 0.11), (W, D, 0.22), fr)
    b.box((cx - W / 2 + 0.035, cy, (0.18 + H - 0.22) / 2 + 0.09), (0.07, D, H - 0.40), fr)
    b.box((cx + W / 2 - 0.035, cy, (0.18 + H - 0.22) / 2 + 0.09), (0.07, D, H - 0.40), fr)
    b.box((cx, yb - 0.03, (0.18 + H - 0.22) / 2 + 0.09), (W, 0.06, H - 0.42), inner)
    # interior emissive light panel on back wall + top strip
    b.box((cx, yb - 0.065, (0.18 + H - 0.22) / 2 + 0.09), (W - 0.2, 0.02, H - 0.62), mat("cooler_light"))
    b.box((cx, cy, H - 0.235), (W - 0.16, 0.06, 0.02), mat("cooler_light"))
    # inner side walls
    b.box((cx - W / 2 + 0.075, cy, (0.18 + H - 0.22) / 2 + 0.09), (0.012, D - 0.12, H - 0.46), inner)
    b.box((cx + W / 2 - 0.075, cy, (0.18 + H - 0.22) / 2 + 0.09), (0.012, D - 0.12, H - 0.46), inner)
    # shelves + drinks
    shelf_z = [0.50, 0.90, 1.30, 1.66]
    drink_mats = [mat("bottle_blue"), mat("bottle_green"), mat("can_red"), mat("can_green"), mat("can_blue")]
    for si, zs in enumerate(shelf_z):
        b.box((cx, cy - 0.015, zs), (W - 0.17, D - 0.16, 0.02), glass if False else mat("metal_grey"))
        for r_ in range(2):
            yy = cy - 0.14 + r_ * 0.19
            for i in range(7):
                xx = cx - 0.46 + i * 0.153
                if si % 2 == 0:
                    bottle(b, xx, yy, zs + 0.01, 0.23, 0.033, drink_mats[(i + r_) % 2], mat("bottle_cap_red") if i % 2 else mat("bottle_cap_blue"))
                else:
                    can(b, xx, yy, zs + 0.01, 0.115, 0.033, drink_mats[2 + ((i + r_) % 3)])
    # two glass doors + frames + handles
    for k, sx in enumerate((-1, 1)):
        dcx = cx + sx * (W / 4 - 0.008)
        dw = W / 2 - 0.04
        b.box((dcx, yf + 0.005, 0.965), (dw, 0.018, 1.46), glass)
        # door frame (dark bars around pane)
        for dx in (-dw / 2, dw / 2):
            b.box((dcx + dx, yf, 0.965), (0.045, 0.05, 1.50), fr)
        for dz in (0.965 - 0.75, 0.965 + 0.75):
            b.box((dcx, yf, dz), (dw + 0.045, 0.05, 0.045), fr)
        # vertical handle near centre mullion
        hx = dcx - sx * (dw / 2 - 0.09)
        b.box((hx, yf - 0.045, 1.02), (0.026, 0.03, 0.46), mat("metal_grey"))
    # kick grille + brand plate
    b.box((cx, yf - 0.005, 0.09), (W - 0.3, 0.012, 0.09), mat("metal_grey"))
    b.box((cx, yf - 0.012, H - 0.11), (0.42, 0.02, 0.09), mat("sign_yellow"))
    b.finish()


# --------------------------------------------------------------------------- small props
def stool(name, x, y, color, rotz=0.0):
    b = B(name, bevel=0.006)
    pm = mat(color)
    seat_z = 0.44
    b.box((x, y, seat_z), (0.30, 0.30, 0.04), pm, rot=(0, 0, rotz + 0.02))
    # legs splayed
    for sx in (-1, 1):
        for sy in (-1, 1):
            lx = x + sx * 0.115
            ly = y + sy * 0.115
            tilt_x, tilt_y = -sy * 0.10, sx * 0.10
            b.box((lx, ly, seat_z / 2 - 0.01), (0.036, 0.036, seat_z - 0.02), pm, rot=(tilt_x, tilt_y, rotz))
    # stretcher ring
    b.box((x, y, 0.16), (0.25, 0.03, 0.028), pm, rot=(0, 0, rotz))
    b.box((x, y, 0.16), (0.03, 0.25, 0.028), pm, rot=(0, 0, rotz))
    b.finish()


def crate(name, x, y, z, rotz, color):
    b = B(name, bevel=0.006)
    pm = mat(color)
    W, D, H = 0.46, 0.33, 0.29
    b.box((x, y, z + 0.02), (W, D, 0.04), pm, rot=(0, 0, rotz))
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.box((x + sx * (W / 2 - 0.02), y + sy * (D / 2 - 0.02), z + H / 2), (0.04, 0.04, H), pm, rot=(0, 0, rotz))
    # slatted sides (2 bands)
    for band in (z + 0.11, z + 0.24):
        for sy in (-1, 1):
            b.box((x, y + sy * (D / 2 - 0.015), band), (W, 0.025, 0.06), pm, rot=(0, 0, rotz))
        for sx in (-1, 1):
            b.box((x + sx * (W / 2 - 0.015), y, band), (0.025, D, 0.06), pm, rot=(0, 0, rotz))
    # a few bottles poking out? keep crate empty-looking with a small box inside
    b.finish()


def cardboard(name, x, y, z, size, rotz, open_flaps=False):
    b = B(name, bevel=0.006)
    W, D, H = size
    b.box((x, y, z + H / 2), (W, D, H), mat("cardboard"), rot=(0, 0, rotz), uv_scale=1.5)
    b.box((x, y, z + H + 0.001), (W * 1.01, 0.055, 0.004), mat("tape"), rot=(0, 0, rotz))
    if open_flaps:
        for sx in (-1, 1):
            b.box((x + sx * (W / 2 - 0.06), y, z + H + 0.06), (0.12, D * 0.96, 0.008), mat("cardboard"), rot=(0, sx * 0.9, rotz))
    b.finish()


def galon(name, x, y):
    b = B(name, bevel=0.0)
    blue = mat("galon_blue")
    b.cyl((x, y, 0.20), 0.155, 0.40, blue, seg=18)
    b.cyl((x, y, 0.405), 0.10, 0.04, blue, seg=18)
    b.cyl((x, y, 0.46), 0.055, 0.08, blue, seg=14)
    b.cyl((x, y, 0.505), 0.06, 0.025, mat("plastic_blue"), seg=14)
    # horizontal ribs
    for zz in (0.12, 0.28):
        b.cyl((x, y, zz), 0.158, 0.02, blue, seg=18, caps=False)
    b.finish()


def basket(name, x, y, z, W, D, H, rotz=0.0, fill=None):
    b = B(name, bevel=0.004)
    rt, dk = mat("rattan"), mat("basket_dark")
    b.box((x, y, z + 0.015), (W, D, 0.03), rt, rot=(0, 0, rotz), uv_scale=4)
    for s in (-1, 1):
        b.box((x, y + s * (D / 2 - 0.012), z + H / 2), (W, 0.024, H), rt, rot=(0, 0, rotz), uv_scale=4)
        b.box((x + s * (W / 2 - 0.012), y, z + H / 2), (0.024, D, H), rt, rot=(0, 0, rotz), uv_scale=4)
    # rim
    b.box((x, y, z + H), (W + 0.03, 0.04, 0.035), dk, rot=(0, 0, rotz))
    b.box((x, y, z + H), (0.04, D + 0.03, 0.035), dk, rot=(0, 0, rotz - math.pi / 2))
    if fill:
        for i in range(fill[0]):
            pack(b, x - W / 2 + 0.06 + i * 0.07, y, z + 0.03, 0.06, 0.05, 0.11, [mat("snack_yellow"), mat("snack_orange"), mat("snack_pink")][i % 3], rng.uniform(-0.3, 0.3))
    b.finish()


def fold_chair(x, y, z, rotx=0.0, rotz=0.0):
    b = B("fold_chair", bevel=0.004)
    mt, pl = mat("metal_grey"), mat("plastic_blue")
    # folded: two panels + frame, standing upright leaning to wall
    b.box((x, y, z + 0.44), (0.42, 0.045, 0.86), pl, rot=(rotx, 0, rotz))
    b.box((x, y - 0.03, z + 0.68), (0.40, 0.02, 0.24), mt, rot=(rotx, 0, rotz))
    for sx in (-1, 1):
        b.box((x + sx * 0.20, y - 0.03, z + 0.42), (0.025, 0.03, 0.84), mt, rot=(rotx, 0, rotz))
    b.finish()


def broom():
    b = B("broom")
    st = mat("wood_dark")
    x, y = -2.82, -1.80
    tilt = (-0.08, 0.05, 0.0)
    b.cyl((x, y, 0.72), 0.014, 1.30, st, rot=tilt, seg=10)
    # bristle head
    bx, by = x + 0.045, y - 0.04
    b.box((bx, by, 0.11), (0.24, 0.055, 0.16), mat("broom_straw"), rot=(0.0, 0.08, 0.25), uv_scale=6)
    b.box((bx, by, 0.20), (0.25, 0.062, 0.04), mat("plastic_red"), rot=(0.0, 0.08, 0.25))
    b.finish()


def bulbs_and_neon():
    for i, (x, y, z) in enumerate([(-1.5, 0.4, 2.26), (0.25, 0.1, 2.22), (1.95, -0.65, 2.28)]):
        b = B(f"bulb_{i + 1}")
        top = 2.59
        cord_len = top - (z + 0.06)
        b.cyl((x, y, z + 0.06 + cord_len / 2), 0.0045, cord_len, mat("cord"), seg=6)
        b.cyl((x, y, z + 0.055), 0.022, 0.055, mat("bulb_socket"), seg=10)
        b.sphere((x, y, z), 0.05, mat("bulb_glass"), seg=16, rings=10, scale=(1, 1, 1.18))
        b.finish()

    # neon "24 JAM" on the back wall above the shelves
    b = B("neon_sign", bevel=0.004)
    nx, ny, nz = -0.9, 1.978, 2.30
    b.box((nx, ny, nz), (1.0, 0.044, 0.36), mat("cooler_frame"))
    # cyan underline tube + red frame bars
    b.box((nx, ny - 0.030, nz - 0.135), (0.78, 0.022, 0.022), mat("neon_cyan"))
    b.box((nx - 0.42, ny - 0.030, nz), (0.022, 0.022, 0.27), mat("neon_red"))
    b.box((nx + 0.42, ny - 0.030, nz), (0.022, 0.022, 0.27), mat("neon_red"))
    t = text_mesh("neon_txt", "24 JAM", 0.20, mat("neon_red"), extrude=0.012)
    M = Matrix.Translation((nx, ny - 0.027, nz + 0.035)) @ Euler((math.pi / 2, 0, 0), "XYZ").to_matrix().to_4x4()
    merge_into(b, t, M)
    b.finish()


def hanging_snacks():
    b = B("hanging_snacks", bevel=0.0)
    y = -1.21
    x0, x1 = 0.52, 1.74
    z_bar = 2.14
    b.cyl(((x0 + x1) / 2, y, z_bar), 0.009, x1 - x0, mat("metal_grey"), axis="X", seg=8)
    for hx in (x0 + 0.10, x1 - 0.10):
        b.cyl((hx, y, (z_bar + 2.60) / 2), 0.004, 2.60 - z_bar, mat("cord"), seg=6)
    cols = [mat("snack_yellow"), mat("snack_orange"), mat("snack_pink"), mat("plastic_green"), mat("coffee_brown"), mat("mie_red")]
    n = 10
    for s in range(n):
        x = x0 + 0.07 + s * (x1 - x0 - 0.14) / (n - 1)
        b.box((x, y, z_bar - 0.025), (0.010, 0.010, 0.04), mat("metal_grey"))
        for k in range(6):
            zc = z_bar - 0.075 - k * 0.086
            m = cols[(s + k) % len(cols)]
            b.box((x + rng.uniform(-0.005, 0.005), y + rng.uniform(-0.006, 0.006), zc), (0.07, 0.02, 0.078), m, rot=(0, rng.uniform(-0.07, 0.07), rng.uniform(-0.10, 0.10)))
    b.finish()


def sign_and_door():
    # front door frame + leaf swung open outward (-Y)
    b = B("door", bevel=0.005)
    wd = mat("wood_dark")
    # jambs & header (opening x 1.85..2.85, z 0..2.05)
    for jx in (1.82, 2.88):
        b.box((jx, -2.06, 1.03), (0.07, 0.16, 2.07), wd, uv_scale=1 / 0.6)
    b.box((2.35, -2.06, 2.075), (1.13, 0.16, 0.07), wd, uv_scale=1 / 0.6)
    # leaf hinged at (1.90, -2.10) rotated outward
    ang = -1.15
    hx, hy = 1.90, -2.11
    def leaf_pt(lx, lz):
        return (hx + lx * math.cos(ang), hy + lx * math.sin(ang), lz)
    lx = 0.47
    cxm, cym = leaf_pt(lx, 0)[0], leaf_pt(lx, 0)[1]
    b.box((cxm, cym, 1.00), (0.93, 0.045, 1.98), wd, rot=(0, 0, ang), uv_scale=1 / 0.6)
    for pz in (0.55, 1.45):
        b.box((cxm - 0.02 * math.sin(ang), cym + 0.02 * math.cos(ang), pz), (0.72, 0.014, 0.62), mat("wood_dark"), rot=(0, 0, ang), uv_scale=1 / 0.5)
    # handle both sides
    b.box((cxm + 0.30 * math.cos(ang), cym + 0.30 * math.sin(ang), 1.02), (0.10, 0.07, 0.035), mat("metal_grey"), rot=(0, 0, ang))
    b.finish()

    # window kisi: opening x -2.4..-0.5, z 0.95..2.05
    b = B("window_kisi", bevel=0.004)
    x0, x1, z0, z1 = -2.40, -0.50, 0.95, 2.05
    for jx in (x0 - 0.035, x1 + 0.035):
        b.box((jx, -2.06, (z0 + z1) / 2), (0.07, 0.15, z1 - z0 + 0.09), wd, uv_scale=1 / 0.6)
    for jz in (z0 - 0.035, z1 + 0.035):
        b.box(((x0 + x1) / 2, -2.06, jz), (x1 - x0 + 0.14, 0.15, 0.07), wd, uv_scale=1 / 0.6)
    b.box(((x0 + x1) / 2, -1.955, z0 - 0.045), (x1 - x0 + 0.22, 0.13, 0.035), mat("counter_wood"), uv_scale=1 / 0.6)  # sill
    n = 14
    for i in range(n):
        bx = x0 + 0.07 + i * (x1 - x0 - 0.14) / (n - 1)
        b.box((bx, -2.06, (z0 + z1) / 2), (0.026, 0.03, z1 - z0), wd)
    for hz in (z0 + 0.36, z1 - 0.36):
        b.box(((x0 + x1) / 2, -2.06, hz), (x1 - x0, 0.035, 0.03), wd)
    b.finish()

    # exterior sign "WARUNG MADURA" above window/door, facing -Y (glTF +Z)
    b = B("sign_warung", bevel=0.006)
    sx, sy, sz = -0.35, -2.152, 2.31
    b.box((sx, sy, sz), (3.0, 0.06, 0.46), mat("sign_red"))
    t = text_mesh("sign_txt", "WARUNG MADURA", 0.27, mat("sign_yellow"), extrude=0.012)
    M = Matrix.Translation((sx, sy - 0.036, sz + 0.005)) @ Euler((math.pi / 2, 0, 0), "XYZ").to_matrix().to_4x4()
    merge_into(b, t, M)
    b.finish()


def floor_clutter():
    crate("crate_1", 2.50, 0.50, 0.0, 0.06, "plastic_red")
    crate("crate_2", 2.51, 0.49, 0.292, 0.22, "plastic_blue")
    crate("crate_3", -2.38, -1.66, 0.0, 0.26, "plastic_orange")
    cardboard("box_1", 2.80, 1.45, 0.0, (0.32, 0.30, 0.32), 0.10)
    cardboard("box_2", 2.64, 0.02, 0.0, (0.36, 0.32, 0.30), -0.16, open_flaps=True)
    cardboard("box_3", -0.90, -1.78, 0.0, (0.34, 0.26, 0.26), 0.20)
    galon("galon_1", 1.11, 1.78)
    galon("galon_2", 1.11, 1.38)
    basket("basket_1", 0.18, -1.60, 0.0, 0.36, 0.28, 0.24, 0.15, fill=(4,))
    basket("basket_2", 0.86, -1.58, 0.95, 0.24, 0.18, 0.09, -0.08, fill=(2,))
    stool("stool_1", 0.34, -1.02, "plastic_blue", 0.2)
    stool("stool_2", -1.70, -1.32, "plastic_red", -0.15)
    stool("stool_3", -1.15, -1.40, "plastic_green", 0.3)
    fold_chair(0.20, -1.92, 0.0, rotx=-0.10, rotz=0.05)
    broom()
    hanging_snacks()


# --------------------------------------------------------------------------- AO bake
def bake_ao():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 10
    scene.cycles.use_denoising = False
    world = bpy.data.worlds.new("AoWorld")
    world.use_nodes = False
    world.color = (1, 1, 1)
    scene.world = world
    try:
        world.light_settings.distance = 0.55
    except Exception:
        pass
    scene.render.bake.target = "VERTEX_COLORS"
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = False
    objs = [o for o in scene.objects if o.type == "MESH"]
    # hide nothing; all objects occlude each other
    import time
    t0 = time.time()
    for o in objs:
        me = o.data
        ca = me.color_attributes.get("Col")
        if ca is None:
            ca = me.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
        me.color_attributes.active_color = ca
        try:
            me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
        except Exception:
            pass
        for v in me.attributes["Col"].data:
            v.color = (1, 1, 1, 1)
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        try:
            bpy.ops.object.bake(type="AO")
        except Exception as e:
            print("AO bake failed on", o.name, e)
    # remap raw Cycles AO to a gentle contact-shading range (0.62..1.0): raw AO hits 0.0 inside
    # shelves/cooler, and COLOR_0 multiplies base colour in glTF/Three.js, so keep it subtle.
    for o in objs:
        attr = o.data.attributes.get("Col")
        if not attr:
            continue
        for d in attr.data:
            r, g, b, a = d.color
            v = 0.62 + 0.38 * (max(0.0, min(1.0, (r + g + b) / 3.0)) ** 0.6)
            d.color = (v, v, v, 1.0)
    print(f"AO baked on {len(objs)} objects in {time.time() - t0:.1f}s")


# --------------------------------------------------------------------------- geometry merge (M2b draw calls)
BUCKET_NAME = {
    "atlas": "static_atlas", "wall_plaster": "static_walls", "wood": "static_wood",
    "metal": "static_metal", "glass": "static_glass", "bulb_glass": "static_bulbs",
    "neon_red": "static_neon_red", "neon_cyan": "static_neon_cyan",
    "cooler_light": "static_cooler_light", "register_screen": "static_register_screen",
}


def merge_geometry():
    """Gabungkan geometri statis per material final (10 mesh) dan biarkan 10 node
    product_<sku> masing-masing 1 mesh 1 material (= 1 primitive). Nama node kontrak
    (floor, ceiling, wall_*, door, counter, register, cooler, neon_sign, sign_warung,
    bulb_1..3, shelf_back_1..3, shelf_side_1..2 + prop opsional) dipertahankan sebagai
    Empty di lokasi aslinya. product_display_* dilebur ke static_atlas (visual saja)."""
    scene = bpy.context.scene
    orig = [o for o in scene.objects if o.type == "MESH"]
    empties = [(o.name, tuple(o.location)) for o in orig if not o.name.startswith("product_")]
    # 1) pecah objek multi-material
    for o in list(orig):
        if len([m for m in o.data.materials if m]) > 1:
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.separate(type="MATERIAL")
            bpy.ops.object.mode_set(mode="OBJECT")
    # 2) bucket
    buckets, prods = {}, {}
    for o in [x for x in scene.objects if x.type == "MESH"]:
        matname = o.data.materials[0].name
        if o.name.startswith("product_") and not o.name.startswith("product_display_"):
            prods[o.name] = o
        else:
            buckets.setdefault(matname, []).append(o)
    merged = []
    for matname, objs in buckets.items():
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        mo = bpy.context.view_layer.objects.active
        me = mo.data
        if len(me.materials) > 1 or me.materials[0].name != matname:
            me.materials.clear()
            me.materials.append(bpy.data.materials[matname])
            for p in me.polygons:
                p.material_index = 0
        me.transform(Matrix.Translation(mo.location))   # world coords jadi lokal, origin (0,0,0)
        mo.location = (0.0, 0.0, 0.0)
        mo.rotation_euler = (0.0, 0.0, 0.0)
        mo.scale = (1.0, 1.0, 1.0)
        mo.name = BUCKET_NAME.get(matname, "static_" + matname)
        me.name = mo.name
        ca = me.color_attributes.get("Col")
        if ca:
            me.color_attributes.active_color = ca
        merged.append(mo)
    # 3) produk: pastikan 1 material & Col aktif
    for name, o in prods.items():
        me = o.data
        assert len(me.materials) == 1 and me.materials[0].name == "atlas", (name, [m.name for m in me.materials])
        ca = me.color_attributes.get("Col")
        if ca:
            me.color_attributes.active_color = ca
    # 4) Empty node kontrak di lokasi asli
    for name, loc in empties:
        e = bpy.data.objects.new(name, None)
        e.empty_display_size = 0.15
        e.location = loc
        scene.collection.objects.link(e)
    print(f"GEOMETRY static_meshes={len(merged)} product_meshes={len(prods)} empties={len(empties)}")


# --------------------------------------------------------------------------- export
def export_glb():
    os.makedirs(os.path.dirname(GLB), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(
        filepath=GLB,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_lights=False,
        export_cameras=False,
        export_animations=False,
        export_extras=False,
    )
    print("EXPORTED", GLB, round(os.path.getsize(GLB) / 1e6, 2), "MB")


# --------------------------------------------------------------------------- lighting / render
def setup_render():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    world = bpy.data.worlds.new("NightWorld")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.02, 0.035, 0.09, 1)
    bg.inputs["Strength"].default_value = 0.6
    scene.world = world

    def light(name, kind, loc, energy, color=(1, 1, 1), rot=(0, 0, 0), size=0.1, spot_size=None):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == "POINT":
            ld.shadow_soft_size = size
        if kind == "AREA":
            ld.size = size
        if kind == "SPOT":
            ld.spot_size = spot_size or 1.2
            ld.spot_blend = 0.4
            ld.shadow_soft_size = size
        ob = bpy.data.objects.new(name, ld)
        ob.location = loc
        ob.rotation_euler = rot
        scene.collection.objects.link(ob)
        return ob

    # 3 warm bulbs 2700K
    for (x, y, z) in [(-1.5, 0.4, 2.20), (0.25, 0.1, 2.16), (1.95, -0.65, 2.22)]:
        light(f"L_bulb_{x}", "POINT", (x, y, z), 55, (1.0, 0.72, 0.42), size=0.05)
    # cooler interior glow (soft white)
    light("L_cooler", "AREA", (1.95, 1.45, 1.0), 14, (0.95, 0.98, 1.0), rot=(math.radians(90), 0, 0), size=0.9)
    # neon accent
    light("L_neon", "POINT", (-0.9, 1.85, 2.3), 6, (1.0, 0.25, 0.3), size=0.2)
    # doorway spill: cool blue night from outside + warm spill from shop outward
    light("L_outside", "AREA", (2.4, -3.4, 1.6), 120, (0.45, 0.6, 1.0), rot=(math.radians(-90), 0, 0), size=1.2)
    # subtle warm fill from front so interior reads (reflected shop light)
    light("L_fill", "AREA", (0.0, -1.6, 2.35), 16, (1.0, 0.82, 0.62), rot=(math.radians(50), 0, 0), size=1.6)
    # warm exterior shop-sign lamp + soft sidewalk fill (malam)
    light("L_sign", "POINT", (-0.35, -2.75, 2.55), 26, (1.0, 0.76, 0.48), size=0.12)
    light("L_sidewalk", "AREA", (0.5, -4.2, 2.8), 40, (0.5, 0.62, 1.0), rot=(math.radians(-60), 0, 0), size=2.0)


def camera(name, loc, target, lens=24):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.sensor_width = 36
    ob = bpy.data.objects.new(name, cd)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(ob)
    return ob


def scale_reference():
    """1.70 m mannequin for proportion check only (added AFTER export; excluded from kit.glb)."""
    b = B("scale_ref_170cm")
    gm = mat("scale_ref_grey", "#9aa0a6", rough=0.8)
    x, y = -0.25, 0.05
    b.cyl((x, y, 0.43), 0.135, 0.86, gm, seg=14)
    b.box((x, y, 0.06), (0.24, 0.30, 0.12), gm)
    b.cyl((x, y, 1.16), 0.185, 0.64, gm, seg=16)
    b.cyl((x, y, 1.50), 0.055, 0.08, gm, seg=10)
    b.sphere((x, y, 1.60), 0.105, gm, seg=16, rings=10, scale=(0.95, 1.0, 1.0))
    for sx in (-1, 1):
        b.cyl((x + sx * 0.24, y, 1.14), 0.045, 0.62, gm, rot=(0, sx * 0.08, 0), seg=10)
    o = b.finish()
    return o


def render_shots():
    scene = bpy.context.scene
    shots = [
        ("warung_kit3_overview", (2.65, -1.62, 1.58), (-0.5, 0.85, 0.92), 18),
        ("warung_kit3_shelf", (-0.85, -0.90, 1.46), (-0.90, 1.80, 1.05), 20),
        ("warung_kit3_shelf_left", (-0.75, 0.45, 1.52), (-2.15, 1.80, 1.15), 24),
        ("warung_kit3_shelf_right", (0.75, 0.35, 1.50), (0.20, 1.80, 1.15), 24),
        ("warung_kit3_counter", (0.28, -0.58, 1.42), (1.20, -1.62, 1.00), 26),
        ("warung_kit3_cooler", (0.58, 0.32, 1.42), (1.92, 1.66, 1.00), 24),
        ("warung_kit3_lights", (-2.55, -1.72, 1.42), (0.25, 0.90, 1.80), 18),
        ("warung_kit3_exterior", (0.55, -5.25, 1.62), (0.50, -1.90, 1.46), 22),
    ]
    for name, loc, target, lens in shots:
        cam = camera("cam_" + name, loc, target, lens)
        scene.camera = cam
        scene.render.filepath = os.path.join(SHOTS, name + ".jpg")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", scene.render.filepath)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build_materials()
    build_room()
    # back shelves + side shelves
    tops = [0.30, 0.82, 1.34, 1.84]
    shelf("shelf_back_1", -2.15, 1.80, 1.15, 0.36, 1.90, tops, 0.0, seed=1)
    shelf("shelf_back_2", -0.90, 1.80, 1.15, 0.36, 1.90, tops, 0.0, seed=2)
    shelf("shelf_back_3", 0.35, 1.80, 1.15, 0.36, 1.90, tops, 0.0, seed=3)
    shelf("shelf_side_1", -2.82, 0.75, 1.30, 0.34, 1.90, tops, math.pi / 2, seed=4)
    shelf("shelf_side_2", -2.82, -0.75, 1.30, 0.34, 1.90, tops, math.pi / 2, seed=5)
    build_products()
    build_counter()
    build_cooler()
    floor_clutter()
    bulbs_and_neon()
    sign_and_door()

    merge_materials()
    if not NO_AO:
        bake_ao()
    merge_geometry()
    export_glb()
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    print("SAVED", BLEND)
    if not NO_RENDER:
        setup_render()
        render_shots()
        bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    # report
    total_tris = 0
    names = []
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            o.data.calc_loop_triangles()
            total_tris += len(o.data.loop_triangles)
            names.append(o.name)
    mats = sorted({m.name for m in bpy.data.materials if m.users > 0})
    print(f"REPORT meshes={len([n for n in names if n])} tris={total_tris} materials={len(mats)}")
    print("NODES", ",".join(sorted(names)))
    print("MATS", ",".join(mats))


main()
