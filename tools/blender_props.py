"""Custom props for the Blender scripts: import each prop GLB listed in a Napfold plan, at its place, turn and size.

    from blender_props import add_props
    add_props("pack/my-house.plan.json")      # after the house GLB is imported

The plan's props carry at [x, y], rot (degrees, counter-clockwise), size {w, d, h} (metres; any may be missing, the
model keeps its shape and fits inside what is given), z (the floor it stands on, written by the page's exports) and
file (the GLB, relative to the plan file). Plan metres are Blender metres: plan x, y, z = Blender x, y, z.
A prop already in the house GLB (an object named Prop_<id>_...) is left alone, so the page's own GLB export and the
Blender pack both work. Models that come in without textures get a plain material so they still read in a render.
"""
import json
import math
import os
import re

import bpy
from mathutils import Vector

PLAIN = [  # name words -> (base colour sRGB hex, roughness, metallic)
    (("car", "van", "truck", "suv", "jeep", "vehicle", "bike", "motorbike"), ("#2c3e57", 0.25, 0.7)),
    (("statue", "sculpture", "bust", "fountain", "stone", "urn"), ("#bdb7ab", 0.8, 0.0)),
    (("couch", "sofa", "armchair", "chair", "cushion", "bed"), ("#7d8a72", 0.9, 0.0)),
    (("table", "desk", "shelf", "cabinet", "bench", "wood"), ("#8a6242", 0.6, 0.0)),
    (("plant", "tree", "shrub", "pot", "planter"), ("#4f7a2c", 0.7, 0.0)),
]


def prop_name(p):
    nm = re.sub(r"^_|_$", "", re.sub(r"[^A-Za-z0-9]+", "_", str(p.get("name") or "prop")))[:40] or "prop"
    return f"Prop_{p['id']}_{nm}"


def _lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def _textured(mat):
    return bool(mat and mat.node_tree and any(n.type == "TEX_IMAGE" and n.image for n in mat.node_tree.nodes))


def _plain_for(p):
    words = set(re.findall(r"[a-z]+", f"{p.get('name', '')} {(p.get('src') or {}).get('prompt', '')}".lower()))
    col, rough, metal = next((v for keys, v in PLAIN if words & set(keys)), ("#b9b2a6", 0.85, 0.0))
    m = bpy.data.materials.new(f"Prop_{p['id']}_Plain")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*_lin(col), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m


def fit_scale(dims, size):
    """dims = Blender bounding box (x width, y depth, z height); same rule as src/propsplan.js fitScale"""
    r = [size[k] / max(dims[i], 1e-6) for k, i in (("w", 0), ("d", 1), ("h", 2)) if (size or {}).get(k, 0) > 0]
    return min(r) if r else 1.0


def add_props(plan_path, collection=None):
    """Import the plan's prop GLBs. Returns the list of empties made (one per prop, named like the page's objects)."""
    plan = json.load(open(plan_path, encoding="utf-8"))
    here = os.path.dirname(os.path.abspath(plan_path))
    scene = bpy.context.scene
    coll = collection or scene.collection
    made = []
    for p in plan.get("props") or []:
        name = prop_name(p)
        if any(o.name.startswith(name) for o in bpy.data.objects):
            print("PROP in house GLB already:", name)
            continue
        f = os.path.join(here, p.get("file") or f"props/{p['id']}.glb")
        if not os.path.exists(f):
            print("PROP missing file, skipped:", name, f)
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f)
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == "MESH"]
        if not meshes:
            print("PROP has no mesh, skipped:", name)
            continue
        bpy.context.view_layer.update()
        pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
        lo = Vector((min(v.x for v in pts), min(v.y for v in pts), min(v.z for v in pts)))
        hi = Vector((max(v.x for v in pts), max(v.y for v in pts), max(v.z for v in pts)))
        dims, foot = hi - lo, Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
        root = bpy.data.objects.new(name, None)
        coll.objects.link(root)
        for o in new:
            if o.parent is None or o.parent not in new:
                mw = o.matrix_world.copy()
                o.parent = root
                o.matrix_parent_inverse.identity()
                o.matrix_world = mw
                o.location -= foot                     # bottom centre of the model at the prop's origin
        s = fit_scale(dims, p.get("size") or {})
        root.scale = (s, s, s)
        root.rotation_euler = (0, 0, math.radians(p.get("rot") or 0))
        root.location = (p["at"][0], p["at"][1], p.get("z", 0.0))
        plain = None
        for i, o in enumerate(meshes):
            o.name = f"{name}_{i}"
            mats = [sl.material for sl in o.material_slots]
            if not any(_textured(m) for m in mats):
                plain = plain or _plain_for(p)
                o.data.materials.clear()
                o.data.materials.append(plain)
            else:
                for m in mats:
                    if m and not m.name.startswith("Prop_"):
                        m.name = f"Prop_{p['id']}_{m.name}"
            if hasattr(o.data, "shade_auto_smooth"):
                o.data.shade_auto_smooth()
        bpy.context.view_layer.update()
        print(f"PROP {name}: {len(meshes)} meshes, {'plain' if plain else 'textured'}, scale {s:.3f}, "
              f"size {dims.x * s:.2f} x {dims.y * s:.2f} x {dims.z * s:.2f} m at {tuple(round(v, 2) for v in root.location)}")
        made.append(root)
    return made
