#!/usr/bin/env python3
"""Render pose grids for the M4 customers (idle/walk/order/pay) from blender/customer_<m|f>.blend.

Opens each saved .blend in a fresh session (so the NLA tracks bind their action slots), adds
preview lighting/floor/camera, then renders 4 frames per clip and composes them into
docs/screenshots/warung_customer_<key>_<clip>.jpg.

    Blender -b --factory-startup -P blender/scripts/render_customers.py
"""
import os
import subprocess
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BLEND = os.path.join(ROOT, "blender")
SHOTS = os.path.join(ROOT, "docs", "screenshots")
TMP = "/private/var/folders/qq/wxxfv6751kj1wd9pdf1z42m80000gn/T/opencode/warung_prev"
os.makedirs(TMP, exist_ok=True)

CLIPS = {"idle": [0, 18, 36, 54], "walk": [0, 8, 15, 23], "order": [0, 14, 30, 40], "pay": [0, 14, 30, 40]}
HAIR_TINT = (0.055, 0.036, 0.024, 1.0)


def log(*a):
    print("[REND]", *a)
    sys.stdout.flush()


def setup():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 300
    scene.render.resolution_y = 560
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("PrevW")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.20, 0.18, 0.16, 1)
    bg.inputs[1].default_value = 0.55
    scene.world = w

    def light(loc, energy, size, color=(1, 0.95, 0.88)):
        ld = bpy.data.lights.new("L", "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new("L", ld)
        lo.location = loc
        scene.collection.objects.link(lo)
        d = Vector((0, 0, 1.1)) - Vector(loc)
        lo.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

    light((-1.6, -2.4, 2.9), 130, 2.0)
    light((2.0, -1.6, 2.2), 45, 2.0, (0.82, 0.88, 1))
    light((0.4, 1.4, 2.8), 90, 1.4, (1, 0.88, 0.74))
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    fl = bpy.context.active_object
    fm = bpy.data.materials.new("prevfloor")
    fm.use_nodes = True
    next(x for x in fm.node_tree.nodes if x.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.32, 0.29, 0.25, 1)
    fl.data.materials.append(fm)
    cd = bpy.data.cameras.new("PrevC")
    cam = bpy.data.objects.new("PrevC", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cd.lens = 55
    cam.location = (1.15, -3.25, 1.15)
    d = Vector((0, 0, 0.92)) - Vector(cam.location)
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return scene


def preview_hair_tint():
    """Same tint as the GLB baseColorFactor (mh_hair 0.055,0.036,0.024), preview only."""
    m = bpy.data.materials.get("mh_hair")
    if not m:
        return
    nt = m.node_tree
    bs = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED")
    if bs.inputs["Base Color"].is_linked:
        src = bs.inputs["Base Color"].links[0].from_socket
        mix = nt.nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MULTIPLY"
        mix.inputs["Fac"].default_value = 1.0
        mix.inputs["Color2"].default_value = HAIR_TINT
        nt.links.new(src, mix.inputs["Color1"])
        nt.links.new(mix.outputs["Color"], bs.inputs["Base Color"])
    # brows: use the same dark factor as the patched GLB
    mb = bpy.data.materials.get("mh_brow")
    if mb:
        b2 = next(x for x in mb.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        if b2.inputs["Base Color"].is_linked:
            src = b2.inputs["Base Color"].links[0].from_socket
            mix = mb.node_tree.nodes.new("ShaderNodeMixRGB")
            mix.blend_type = "MULTIPLY"
            mix.inputs["Fac"].default_value = 1.0
            mix.inputs["Color2"].default_value = (0.10, 0.07, 0.05, 1.0)
            mb.node_tree.links.new(src, mix.inputs["Color1"])
            mb.node_tree.links.new(mix.outputs["Color"], b2.inputs["Base Color"])


def main():
    for key in ("m", "f"):
        bpy.ops.wm.open_mainfile(filepath=os.path.join(BLEND, f"customer_{key}.blend"))
        rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        ad = rig.animation_data
        ad.action = None
        for tr in ad.nla_tracks:
            tr.mute = True
        scene = setup()
        preview_hair_tint()
        for name, frames in CLIPS.items():
            for tr in ad.nla_tracks:
                tr.mute = (tr.name != name)
            paths = []
            for i, f in enumerate(frames):
                scene.frame_set(f)
                bpy.context.view_layer.update()
                p = os.path.join(TMP, f"{key}_{name}_{i}.jpg")
                scene.render.filepath = p
                bpy.ops.render.render(write_still=True)
                paths.append(p)
            out = os.path.join(SHOTS, f"warung_customer_{key}_{name}.jpg")
            subprocess.run(["python3", os.path.join(HERE, "compose_grid.py"), out, "4"] + paths, check=True)
            log("GRID", out)
        for tr in ad.nla_tracks:
            tr.mute = True


if __name__ == "__main__":
    main()
