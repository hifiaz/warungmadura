#!/usr/bin/env python3
"""M4 overview: place both customer GLBs inside warung_kit.blend and render a scale check shot.

    Blender -b --factory-startup -P blender/scripts/render_customer_overview.py
-> docs/screenshots/warung_customer_overview.jpg (1.77 m male at the counter, 1.66 m female at side shelf)
"""
import os

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
BLEND = os.path.join(ROOT, "blender", "warung_kit.blend")
MODELS = os.path.join(ROOT, "public", "assets", "models", "warung")
SHOT = os.path.join(ROOT, "docs", "screenshots", "warung_customer_overview.jpg")


def main():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    scene = bpy.context.scene
    placements = [
        ("customer_m.glb", (0.40, -0.70, 0.0), 0.74),    # at counter, facing register/counter
        ("customer_f.glb", (-1.65, -0.45, 0.0), 2.42),   # browsing the aisle toward back shelves
    ]
    for fname, loc, rz in placements:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, fname))
        new = [o for o in bpy.data.objects if o not in before]
        roots = [o for o in new if o.parent is None]
        for r in roots:
            r.location = loc
            r.rotation_euler = (r.rotation_euler.x, r.rotation_euler.y, rz)
        print("PLACED", fname, [o.name for o in roots], "meshes", len([o for o in new if o.type == "MESH"]))
    # camera
    cd = bpy.data.cameras.new("cam_customer_overview")
    cd.lens = 18
    cd.sensor_width = 36
    cam = bpy.data.objects.new("cam_customer_overview", cd)
    loc = Vector((2.38, -1.30, 1.58))
    cam.location = loc
    d = Vector((-0.85, 0.45, 0.98)) - loc
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 36
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.render.filepath = SHOT
    bpy.ops.render.render(write_still=True)
    print("RENDERED", SHOT)


if __name__ == "__main__":
    main()
