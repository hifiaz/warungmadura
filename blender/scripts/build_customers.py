#!/usr/bin/env python3
"""
Warung Madura 3D - M4 customer characters (1 male, 1 female; casual Indonesian, semi-realistic).

Base: CC0 MakeHuman (MPFB) athletes already generated for PADEL 27 (blender/source/mh_base/mh_m_ea.glb,
mh_f_ea.glb; 52-bone Mixamo skeleton, 1024 skin, eye 512, brow 256, hair cards 384, shoes 384).
MPFB add-on is not installed in this Blender 5.3, so the CC0 meshes are restyled:
  * casual kaos + celana pendek: old padel shirt + shorts merged into ONE material `mh_cloth`
    (Principled white + vertex colour COLOR_0: body colour + contrast piping colour on rim faces)
  * socks & lashes removed, only one hair style kept, feet on sneakers (shoes05 / shoes06)
  * materials reduced to 6: mh_skin, mh_eye, mh_brow, mh_hair, mh_cloth, mh_shoe
  * Mixamo bone names restored (mixamorig:Hips … 52 bones) + vertex groups renamed
  * decimated to ~13k tris (Human 0.40, shirt 0.42, shorts 0.45, shoes 0.42, eyes 0.30, hair 0.48)
  * 4 procedural keyframed actions (30 fps): idle (2.4 s loop), walk (1.0 s loop),
    order (1.8 s one-shot, reach/point), pay (1.8 s one-shot, offer money + receive item)
  * exports public/assets/models/warung/customer_<m|f>.glb with named animations
    + docs/screenshots/warung_customer_<m|f>_<clip>.jpg pose grids (4 frames per clip)

    Blender -b --factory-startup -P blender/scripts/build_customers.py
    (dipanggil dengan --factory-startup; tidak butuh MPFB)
"""
import json
import math
import os
import struct
import subprocess
import sys
import time

import bpy
from mathutils import Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, "blender", "source", "mh_base")
OUT = os.path.join(ROOT, "public", "assets", "models", "warung")
SHOTS = os.path.join(ROOT, "docs", "screenshots")
BLEND = os.path.join(ROOT, "blender")
TMP = "/private/var/folders/qq/wxxfv6751kj1wd9pdf1z42m80000gn/T/opencode/warung_prev"
os.makedirs(TMP, exist_ok=True)

FPS = 30
PFX = "mixamorig:"

CHARS = {
    "m": dict(src="mh_m_ea.glb", keep_hair="Hair_short02", height_ref=1.75,
              shirt="#3f5d4f", trim="#e8e0cf", shorts="#24272e"),
    "f": dict(src="mh_f_ea.glb", keep_hair="Hair_ponytail01", height_ref=1.66,
              shirt="#c26e74", trim="#f1e7da", shorts="#2a3142"),
}

CLIPS = [
    ("idle", 72, True),
    ("walk", 30, True),
    ("order", 54, False),
    ("pay", 54, False),
]


def log(*a):
    print("[CUST]", *a)
    sys.stdout.flush()


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def n(name):
    return PFX + name


def mm(name):
    """PADEL-renamed bone -> Mixamo standard name."""
    return {"Spine01": "mixamorig:Spine1", "Spine02": "mixamorig:Spine2", "neck": "mixamorig:Neck"}.get(name, PFX + name)


# --------------------------------------------------------------------------- animation maths
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def qx(deg):
    return Quaternion(X, math.radians(deg))


def qy(deg):
    return Quaternion(Y, math.radians(deg))


def qz(deg):
    return Quaternion(Z, math.radians(deg))


ANIM_BONES_NO_PFX = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
                     "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
                     "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"]
ANIM_BONES = [n(b) for b in ANIM_BONES_NO_PFX]

NEUTRAL = dict(lean=0.0, side=0.0, twist=0.0, head_x=0.0, head_z=0.0, hip_dx=0.0, hip_dz=0.0,
               aL_up=(0.15, -0.04, -1.0), aL_fore=(0.08, -0.22, -1.0),
               aR_up=(-0.15, -0.04, -1.0), aR_fore=(-0.08, -0.22, -1.0),
               legL=0.0, kneeL=0.0, footL=0.0, legR=0.0, kneeR=0.0, footR=0.0)


def pose_quats(p, rd):
    """Return {bone: delta quaternion in armature-rest frame}."""
    Q = {}
    Q[n("Hips")] = qz(p["twist"]) @ qy(p["side"])
    Q[n("Spine")] = qx(p["lean"] * 0.32) @ qz(-p["twist"] * 0.40)
    Q[n("Spine1")] = qx(p["lean"] * 0.28) @ qz(-p["twist"] * 0.30)
    Q[n("Spine2")] = qx(p["lean"] * 0.22) @ qz(-p["twist"] * 0.30)
    Q[n("Neck")] = qx(p["head_x"] * 0.4) @ qz(p["head_z"] * 0.4)
    Q[n("Head")] = qx(p["head_x"] * 0.6) @ qz(p["head_z"] * 0.6)

    def arm(side, up, fo):
        U = n("LeftArm" if side == "L" else "RightArm")
        F = n("LeftForeArm" if side == "L" else "RightForeArm")
        Qu = rd[U].rotation_difference(Vector(up).normalized())
        Qt = rd[F].rotation_difference(Vector(fo).normalized())
        Q[U] = Qu
        Q[F] = Qu.inverted() @ Qt

    arm("L", p["aL_up"], p["aL_fore"])
    arm("R", p["aR_up"], p["aR_fore"])
    Q[n("LeftUpLeg")] = qx(p["legL"])
    Q[n("LeftLeg")] = qx(p["kneeL"])
    Q[n("LeftFoot")] = qx(p["footL"])
    Q[n("RightUpLeg")] = qx(p["legR"])
    Q[n("RightLeg")] = qx(p["kneeR"])
    Q[n("RightFoot")] = qx(p["footR"])
    return Q


def smooth(u):
    return u * u * (3.0 - 2.0 * u)


def mix_pose(a, b, u):
    out = {}
    for k in a:
        va, vb = a[k], b[k]
        if isinstance(va, tuple):
            v = Vector(va).lerp(Vector(vb), u)
            if v.length > 1e-6:
                v.normalize()
            out[k] = tuple(v)
        else:
            out[k] = va + (vb - va) * u
    return out


def key_pose(keys, t):
    if t <= keys[0][0]:
        return keys[0][1]
    for (t0, p0), (t1, p1) in zip(keys, keys[1:]):
        if t <= t1:
            u = smooth((t - t0) / (t1 - t0)) if t1 > t0 else 1.0
            return mix_pose(p0, p1, u)
    return keys[-1][1]


def with_(**kw):
    p = dict(NEUTRAL)
    p.update(kw)
    return p


# ---- clip pose functions (t in 0..1)
def idle_fn(t):
    ph = 2 * math.pi * t
    s = math.sin(ph)
    return with_(lean=2.0 + 1.2 * s, hip_dx=0.012 * s, hip_dz=-0.004 + 0.004 * math.cos(2 * ph),
                 head_z=5.0 * math.sin(ph + 0.9), head_x=1.5 + 1.0 * s,
                 aL_up=(0.15 + 0.02 * s, -0.04 - 0.025 * s, -1.0), aL_fore=(0.08, -0.22 - 0.03 * s, -1.0),
                 aR_up=(-0.15 - 0.02 * s, -0.04 - 0.025 * s, -1.0), aR_fore=(-0.08, -0.22 - 0.03 * s, -1.0),
                 kneeL=3.0, kneeR=3.0, footL=-3.0, footR=-3.0)


def walk_fn(t):
    ph = 2 * math.pi * t
    s = math.sin(ph)
    A = 27.0
    legL, legR = -A * s, A * s
    kneeL = 7.0 + 36.0 * max(0.0, math.sin(ph + 1.0))
    kneeR = 7.0 + 36.0 * max(0.0, math.sin(ph + 1.0 + math.pi))
    footL = -(legL + kneeL) * 0.85 + 5.0 * max(0.0, -s)
    footR = -(legR + kneeR) * 0.85 + 5.0 * max(0.0, s)
    return with_(lean=4.0 + 1.2 * math.sin(2 * ph), twist=7.0 * s, side=2.0 * math.cos(ph),
                 hip_dz=-0.034 + 0.022 * (0.5 + 0.5 * math.cos(2 * ph)),
                 head_x=-1.5, head_z=-2.0 * s,
                 legL=legL, kneeL=kneeL, footL=footL,
                 legR=legR, kneeR=kneeR, footR=footR,
                 aL_up=(0.15, 0.36 * s, -1.0), aL_fore=(0.09, 0.20 * s - 0.30, -1.0),
                 aR_up=(-0.15, -0.36 * s, -1.0), aR_fore=(-0.09, -0.20 * s - 0.30, -1.0))


ORDER_KEYS = [
    (0.00, with_()),
    (0.26, with_(lean=7.0, head_x=3.0, head_z=-6.0, hip_dx=-0.010,
                 aR_up=(-0.12, -0.95, -0.10), aR_fore=(-0.04, -0.99, 0.06),
                 aL_up=(0.17, 0.12, -1.0), aL_fore=(0.10, 0.02, -1.0),
                 kneeL=3.0, kneeR=3.0, footL=-3.0, footR=-3.0)),
    (0.50, with_(lean=8.0, head_x=0.0, head_z=-7.0, hip_dx=-0.012,
                 aR_up=(-0.10, -0.93, 0.03), aR_fore=(-0.03, -0.98, 0.15),
                 aL_up=(0.17, 0.14, -1.0), aL_fore=(0.10, 0.04, -1.0),
                 kneeL=4.0, kneeR=4.0, footL=-4.0, footR=-4.0)),
    (0.68, with_(lean=7.0, head_x=3.0, head_z=-6.0, hip_dx=-0.010,
                 aR_up=(-0.12, -0.95, -0.08), aR_fore=(-0.04, -0.99, 0.08),
                 aL_up=(0.17, 0.12, -1.0), aL_fore=(0.10, 0.02, -1.0),
                 kneeL=3.0, kneeR=3.0, footL=-3.0, footR=-3.0)),
    (1.00, with_()),
]

PAY_KEYS = [
    (0.00, with_()),
    (0.22, with_(lean=5.0, head_x=4.0, head_z=2.0,
                 aR_up=(-0.20, -0.72, -0.42), aR_fore=(-0.02, -0.95, -0.10),
                 aL_up=(0.17, -0.10, -1.0), aL_fore=(0.10, -0.30, -1.0),
                 kneeL=2.0, kneeR=2.0, footL=-2.0, footR=-2.0)),
    (0.46, with_(lean=6.0, head_x=7.0, head_z=3.0,
                 aR_up=(-0.18, -0.60, -0.62), aR_fore=(-0.10, -0.90, -0.30),
                 aL_up=(0.20, -0.55, -0.70), aL_fore=(0.10, -0.90, -0.35),
                 kneeL=3.0, kneeR=3.0, footL=-3.0, footR=-3.0)),
    (0.62, with_(lean=7.0, head_x=10.0, head_z=1.0,
                 aR_up=(-0.10, -0.50, -0.80), aR_fore=(-0.16, -0.80, -0.50),
                 aL_up=(0.10, -0.50, -0.80), aL_fore=(0.16, -0.80, -0.50),
                 kneeL=4.0, kneeR=4.0, footL=-4.0, footR=-4.0)),
    (0.80, with_(lean=7.0, head_x=9.0, head_z=0.0,
                 aR_up=(-0.10, -0.50, -0.80), aR_fore=(-0.16, -0.80, -0.50),
                 aL_up=(0.10, -0.50, -0.80), aL_fore=(0.16, -0.80, -0.50),
                 kneeL=4.0, kneeR=4.0, footL=-4.0, footR=-4.0)),
    (1.00, with_()),
]


def order_fn(t):
    return key_pose(ORDER_KEYS, t)


def pay_fn(t):
    return key_pose(PAY_KEYS, t)


CLIP_FN = {"idle": idle_fn, "walk": walk_fn, "order": order_fn, "pay": pay_fn}


# --------------------------------------------------------------------------- GLB patch
def patch_glb(path):
    data = open(path, "rb").read()
    magic, ver, total = struct.unpack("<III", data[:12])
    assert magic == 0x46546C67
    off = 12
    chunks = []
    while off < total:
        ln, ctype = struct.unpack("<II", data[off:off + 8])
        chunks.append((ctype, data[off + 8:off + 8 + ln]))
        off += 8 + ln
    j = json.loads(chunks[0][1].decode("utf-8"))
    for m in j.get("materials", []):
        nm = m.get("name", "")
        if nm in ("mh_hair", "mh_brow"):
            m["alphaMode"] = "MASK"
            m["alphaCutoff"] = 0.35
            m["doubleSided"] = True
        else:
            m["doubleSided"] = False
        if nm == "mh_hair":
            pbr = m.setdefault("pbrMetallicRoughness", {})
            pbr["baseColorFactor"] = [0.055, 0.036, 0.024, 1.0]   # tint greyscale hair cards dark brown-black
        if nm == "mh_brow":
            pbr = m.setdefault("pbrMetallicRoughness", {})
            pbr["baseColorFactor"] = [0.10, 0.07, 0.05, 1.0]
    jb = json.dumps(j, separators=(",", ":")).encode("utf-8")
    jb += b" " * ((4 - len(jb) % 4) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(jb) + sum(8 + len(c[1]) for c in chunks[1:]))
    out += struct.pack("<II", len(jb), 0x4E4F534A) + jb
    for ctype, payload in chunks[1:]:
        out += struct.pack("<II", len(payload), ctype) + payload
    open(path, "wb").write(out)


def set_action(rig, act):
    ad = rig.animation_data or rig.animation_data_create()
    ad.action = act
    try:
        if act is not None and hasattr(ad, "action_slot"):
            slots = getattr(act, "slots", None)
            if slots and len(slots):
                ad.action_slot = slots[0]
    except Exception as e:  # pragma: no cover
        log("action_slot", e)


# --------------------------------------------------------------------------- build one character
def build(key, cfg, preview=True):
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, cfg["src"]))
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    keep = {"Human", "Eyes", "Brows", cfg["keep_hair"], "KitShirt", "KitShorts", "KitShoes"}
    for o in list(bpy.data.objects):
        if o is rig or (o.type == "MESH" and o.name in keep):
            continue
        bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    log(key, "imported", sorted(o.name for o in meshes))

    # ---- cloth: single material `mh_cloth` + vertex colours (body colour + piping colour)
    cmat = bpy.data.materials.new("mh_cloth")
    cmat.use_nodes = True
    cbsdf = next(x for x in cmat.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
    cbsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
    cbsdf.inputs["Roughness"].default_value = 0.9
    cbsdf.inputs["Metallic"].default_value = 0.0
    cmat.use_backface_culling = True
    vc = cmat.node_tree.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    vc.location = (-360, 240)
    cmat.node_tree.links.new(vc.outputs["Color"], cbsdf.inputs["Base Color"])
    for oname, body_hex in (("KitShirt", cfg["shirt"]), ("KitShorts", cfg["shorts"])):
        ob = bpy.data.objects[oname]
        me = ob.data
        slot_names = [m.name if m else "" for m in me.materials]
        col_body = (*srgb(body_hex), 1.0)
        col_trim = (*srgb(cfg["trim"]), 1.0)
        ca = me.color_attributes.get("Col") or me.color_attributes.new("Col", "BYTE_COLOR", "CORNER")
        for p in me.polygons:
            c = col_trim if slot_names[p.material_index] == "mh_trim" else col_body
            for li in p.loop_indices:
                ca.data[li].color = c
        try:
            me.color_attributes.active_color = ca
            me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
        except Exception:
            pass
        me.materials.clear()
        me.materials.append(cmat)
        for p in me.polygons:
            p.material_index = 0
        me.update()

    # ---- keep materials: rename hair, cull flags
    for ob in meshes:
        for i, m in enumerate(ob.data.materials):
            if m and m.name.startswith("mh_hair_"):
                m.name = "mh_hair"
    for m in bpy.data.materials:
        if m.name in ("mh_brow", "mh_hair"):
            m.use_backface_culling = False
        elif m.name in ("mh_skin", "mh_eye", "mh_shoe", "mh_cloth"):
            m.use_backface_culling = True
    # purge unused meshes / materials / images (orphan mesh data kept the old hair materials alive)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    for im in list(bpy.data.images):
        if im.users == 0:
            bpy.data.images.remove(im)

    # ---- Mixamo bone names + vertex groups
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in rig.data.edit_bones:
        eb.name = mm(eb.name)
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in meshes:
        for vg in o.vertex_groups:
            old = vg.name
            base = old[len(PFX):] if old.startswith(PFX) else old   # edit-bone rename already updated them once
            new = mm(base)
            if new != old:
                vg.name = new
    log(key, "bones", len(rig.data.bones), [b.name for b in rig.data.bones[:4]])

    # ---- decimate (before animation; armature modifier stays last)
    ratios = {"Human": 0.40, "KitShirt": 0.42, "KitShorts": 0.45, "KitShoes": 0.42,
              "Eyes": 0.30, "Brows": 1.0, cfg["keep_hair"]: 0.48}
    for o in meshes:
        r = ratios.get(o.name, 0.45)
        if r >= 0.999:
            continue
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        mod = o.modifiers.new("dec", "DECIMATE")
        mod.ratio = r
        try:
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        except Exception:
            pass
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # decimation can push the shorts waistband through the shirt; flare the shirt waist band out a bit
    shirt = bpy.data.objects["KitShirt"]
    zlo, zhi = 0.50 * cfg["height_ref"], 0.655 * cfg["height_ref"]
    for v in shirt.data.vertices:
        if zlo <= v.co.z <= zhi:
            d = Vector((v.co.x, v.co.y - 0.012, 0.0))
            if d.length > 1e-4:
                v.co += d.normalized() * 0.016
    shirt.data.update()
    total = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        total += len(o.data.loop_triangles)
    log(key, "tris after decimate", total, {o.name: len(o.data.loop_triangles) for o in meshes})

    # height & material list
    zs = [v.co.z for v in bpy.data.objects["Human"].data.vertices]
    height = max(zs) + 0.022   # Human mesh lowest ring ~ankle (z=0.22); + shoe sole 0.022 -> 1.77 / 1.67
    mats = sorted({m.name for o in meshes for m in o.data.materials if m})
    imgs = sorted({nd.image.name for m in bpy.data.materials for nd in m.node_tree.nodes if nd.type == "TEX_IMAGE" and nd.image})

    # ---- animations
    rd = {b.name: (b.tail_local - b.head_local).normalized() for b in rig.data.bones}
    rest = {b.name: b.matrix_local.to_quaternion() for b in rig.data.bones}
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
    ad = rig.animation_data_create()
    actions = {}
    for name, length, loop in CLIPS:
        act = bpy.data.actions.new(name)
        set_action(rig, act)
        fn = CLIP_FN[name]
        step = 2
        frames = sorted(set(list(range(0, length + 1, step)) + [length]))
        prev = {}
        for f in frames:
            t = f / float(length)
            p = fn(t)
            Q = pose_quats(p, rd)
            for bn in ANIM_BONES:
                q = Q.get(bn, Quaternion())
                basis = rest[bn].inverted() @ q @ rest[bn]
                if bn in prev and prev[bn].dot(basis) < 0:
                    basis.negate()
                prev[bn] = basis.copy()
                pb = rig.pose.bones[bn]
                pb.rotation_quaternion = basis
                pb.keyframe_insert("rotation_quaternion", frame=f)
            hb = rig.pose.bones[n("Hips")]
            hb.location = rest[n("Hips")].inverted() @ Vector((p["hip_dx"], 0.0, p["hip_dz"]))
            hb.keyframe_insert("location", frame=f)
        act.use_fake_user = True
        actions[name] = act
        log(key, "action", name, "frames", length, "range", tuple(act.frame_range), "loop", loop)
    # reset pose + NLA stash (one track per clip)
    for pb in rig.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = (0, 0, 0)
    set_action(rig, None)
    for name, length, _ in CLIPS:
        tr = ad.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, actions[name])
        st.name = name
        try:
            if actions[name].slots:
                st.action_slot = actions[name].slots[0]
        except Exception as e:
            log("strip slot", e)
        st.action_frame_start = 0
        st.action_frame_end = length
        tr.mute = True
    bpy.context.scene.frame_set(0)
    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = 72

    # save .blend (before preview lights/cameras)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND, f"customer_{key}.blend"))
    log(key, "saved blend")
    # re-fetch references after save (dangling pointers otherwise keep the pose frozen)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    ad = rig.animation_data
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]

    # ---- pose grid renders
    grids = []
    if preview:
        # preview-only hair/brow tint (GLB gets baseColorFactor patched in patch_glb instead)
        tint_nodes = []
        for mm_name, hexc in (("mh_hair", "#3a2e25"),):
            mm_ = bpy.data.materials.get(mm_name)
            if not mm_:
                continue
            nt = mm_.node_tree
            bs = next(x for x in nt.nodes if x.type == "BSDF_PRINCIPLED")
            if bs.inputs["Base Color"].is_linked:
                src = bs.inputs["Base Color"].links[0].from_socket
                mix = nt.nodes.new("ShaderNodeMixRGB")
                mix.blend_type = "MULTIPLY"
                mix.inputs["Fac"].default_value = 1.0
                mix.inputs["Color2"].default_value = (*srgb(hexc), 1.0)
                nt.links.new(src, mix.inputs["Color1"])
                nt.links.new(mix.outputs["Color"], bs.inputs["Base Color"])
                tint_nodes.append((nt, mix, src, bs))
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 10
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
        # simple floor disc for grounding shadow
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

        set_action(rig, None)
        for name, length, _ in CLIPS:
            for tr in ad.nla_tracks:
                tr.mute = (tr.name != name)
            if name == "walk":
                fr = [0, 8, 15, 23]
            elif name == "idle":
                fr = [0, 18, 36, 54]
            else:
                fr = [0, 14, 30, 40]
            paths = []
            for i, f in enumerate(fr):
                scene.frame_set(f)
                bpy.context.view_layer.update()
                p = os.path.join(TMP, f"{key}_{name}_{i}.jpg")
                scene.render.filepath = p
                bpy.ops.render.render(write_still=True)
                paths.append(p)
            out = os.path.join(SHOTS, f"warung_customer_{key}_{name}.jpg")
            subprocess.run(["python3", os.path.join(HERE, "compose_grid.py"), out, "4"] + paths, check=True)
            grids.append(out)
        for tr in ad.nla_tracks:
            tr.mute = True
        # remove preview-only tint nodes so the exporter sees the original texture chain
        for nt, mix, src, bs in tint_nodes:
            nt.links.new(src, bs.inputs["Base Color"])
            nt.nodes.remove(mix)

    # ---- export GLB (NLA tracks -> one animation per track)
    for tr in ad.nla_tracks:
        tr.mute = False
    set_action(rig, None)
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    glb = os.path.join(OUT, f"customer_{key}.glb")
    os.makedirs(OUT, exist_ok=True)
    kw = dict(filepath=glb, export_format="GLB", use_selection=True, export_apply=False,
              export_yup=True, export_texcoords=True, export_normals=True, export_tangents=False,
              export_materials="EXPORT", export_image_format="AUTO",
              export_animations=True, export_animation_mode="NLA_TRACKS",
              export_force_sampling=True, export_frame_range=False,
              export_skins=True, export_morph=False, export_def_bones=False,
              export_vertex_color="ACTIVE", export_all_vertex_colors=False,
              export_cameras=False, export_lights=False, export_extras=False,
              export_draco_mesh_compression_enable=False)
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError as e:
        log("export retry", e)
        for k in ("export_force_sampling", "export_frame_range", "export_all_vertex_colors", "export_def_bones", "export_morph"):
            kw.pop(k, None)
        bpy.ops.export_scene.gltf(**kw)
    patch_glb(glb)
    log(key, "EXPORTED", glb, round(os.path.getsize(glb) / 1024), "KB", "time", round(time.time() - t0, 1), "s")
    return dict(id=key, file=f"customer_{key}.glb", animations=[c[0] for c in CLIPS],
                height_m=round(height, 2), tris=total, materials=mats, textures=imgs, grids=grids,
                durations={c[0]: round(c[1] / FPS, 2) for c in CLIPS})


def main():
    rows = []
    for key in ("m", "f"):
        rows.append(build(key, CHARS[key], preview=False))   # pose grids: render_customers.py
    manifest = {
        "characters": [
            {"file": r["file"], "animations": r["animations"], "height_m": r["height_m"], "forward": "+Z"}
            for r in rows
        ]
    }
    with open(os.path.join(OUT, "customers.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    with open("/tmp/warung/customers_report.json", "w") as f:
        json.dump(rows, f, indent=2)
    for r in rows:
        log("SUMMARY", json.dumps({k: r[k] for k in ("id", "file", "tris", "materials", "textures", "durations", "height_m")}))


if __name__ == "__main__":
    main()
