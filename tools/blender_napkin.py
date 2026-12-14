"""Photoreal Blender render of the napkin building for the landing page: one still and an 8 s camera move.

    blender -b --factory-startup --python tools/blender_napkin.py -- out/napkin-building/house-full.glb
        [--still napfold/blender.jpg] [--anim out/napkin-building/frames/] [--engine CYCLES|EEVEE]
        [--samples 128] [--res 1920x1080] [--frames 1-192] [--test] [--plan my-house.plan.json]

Builds its own scene from the GLB (tools/export-glb.mjs), so the user's own .blend files are never touched.
Materials are matched by the names the app exports (Wall_Render, Glass, Paving...), lettering is redone as real
text, the sun is golden hour from the front left, and every storey gets a warm ceiling light so the windows glow.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

A = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
opt = lambda k, d=None: A[A.index(k) + 1] if k in A else d
GLB = A[0]
STILL, ANIM = opt("--still"), opt("--anim")
ENGINE = opt("--engine", "CYCLES")
SAMPLES = int(opt("--samples", "128"))
RES = [int(v) for v in opt("--res", "1920x1080").split("x")]
FRAMES = [int(v) for v in opt("--frames", "1-192").split("-")]
TEST = "--test" in A

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=GLB)
meshes = [o for o in scene.objects if o.type == "MESH"]
for o in meshes:
    o.data.shade_auto_smooth() if hasattr(o.data, "shade_auto_smooth") else None
# custom props (the page's Blender pack: plan + props/*.glb): placed, turned, sized from the plan; kept out of `meshes`
if opt("--plan"):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from blender_props import add_props
    add_props(opt("--plan"))


# ------------------------------------------------------------------ materials
def nodes(mat):
    mat.use_nodes = True
    nt = mat.node_tree
    return nt, next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")


def setin(bsdf, **kw):
    names = {"base": "Base Color", "rough": "Roughness", "metal": "Metallic", "trans": "Transmission Weight", "ior": "IOR",
             "alpha": "Alpha", "coat": "Coat Weight", "sheen": "Sheen Weight", "sss": "Subsurface Weight", "spec": "Specular IOR Level"}
    for k, v in kw.items():
        s = bsdf.inputs.get(names[k])
        if s is not None:
            s.default_value = v


def noise_color(nt, bsdf, c1, c2, scale=8.0, detail=6.0, bump=0.0, bscale=None, rough=None):
    """mix two colours by a noise texture, optional bump from finer noise"""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = scale; nz.inputs["Detail"].default_value = detail
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*c1, 1); ramp.color_ramp.elements[1].color = (*c2, 1)
    ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[1].position = 0.65
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    if bump:
        nz2 = nt.nodes.new("ShaderNodeTexNoise"); nz2.inputs["Scale"].default_value = bscale or scale * 20; nz2.inputs["Detail"].default_value = 8
        nt.links.new(tc.outputs["Object"], nz2.inputs["Vector"])
        b = nt.nodes.new("ShaderNodeBump"); b.inputs["Strength"].default_value = bump
        nt.links.new(nz2.outputs["Fac"], b.inputs["Height"]); nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])
    if rough is not None:
        setin(bsdf, rough=rough)
    return tc


def bricks(nt, bsdf, c1, c2, mortar, scale, w=0.5, h=0.25, bump=0.3):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.inputs["Color1"].default_value = (*c1, 1); br.inputs["Color2"].default_value = (*c2, 1); br.inputs["Mortar"].default_value = (*mortar, 1)
    br.inputs["Scale"].default_value = scale; br.inputs["Mortar Size"].default_value = 0.015
    br.inputs["Brick Width"].default_value = w; br.inputs["Row Height"].default_value = h
    nt.links.new(tc.outputs["Object"], br.inputs["Vector"])
    nt.links.new(br.outputs["Color"], bsdf.inputs["Base Color"])
    b = nt.nodes.new("ShaderNodeBump"); b.inputs["Strength"].default_value = bump; b.invert = True
    nt.links.new(br.outputs["Fac"], b.inputs["Height"]); nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])


def wood(nt, bsdf, c1, c2, scale=3.0):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 1, 14)
    wv = nt.nodes.new("ShaderNodeTexWave"); wv.inputs["Scale"].default_value = scale; wv.inputs["Distortion"].default_value = 6; wv.inputs["Detail"].default_value = 4
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].color = (*c1, 1); ramp.color_ramp.elements[1].color = (*c2, 1)
    nt.links.new(wv.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])


def srgb(h):
    """#rrggbb to linear"""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


for m in list(bpy.data.materials):
    if not m.node_tree:
        continue
    nt, b = nodes(m)
    n = m.name.split(".")[0]
    setin(b, alpha=1.0)
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "DITHERED"
    if n in ("Wall_Render", "Wall_Plaster"):
        noise_color(nt, b, srgb("#cbc1b0"), srgb("#bfb4a2"), scale=1.5, bump=0.06, bscale=60, rough=0.88)
    elif n in ("Glass", "Glasss", "Rail_Glass"):
        setin(b, base=(*srgb("#c9dbe6"), 1), rough=0.015, trans=1.0, ior=1.5, metal=0.0)
        if hasattr(m, "use_raytrace_refraction"):
            m.use_raytrace_refraction = True
    elif n == "Metal_Corrugated":
        setin(b, base=(*srgb("#9aa2ab"), 1), metal=1.0, rough=0.32)
    elif n in ("Metal_Dark", "Plinth_Dark"):
        setin(b, base=(*srgb("#2a2d31"), 1), metal=0.8, rough=0.38)
    elif n in ("Metal_White", "Metal_Handle", "Frame_White"):
        setin(b, metal=0.6 if n != "Frame_White" else 0.1, rough=0.3)
    elif n == "Copper":
        setin(b, base=(*srgb("#b8734a"), 1), metal=1.0, rough=0.35)
    elif n == "Paving":
        bricks(nt, b, srgb("#a8a196"), srgb("#9b958b"), srgb("#77736c"), scale=1.6, w=0.6, h=0.3, bump=0.25); setin(b, rough=0.85)
    elif n == "Tarmac":
        noise_color(nt, b, srgb("#2b2d30"), srgb("#3b3d40"), scale=40, bump=0.15, bscale=400, rough=0.92)
    elif n in ("Concrete", "Curb", "Stone_Sill"):
        noise_color(nt, b, srgb("#9f9a92"), srgb("#8a857e"), scale=3, bump=0.05, bscale=90, rough=0.9)
    elif n == "Turf":
        noise_color(nt, b, srgb("#4f7a2c"), srgb("#3c6122"), scale=6, bump=0.4, bscale=300, rough=0.95)
    elif n == "Plant_Leaves":
        noise_color(nt, b, srgb("#3d6b25"), srgb("#5c8a33"), scale=4, rough=0.6); setin(b, sss=0.15)
    elif n == "Canvas_Blue":
        setin(b, base=(*srgb("#1f4fd8"), 1), rough=0.8, sheen=0.4)
    elif n in ("Deck_Timber", "Wood_Teak", "Wood_Oak", "Wood_Walnut", "Stair_Oak"):
        base = {"Deck_Timber": ("#8a6242", "#6e4b31"), "Wood_Teak": ("#7a5233", "#5e3d24"), "Wood_Oak": ("#b48a5c", "#9a7148"),
                "Wood_Walnut": ("#5a3b26", "#43291a"), "Stair_Oak": ("#b48a5c", "#9a7148")}[n]
        wood(nt, b, srgb(base[0]), srgb(base[1])); setin(b, rough=0.6)
    elif n == "Roof_Membrane":
        noise_color(nt, b, srgb("#3a3d42"), srgb("#2f3236"), scale=10, rough=0.85)
    elif n == "Sign_Board":
        setin(b, base=(*srgb("#14213d"), 1), metal=0.3, rough=0.35)
    elif n == "Door_Front":
        setin(b, base=(*srgb("#26303b"), 1), rough=0.3, coat=0.5)

# ------------------------------------------------------------------ lettering: the app paints it in a texture; here it is real text
paint = bpy.data.materials.new("Letters"); nt, b = nodes(paint); setin(b, base=(0.95, 0.93, 0.88, 1), rough=0.4)
b.inputs["Emission Color"].default_value = (1.0, 0.85, 0.6, 1); b.inputs["Emission Strength"].default_value = 1.2
for o in [o for o in meshes if o.name.startswith("Sign_")]:
    side, text = o.name.split("_")[1], o.name.split("_")[2].split(".")[0]
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
    c = (lo + hi) / 2
    bpy.ops.object.text_add()
    t = bpy.context.object; t.data.body = text; t.data.align_x = "CENTER"; t.data.align_y = "CENTER"
    t.data.size = (hi.z - lo.z) * 0.78; t.data.extrude = 0.008; t.data.space_character = 1.15
    t.data.materials.append(paint)
    if side == "bottom":
        t.location = (c.x, lo.y - 0.01, c.z); t.rotation_euler = (math.radians(90), 0, 0)
    elif side == "right":
        t.location = (hi.x + 0.01, c.y, c.z); t.rotation_euler = (math.radians(90), 0, math.radians(90))

# ------------------------------------------------------------------ the bounds, and Miami round it
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)])
walls = next(o for o in meshes if o.name == "Walls")
wp = [walls.matrix_world @ Vector(c) for c in walls.bound_box]
blo = Vector([min(p[i] for p in wp) for i in range(3)]); bhi = Vector([max(p[i] for p in wp) for i in range(3)])
mid = (blo + bhi) / 2
GZ = -0.3


def plane(name, x0, y0, x1, y1, z, mat):
    bpy.ops.mesh.primitive_plane_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, z))
    p = bpy.context.object; p.name = name; p.scale = (x1 - x0, y1 - y0, 1)
    p.data.materials.append(bpy.data.materials[mat] if isinstance(mat, str) else mat)
    return p


# ---- Miami waterfront: promenade and seawall in front, the bay beyond, palms, a hazy tower skyline behind
import bmesh
import random
random.seed(7)
grass = bpy.data.materials.new("Park"); nt, b = nodes(grass)
noise_color(nt, b, srgb("#6f8a3a"), srgb("#3f5c24"), scale=0.12, detail=10, bump=0.5, bscale=220, rough=0.95)
sand = bpy.data.materials.new("Promenade"); nt, b = nodes(sand)
bricks(nt, b, srgb("#d8cdb8"), srgb("#cbbfa8"), srgb("#a99f8c"), scale=0.9, w=0.5, h=0.5, bump=0.2); setin(b, rough=0.8)
water = bpy.data.materials.new("Bay"); nt, b = nodes(water)
setin(b, base=(*srgb("#0b4652"), 1), rough=0.06, ior=1.33)
tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 2.2, 1)
nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 2.2; nz.inputs["Detail"].default_value = 12; nz.inputs["Roughness"].default_value = 0.6
bm_ = nt.nodes.new("ShaderNodeBump"); bm_.inputs["Strength"].default_value = 0.4; bm_.inputs["Distance"].default_value = 0.05
nt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
nt.links.new(nz.outputs["Fac"], bm_.inputs["Height"]); nt.links.new(bm_.outputs["Normal"], b.inputs["Normal"])
# a little colour in the shallows: lighter turquoise near the wall
road_y = lo.y - 0.05
PROM, WALL = road_y - 5.0, road_y - 5.6
plane("Promenade", -120, PROM, 140, road_y, GZ - 0.02, sand)
bpy.ops.mesh.primitive_cube_add(size=1, location=(10, (PROM + WALL) / 2, GZ - 0.9)); sw = bpy.context.object; sw.name = "Seawall"
sw.scale = (260, PROM - WALL, 1.8); sw.data.materials.append(bpy.data.materials["Concrete"])
rail = bpy.data.materials["Metal_White"]
for k in range(-60, 70):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.035, depth=1.0, vertices=8, location=(k * 2.0, PROM - 0.3, GZ + 0.5)); bpy.context.object.data.materials.append(rail)
bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=260, vertices=8, location=(10, PROM - 0.3, GZ + 1.0), rotation=(0, math.radians(90), 0)); bpy.context.object.data.materials.append(rail)
plane("Bay", -3000, -3000, 3000, WALL, GZ - 1.35, water)
plane("Land", -3000, road_y, 3000, 3000, GZ - 0.06, grass)
for (x0, y0, x1, y1) in ((-120, lo.y, lo.x, 60), (hi.x, lo.y, 140, 60), (lo.x, 15.06, hi.x, 60)):
    plane("Lawn", x0, y0, x1, y1, GZ - 0.03, grass)
plane("Lawn", 15.06, lo.y, hi.x, 1.4, GZ - 0.03, grass); plane("Lawn", 15.06, 5.4, hi.x, 15.06, GZ - 0.03, grass)
# benches on the promenade
for x in (-14, -2, 22, 34):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, PROM + 0.9, GZ + 0.45)); bn = bpy.context.object; bn.scale = (1.8, 0.45, 0.08); bn.data.materials.append(bpy.data.materials["Wood_Teak"])
    for dx in (-0.8, 0.8):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x + dx, PROM + 0.9, GZ + 0.2)); l_ = bpy.context.object; l_.scale = (0.06, 0.4, 0.45); l_.data.materials.append(bpy.data.materials["Metal_Dark"])

# ---- palms: one mesh built here (curved ringed trunk, drooping fronds of leaflets), linked copies everywhere
frond = bpy.data.materials.new("Frond"); nt, fb = nodes(frond)
noise_color(nt, fb, srgb("#3f6b23"), srgb("#6b8f2f"), scale=1.2, rough=0.55)
mix = nt.nodes.new("ShaderNodeMixShader"); tl = nt.nodes.new("ShaderNodeBsdfTranslucent"); tl.inputs["Color"].default_value = (*srgb("#8fb342"), 1)
outn = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"); mix.inputs["Fac"].default_value = 0.25
nt.links.new(fb.outputs[0], mix.inputs[1]); nt.links.new(tl.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], outn.inputs["Surface"])
trunkm = bpy.data.materials.new("PalmTrunk"); nt, b = nodes(trunkm)
tc = nt.nodes.new("ShaderNodeTexCoord"); wv = nt.nodes.new("ShaderNodeTexWave"); wv.wave_type = "BANDS"; wv.bands_direction = "Z"; wv.inputs["Scale"].default_value = 18
nt.links.new(tc.outputs["Object"], wv.inputs["Vector"])
ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].color = (*srgb("#6e5f4c"), 1); ramp.color_ramp.elements[1].color = (*srgb("#9c8b72"), 1)
nt.links.new(wv.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.6; nt.links.new(wv.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
setin(b, rough=0.9)


def palm_mesh(H=9.0, lean=0.9):
    me = bpy.data.meshes.new("Palm"); bm = bmesh.new()
    # trunk: rings along a gentle curve, tapering
    rings, segs = 26, 12
    path = [Vector((lean * (t / rings) ** 2, 0, H * t / rings)) for t in range(rings + 1)]
    prev = None
    for i, c in enumerate(path):
        r = 0.26 * (1 - 0.35 * i / rings) * (1.25 if i < 2 else 1.0) * (1.06 if i % 2 else 1.0)
        ring = [bm.verts.new(c + Vector((math.cos(a) * r, math.sin(a) * r, 0))) for a in [2 * math.pi * k / segs for k in range(segs)]]
        if prev:
            for k in range(segs):
                bm.faces.new((prev[k], prev[(k + 1) % segs], ring[(k + 1) % segs], ring[k])).material_index = 0
        prev = ring
    top = path[-1] + Vector((0, 0, 0.15))
    # fronds: a drooping rib with leaflets either side
    for f in range(20):
        az = 2 * math.pi * f / 20 + random.random() * 0.3
        up = 0.55 - (f % 3) * 0.35 - random.random() * 0.2          # some up, some level, some hanging
        L = 3.6 + random.random() * 0.8
        d = Vector((math.cos(az), math.sin(az), 0)); side = Vector((-d.y, d.x, 0))
        n = 28
        for i in range(1, n):
            t = i / n
            p = top + d * (L * t) + Vector((0, 0, L * (up * t - 0.75 * t * t)))
            ln = 0.95 * math.sin(math.pi * min(1, t * 1.1)) + 0.08
            for s in (-1, 1):
                tip = p + side * s * ln + d * 0.25 + Vector((0, 0, -0.35 * ln))
                w = d * 0.06
                bm.faces.new((bm.verts.new(p - w), bm.verts.new(p + w), bm.verts.new(tip + w * 0.3), bm.verts.new(tip - w * 0.3))).material_index = 1
    # a few coconuts
    for k in range(4):
        a = k * 1.6
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.13, matrix=__import__("mathutils").Matrix.Translation(top + Vector((math.cos(a) * 0.25, math.sin(a) * 0.25, -0.25))))
    bm.to_mesh(me); bm.free()
    me.materials.append(trunkm); me.materials.append(frond)
    return me


palms = [palm_mesh(9 + k * 1.5, 0.6 + k * 0.4) for k in range(3)]


def palm(x, y, s=1.0):
    o = bpy.data.objects.new("Palm", random.choice(palms)); scene.collection.objects.link(o)
    o.location = (x, y, GZ); o.rotation_euler.z = random.random() * 6.28; o.scale = (s, s, s)


for k in range(-12, 15):
    x = k * 8.0 + random.random()
    if -4 < x < 17:
        continue          # keep the view of the shopfront clear
    palm(x, PROM + 1.6, 0.85 + random.random() * 0.3)
for x in (-3.5, 15.5):
    palm(x, PROM + 1.6, 1.05)
for (x, y) in [(-3.0, 2), (-3.2, 14), (16, 14), (-10, 15), (24, 18), (8, 24)]:
    palm(x, y, 0.9 + random.random() * 0.35)
for k in range(6):
    x, y = -40 + random.random() * 90, 12 + random.random() * 6
    palm(x, y, 0.8 + random.random() * 0.5)

# ---- skyline: hazy towers inland behind the building, glass with floor bands
def condo(name, glass_hex, band_hex, band=0.3):
    """white slab edges between dark glass, one band per 3.2 m storey, plus vertical mullions"""
    m = bpy.data.materials.new(name); nt, b = nodes(m)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    wv = nt.nodes.new("ShaderNodeTexWave"); wv.wave_type = "BANDS"; wv.bands_direction = "Z"; wv.wave_profile = "SAW"; wv.inputs["Scale"].default_value = 0.0497
    nt.links.new(tc.outputs["Object"], wv.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.color_ramp.interpolation = "CONSTANT"
    ramp.color_ramp.elements[0].color = (*srgb(band_hex), 1); ramp.color_ramp.elements[1].position = band; ramp.color_ramp.elements[1].color = (*srgb(glass_hex), 1)
    nt.links.new(wv.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    r2 = nt.nodes.new("ShaderNodeValToRGB"); r2.color_ramp.interpolation = "CONSTANT"
    r2.color_ramp.elements[0].color = (0.7, 0.7, 0.7, 1); r2.color_ramp.elements[1].position = band; r2.color_ramp.elements[1].color = (0.06, 0.06, 0.06, 1)
    nt.links.new(wv.outputs["Fac"], r2.inputs["Fac"]); nt.links.new(r2.outputs["Color"], b.inputs["Roughness"])
    setin(b, metal=0.0, spec=0.8)
    return m


tower = condo("Tower", "#2c4656", "#f1efe9", 0.28)
whitet = condo("TowerWhite", "#5d7a8c", "#f4f2ec", 0.45)
random.seed(3)
for k in range(28):
    x = -330 + k * 26 + random.random() * 12; y = 260 + random.random() * 260
    h = 30 + random.random() * 90 * (1 - abs(x - 10) / 420); w = 18 + random.random() * 20
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, GZ + h / 2)); t = bpy.context.object; t.name = "Tower"; t.scale = (w, w * (0.7 + random.random() * 0.6), h)
    bpy.ops.object.transform_apply(scale=True)
    t.data.materials.append(random.choice((tower, whitet, whitet)))
# the neighbourhood: a street behind the site, then low-rise blocks on a grid, so the land reads as town, not a lawn
plane("Back_street", -300, 22, 300, 32, GZ - 0.02, "Tarmac")
plane("Back_walk", -300, 19, 300, 22, GZ - 0.01, sand)
random.seed(11)
for gx in range(-6, 8):
    for gy in range(0, 4):
        if random.random() < 0.18:
            continue
        x = gx * 26 + 6 + random.random() * 4; y = 46 + gy * 30 + random.random() * 4
        w, d = 14 + random.random() * 8, 14 + random.random() * 8
        h = 3.2 * random.randint(2, 5) + 0.6
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, GZ + h / 2)); t = bpy.context.object; t.name = "Block"; t.scale = (w, d, h)
        bpy.ops.object.transform_apply(scale=True)
        t.data.materials.append(random.choice((tower, whitet, whitet, whitet)))
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, GZ + h + 0.3)); c_ = bpy.context.object; c_.scale = (w + 0.4, d + 0.4, 0.6)
        c_.data.materials.append(bpy.data.materials["Wall_Render"])
    for gy in range(0, 4):
        palm(gx * 26 + 19, 42 + gy * 30, 0.9 + random.random() * 0.4)

# haze: a thin volume over everything so the far towers and water fade into the sky
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 60)); hz = bpy.context.object; hz.name = "Haze"; hz.scale = (1400, 1400, 120)
hm = bpy.data.materials.new("Haze"); hm.use_nodes = True; nt = hm.node_tree
for n in list(nt.nodes):
    if n.type == "BSDF_PRINCIPLED":
        nt.nodes.remove(n)
vs = nt.nodes.new("ShaderNodeVolumePrincipled"); vs.inputs["Density"].default_value = 0.00045; vs.inputs["Color"].default_value = (*srgb("#cfe0f2"), 1)
nt.links.new(vs.outputs[0], next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL").inputs["Volume"]); hz.data.materials.append(hm)

# ------------------------------------------------------------------ light: golden hour from the front left, sky, warm interiors
world = bpy.data.worlds.new("Sky"); scene.world = world; world.use_nodes = True
nt = world.node_tree; bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
sky = nt.nodes.new("ShaderNodeTexSky")
types = [i.identifier for i in sky.bl_rna.properties["sky_type"].enum_items]
for want in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING"):
    if want in types:
        sky.sky_type = want; break
SUN_EL, SUN_AZ = 17.0, -158.0   # degrees; azimuth measured like Blender's sky (0 = +Y), the sun sits front-left
for attr, val in (("sun_elevation", math.radians(SUN_EL)), ("sun_rotation", math.radians(SUN_AZ)), ("sun_disc", True), ("altitude", 30.0)):
    if hasattr(sky, attr):
        setattr(sky, attr, val)
nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.22
bpy.ops.object.light_add(type="SUN"); sun = bpy.context.object; sun.name = "Sun"
sun.data.energy = 3.6; sun.data.angle = math.radians(0.8); sun.data.color = (1.0, 0.82, 0.62)
d = Vector((math.sin(math.radians(SUN_AZ)) * math.cos(math.radians(SUN_EL)), math.cos(math.radians(SUN_AZ)) * math.cos(math.radians(SUN_EL)), math.sin(math.radians(SUN_EL))))
sun.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
# one warm ceiling light per storey (slab tops from the Floor objects)
levels = sorted({round((o.matrix_world @ Vector(o.bound_box[1]))[2], 1) for o in meshes if o.name.startswith("Floor")})
tops = [z for z in levels if 0 <= z < bhi.z - 1] or [0.0]
for z in sorted(set(round(z / 3.2) * 3.2 for z in tops)) or [0.0]:
    bpy.ops.object.light_add(type="AREA", location=(mid.x, mid.y, z + 2.9))
    L = bpy.context.object; L.data.shape = "RECTANGLE"; L.data.size = (bhi.x - blo.x) - 1.2; L.data.size_y = (bhi.y - blo.y) - 1.2
    L.data.energy = 900; L.data.color = (1.0, 0.72, 0.45)

# ------------------------------------------------------------------ camera: low drone from the front right, a slow quarter-arc and push in
target = Vector((mid.x + 0.5, mid.y - 3.0, 7.5))
cam_data = bpy.data.cameras.new("Cam"); cam = bpy.data.objects.new("Camera", cam_data); scene.collection.objects.link(cam); scene.camera = cam
cam_data.lens = 42; cam_data.sensor_width = 36
cam_data.dof.use_dof = True; cam_data.dof.aperture_fstop = 8.0
tgt = bpy.data.objects.new("Target", None); tgt.location = target; scene.collection.objects.link(tgt)
cam_data.dof.focus_object = tgt
con = cam.constraints.new("TRACK_TO"); con.target = tgt; con.track_axis = "TRACK_NEGATIVE_Z"; con.up_axis = "UP_Y"
F0, F1 = FRAMES
scene.frame_start, scene.frame_end = F0, F1
scene.render.fps = 24


def cam_at(u):
    """u 0..1 along the move: a slow arc round the front right corner, drifting in and down a little"""
    e = u * u * (3 - 2 * u)
    ang = math.radians(4 + 26 * e)     # 0 = straight in front (-Y) out over the bay, positive = round to the right (ramp side)
    r = 72 - 10 * e
    return Vector((target.x + math.sin(ang) * r, target.y - math.cos(ang) * r, 25.0 - 4.0 * e))


for k in range(9):
    u = k / 8
    cam.location = cam_at(u)
    cam.keyframe_insert("location", frame=round(F0 + u * (F1 - F0)))
for fc in (cam.animation_data.action.fcurves if hasattr(cam.animation_data.action, "fcurves") else []):
    for kp in fc.keyframe_points:
        kp.interpolation = "BEZIER"
STILL_U = 0.55

# ------------------------------------------------------------------ --walk: a walkthrough film of the napkin building
# Seven shots cut together: the approach from the street, in through the cafe, the lobby and stairs, a first-floor
# office out to its balcony, the top-floor meeting room, the roof terrace, and a slow aerial pull-back. The camera
# walks at eye height (1.6 m); doors are left out so every doorway is open. Plan coordinates: x across, y back from
# the street (the front wall is y = 0), storeys 3.5 m apart. Render: --anim <folder> [--step 2 for a quick preview].
WALK = "--walk" in A
if WALK:
    FPS, EYE, FH = 24, 1.6, 3.5
    ROOF = round((bhi.z - 0.9) / FH) * FH + 0.35          # the deck on the flat roof
    V = lambda x, y, z: Vector((blo.x + 0.3 + x, blo.y + 0.3 + y, z))   # plan x, y (inside face of the walls at 0, 0)
    z1, z3 = FH + EYE, 3 * FH + EYE
    SHOTS = [
        # seconds, lens (mm), [(camera, looks at), ...] evenly spaced through the shot
        (7, 30, [(V(17, -30, 1.9), V(5.7, 0, 6.0)), (V(11, -19, 1.8), V(5.0, 0, 5.0)), (V(5.5, -10, 1.7), V(3.2, 0, 2.6)), (V(3.2, -5.5, EYE), V(2.8, 0, 1.7))]),
        (7, 18, [(V(2.8, -3.2, EYE), V(2.8, 3, 1.4)), (V(2.8, 0.6, EYE), V(2.6, 5.5, 1.3)), (V(2.9, 2.6, EYE), V(1.2, 6.0, 1.2)), (V(3.4, 3.6, EYE), V(5.4, 6.2, 1.4)), (V(4.3, 4.9, EYE), V(5.2, 8.0, 1.5))]),
        (5, 18, [(V(4.3, 5.0, EYE), V(5.0, 8.5, 1.5)), (V(4.8, 6.0, EYE), V(4.8, 9.5, 1.7)), (V(4.8, 7.1, EYE + 0.05), V(4.8, 10.8, 2.4)), (V(4.8, 8.7, EYE + 0.85), V(4.9, 11.2, 3.3))]),
        (8, 18, [(V(5.3, 7.5, z1), V(4.9, 5.0, z1 - 0.2)), (V(4.9, 6.2, z1), V(3.6, 2.5, z1 - 0.3)), (V(3.9, 4.2, z1), V(4.2, 0, z1 - 0.2)), (V(4.2, 2.0, z1), V(3.0, -6, z1 - 0.8)), (V(4.3, -0.55, z1), V(-9, -11, 1.2))]),
        (6, 18, [(V(5.4, 7.4, z3), V(3.0, 8.5, z3 - 0.3)), (V(4.4, 5.2, z3), V(1.5, 5.5, z3 - 0.3)), (V(2.3, 5.2, z3), V(2.0, 8.5, z3 - 0.4)), (V(2.0, 7.4, z3), V(2.05, 11.4, z3 - 0.2)), (V(2.05, 9.4, z3), V(2.2, 30, z3 - 2.0))]),
        (8, 22, [(V(6.3, 8.4, ROOF + EYE), V(5.7, 3, ROOF + 1.0)), (V(6.6, 6.0, ROOF + EYE), V(3.0, 2.5, ROOF + 0.9)), (V(7.5, 4.2, ROOF + EYE), V(2.5, 6.5, ROOF + 1.0)), (V(9.0, 6.0, ROOF + EYE + 0.1), V(4.5, 3.0, ROOF + 0.9)), (V(9.7, 7.8, ROOF + EYE + 0.5), V(3.5, 1.5, ROOF + 0.6))]),
        (7, 38, [(cam_at(1.0) * 0.55 + target * 0.45, target), (cam_at(0.7) * 0.8 + target * 0.2, target), (cam_at(0.35), target), (cam_at(0.0) + Vector((0, -6, 3)), target)]),
    ]
    cam.animation_data_clear()
    f = 1
    for sec, lens, pts in SHOTS:
        n = round(sec * FPS)
        for i, (pos, look) in enumerate(pts):
            fr = f + round(i / (len(pts) - 1) * (n - 1))
            cam.location = pos; tgt.location = look; cam_data.lens = lens
            cam.keyframe_insert("location", frame=fr); tgt.keyframe_insert("location", frame=fr); cam_data.keyframe_insert("lens", frame=fr)
        f += n
    if "--frames" not in A:
        FRAMES = [1, f - 1]; F0, F1 = FRAMES
        scene.frame_start, scene.frame_end = F0, F1
    scene.frame_step = int(opt("--step", "1"))
    cam_data.dof.aperture_fstop = 11.0
    cam_data.clip_start = 0.05
    # doorways stand open, and each room gets its own soft ceiling light so the insides read
    for o in scene.objects:
        if o.type == "MESH" and o.name.split(".")[0] in ("Doors", "Door"):
            o.hide_render = True; o.hide_viewport = True
    for lv in range(4):
        for (x, y, e) in ((2.8, 3.2, 70), (8.5, 3.2, 70), (2.0, 9.0, 45), (5.7, 9.0, 35), (10.2, 9.0, 30)):
            bpy.ops.object.light_add(type="AREA", location=V(x, y, lv * FH + 3.05)); L = bpy.context.object
            L.name = f"WalkLight_{lv}"; L.data.shape = "DISK"; L.data.size = 1.6; L.data.energy = e; L.data.color = (1.0, 0.9, 0.78)
    print("WALK", f - 1, "frames,", round((f - 1) / FPS, 1), "s")

# ------------------------------------------------------------------ render settings
r = scene.render
r.resolution_x, r.resolution_y = RES
r.resolution_percentage = 100
try:
    scene.view_settings.view_transform = "AgX"
    looks = [i.identifier for i in scene.view_settings.bl_rna.properties["look"].enum_items]
    for want in ("AgX - Punchy", "Punchy", "AgX - Medium High Contrast", "Medium High Contrast"):
        if want in looks:
            scene.view_settings.look = want; break
except TypeError:
    pass
scene.view_settings.exposure = -0.15

# ------------------------------------------------------------------ looks: --look detail | golden | dusk (default: the original)
# All three add surface detail: bevelled edges that catch the light, dirt in the corners (ambient occlusion), rain
# streaks down the render, a coarser render grain and finer ripples on the bay. Then each sets its own light.
LOOK = opt("--look", "base")


def _base_src(nt, b):
    """whatever feeds Base Color now, as a socket (a constant becomes an RGB node)"""
    s = b.inputs["Base Color"]
    if s.is_linked:
        return s.links[0].from_socket
    rgb = nt.nodes.new("ShaderNodeRGB"); rgb.outputs[0].default_value = s.default_value
    return rgb.outputs[0]


def _multiply(nt, b, fac_socket, lo_col, strength=1.0):
    """darken Base Color towards lo_col where fac_socket is 0"""
    src = _base_src(nt, b)
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].color = (*lo_col, 1); ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    nt.links.new(fac_socket, ramp.inputs["Fac"])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = strength
    nt.links.new(src, mx.inputs[6]); nt.links.new(ramp.outputs["Color"], mx.inputs[7])
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    return ramp


def add_detail(m, bevel=0.0, ao=0.0, streaks=0.0, grain=0.0, wet=0.0, dirt=0.0):
    if not m or not m.node_tree:
        return
    nt = m.node_tree
    b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if b is None:
        return
    tc = nt.nodes.new("ShaderNodeTexCoord")
    if bevel:
        bv = nt.nodes.new("ShaderNodeBevel"); bv.inputs["Radius"].default_value = bevel; bv.samples = 8
        nrm = b.inputs["Normal"]
        bump = nrm.links[0].from_node if nrm.is_linked else None
        if bump is not None and bump.type == "BUMP":
            nt.links.new(bv.outputs[0], bump.inputs["Normal"])
        else:
            nt.links.new(bv.outputs[0], nrm)
    if grain:
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 180; nz.inputs["Detail"].default_value = 10
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = grain; bp.inputs["Distance"].default_value = 0.01
        nrm = b.inputs["Normal"]
        if nrm.is_linked:
            nt.links.new(nrm.links[0].from_socket, bp.inputs["Normal"])
        nt.links.new(nz.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], nrm)
    if ao:
        a = nt.nodes.new("ShaderNodeAmbientOcclusion"); a.inputs["Distance"].default_value = 0.9; a.samples = 8
        r_ = _multiply(nt, b, a.outputs["AO"], srgb("#6b6256"), ao); r_.color_ramp.elements[0].position = 0.15; r_.color_ramp.elements[1].position = 0.95
    if streaks:
        mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (2.5, 2.5, 0.12)
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 2.0; nz.inputs["Detail"].default_value = 1.5
        nt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
        r_ = _multiply(nt, b, nz.outputs["Fac"], srgb("#d9d2c6"), streaks); r_.color_ramp.elements[0].position = 0.3; r_.color_ramp.elements[1].position = 0.7
    if dirt:
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.35; nz.inputs["Detail"].default_value = 5
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        r_ = _multiply(nt, b, nz.outputs["Fac"], srgb("#a39684"), dirt); r_.color_ramp.elements[0].position = 0.35; r_.color_ramp.elements[1].position = 0.75
    if wet:
        nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.25; nz.inputs["Detail"].default_value = 4
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        rr = nt.nodes.new("ShaderNodeValToRGB"); rr.color_ramp.interpolation = "EASE"
        rr.color_ramp.elements[0].position = 0.48; rr.color_ramp.elements[0].color = (0.08, 0.08, 0.08, 1)
        rr.color_ramp.elements[1].position = 0.56; rr.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1)
        nt.links.new(nz.outputs["Fac"], rr.inputs["Fac"]); nt.links.new(rr.outputs["Color"], b.inputs["Roughness"])


if LOOK != "base":
    M = bpy.data.materials.get
    for name in ("Wall_Render", "Wall_Plaster"):
        add_detail(M(name), bevel=0.025, ao=1.0, streaks=0.9, grain=0.04)
    for name in ("Concrete", "Curb", "Stone_Sill", "Plinth_Dark", "Roof_Membrane"):
        add_detail(M(name), bevel=0.02, ao=1.0, grain=0.04)
    for name in ("Frame_White", "Metal_White", "Metal_Dark", "Metal_Corrugated", "Sign_Board", "Door_Front", "Copper"):
        add_detail(M(name), bevel=0.012, ao=0.6)
    for name in ("Deck_Timber", "Wood_Teak", "Stair_Oak"):
        add_detail(M(name), bevel=0.008, ao=0.7)
    for name in ("Paving", "Promenade", "Tarmac"):
        add_detail(M(name), ao=1.0, wet=1.0 if LOOK == "golden" else 0.0)
    for name in ("Tower", "TowerWhite"):
        add_detail(M(name), ao=0.5)
    # finer ripples on the bay on top of the swell
    wm = M("Bay"); nt = wm.node_tree; wb = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    old = wb.inputs["Normal"].links[0].from_node
    tc = nt.nodes.new("ShaderNodeTexCoord"); nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 14; nz.inputs["Detail"].default_value = 8
    bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.25; bp.inputs["Distance"].default_value = 0.02
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"]); nt.links.new(nz.outputs["Fac"], bp.inputs["Height"])
    nt.links.new(old.outputs["Normal"], bp.inputs["Normal"]); nt.links.new(bp.outputs["Normal"], wb.inputs["Normal"])

    def set_sun(el, az, energy, color, bgs):
        for attr, val in (("sun_elevation", math.radians(el)), ("sun_rotation", math.radians(az))):
            if hasattr(sky, attr):
                setattr(sky, attr, val)
        bg.inputs[1].default_value = bgs
        sun.data.energy = energy; sun.data.color = color
        dd = Vector((math.sin(math.radians(az)) * math.cos(math.radians(el)), math.cos(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(el))))
        sun.rotation_euler = (-dd).to_track_quat("-Z", "Y").to_euler()

    # ---- more detail: the promenade pavers, the palms, and the town behind
    pm = M("Promenade"); br0 = next(n for n in pm.node_tree.nodes if n.type == "TEX_BRICK")
    br0.inputs["Scale"].default_value = 1.7; br0.inputs["Brick Width"].default_value = 0.6; br0.inputs["Row Height"].default_value = 0.3
    br0.inputs["Mortar Size"].default_value = 0.012; br0.inputs["Bias"].default_value = 0.0
    br0.inputs["Color1"].default_value = (*srgb("#ddd2bd"), 1); br0.inputs["Color2"].default_value = (*srgb("#b5a68e"), 1); br0.inputs["Mortar"].default_value = (*srgb("#8d8475"), 1)
    add_detail(pm, grain=0.06, dirt=0.8)
    add_detail(M("Paving"), grain=0.05, dirt=0.6)
    add_detail(M("PalmTrunk"), grain=0.5, dirt=0.9, ao=0.6)
    fr = M("Frond"); nt = fr.node_tree; fb = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    oi = nt.nodes.new("ShaderNodeObjectInfo"); src = _base_src(nt, fb)
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MIX"
    tint = nt.nodes.new("ShaderNodeValToRGB"); tint.color_ramp.elements[0].color = (*srgb("#4f7a26"), 1); tint.color_ramp.elements[1].color = (*srgb("#9a9a3a"), 1)
    nt.links.new(oi.outputs["Random"], tint.inputs["Fac"]); nt.links.new(src, mx.inputs[6]); nt.links.new(tint.outputs["Color"], mx.inputs[7]); mx.inputs[0].default_value = 0.45
    nt.links.new(mx.outputs[2], fb.inputs["Base Color"])
    add_detail(fr, grain=0.25)
    # Miami Art Deco pastels for some of the low-rise blocks, and kit on every roof
    random.seed(21)
    deco = [condo(f"Deco_{h}", "#36505e", h, 0.42) for h in ("#f2d3cd", "#d4eee2", "#f5ebc6", "#dbe5f5")]
    units = bpy.data.materials["Metal_Corrugated"]
    for o in [o for o in scene.objects if o.type == "MESH" and o.name.split(".")[0] in ("Block", "Tower")]:
        if o.name.startswith("Block") and random.random() < 0.55:
            o.data.materials[0] = random.choice(deco)
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        x0, x1 = min(p.x for p in bb), max(p.x for p in bb); y0, y1 = min(p.y for p in bb), max(p.y for p in bb); zt = max(p.z for p in bb)
        for _ in range(random.randint(1, 3)):
            w_, d_, h_ = 1.2 + random.random() * 2.5, 1.2 + random.random() * 2.0, 0.8 + random.random() * 1.6
            ux = x0 + 1.5 + random.random() * max(0.1, x1 - x0 - 3 - w_); uy = y0 + 1.5 + random.random() * max(0.1, y1 - y0 - 3 - d_)
            bpy.ops.mesh.primitive_cube_add(size=1, location=(ux + w_ / 2, uy + d_ / 2, zt + h_ / 2)); u_ = bpy.context.object; u_.scale = (w_, d_, h_); u_.data.materials.append(units)
    # windows on every block and tower: a grid of panes with frames between, on both pairs of faces; at night some light up
    win_strength = []
    for m in [M("Tower"), M("TowerWhite"), *deco]:
        nt = m.node_tree; b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"); tc = nt.nodes.new("ShaderNodeTexCoord")
        grids = []
        for rot in ((math.radians(90), 0, 0), (math.radians(90), 0, math.radians(90))):
            mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Rotation"].default_value = rot
            br = nt.nodes.new("ShaderNodeTexBrick"); br.offset = 0.0; br.squash = 1.0
            br.inputs["Scale"].default_value = 1.0; br.inputs["Brick Width"].default_value = 1.7; br.inputs["Row Height"].default_value = 3.2; br.inputs["Mortar Size"].default_value = 0.32
            br.inputs["Color1"].default_value = (1, 1, 1, 1); br.inputs["Color2"].default_value = (0, 0, 0, 1); br.inputs["Mortar"].default_value = (0, 0, 0, 1); br.inputs["Bias"].default_value = 0.0
            nt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], br.inputs["Vector"]); grids.append(br)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Normal"], sep.inputs[0])
        ab = nt.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; nt.links.new(sep.outputs[0], ab.inputs[0])
        pick = nt.nodes.new("ShaderNodeMix"); pick.data_type = "RGBA"; nt.links.new(ab.outputs[0], pick.inputs[0]); nt.links.new(grids[0].outputs["Color"], pick.inputs[6]); nt.links.new(grids[1].outputs["Color"], pick.inputs[7])
        frame_ = nt.nodes.new("ShaderNodeMix"); frame_.data_type = "FLOAT"; nt.links.new(ab.outputs[0], frame_.inputs[0]); nt.links.new(grids[0].outputs["Fac"], frame_.inputs[2]); nt.links.new(grids[1].outputs["Fac"], frame_.inputs[3])
        # frames between panes, a little darker by day
        _multiply(nt, b, frame_.outputs[0], (1, 1, 1), 1.0).color_ramp.elements[0].color = (1, 1, 1, 1)
        rr = [e for e in nt.nodes if e.type == "VALTORGB"][-1]; rr.color_ramp.elements[0].color = (1, 1, 1, 1); rr.color_ramp.elements[1].color = (0.72, 0.72, 0.74, 1)
        # night: about a third of the panes lit, a few bright and cool, most warm
        on = nt.nodes.new("ShaderNodeValToRGB"); on.color_ramp.interpolation = "CONSTANT"; cr = on.color_ramp
        cr.elements[0].color = (0, 0, 0, 1); cr.elements[1].position = 0.62; cr.elements[1].color = (1.0, 0.66, 0.36, 1)
        e3 = cr.elements.new(0.9); e3.color = (0.85, 0.9, 1.0, 1)
        nt.links.new(pick.outputs[2], on.inputs["Fac"])
        dark = nt.nodes.new("ShaderNodeMath"); dark.operation = "SUBTRACT"; dark.inputs[0].default_value = 1.0; nt.links.new(frame_.outputs[0], dark.inputs[1])
        em = nt.nodes.new("ShaderNodeMix"); em.data_type = "RGBA"; em.blend_type = "MULTIPLY"; em.inputs[0].default_value = 1.0
        nt.links.new(on.outputs["Color"], em.inputs[6]); nt.links.new(dark.outputs[0], em.inputs[7])
        nt.links.new(em.outputs[2], b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = 0.0
        win_strength.append(b.inputs["Emission Strength"])
    # street lamps along the promenade and the back street (dark by day)
    lampm = bpy.data.materials.new("LampGlow"); nt, lb = nodes(lampm)
    lb.inputs["Base Color"].default_value = (0.9, 0.88, 0.82, 1); lb.inputs["Emission Color"].default_value = (1.0, 0.78, 0.5, 1); lb.inputs["Emission Strength"].default_value = 0.0
    lamps = []
    for x in range(-100, 120, 14):
        for (y, z) in ((PROM + 0.4, GZ), (21.5, GZ)):
            bpy.ops.mesh.primitive_cylinder_add(radius=0.06, depth=5.0, vertices=8, location=(x, y, z + 2.5)); bpy.context.object.data.materials.append(bpy.data.materials["Metal_Dark"])
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.22, segments=12, ring_count=8, location=(x, y, z + 5.1)); bpy.context.object.data.materials.append(lampm)
            bpy.ops.object.light_add(type="POINT", location=(x, y, z + 4.8)); pl = bpy.context.object; pl.data.energy = 0; pl.data.color = (1.0, 0.75, 0.48); pl.data.shadow_soft_size = 0.3
            lamps.append(pl)

    interiors = [o for o in scene.objects if o.type == "LIGHT" and o.data.type == "AREA"]
    hvol = hm.node_tree.nodes.get("Principled Volume") or next(n for n in hm.node_tree.nodes if n.type == "PRINCIPLED_VOLUME")
    sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(max(0.0, min(1.0, (x - a) / (b - a))))

    def time_of_day(el, az, key=None):
        """set every light for a sun elevation (degrees); key = frame to keyframe it on"""
        night = sm(4, -5, el); low = sm(25, 3, el)
        warm = sm(25, 2, el)
        col = tuple(1.0 * (1 - warm) + c * warm for c in (1.0, 0.62, 0.38)) if False else (1.0, 0.93 - 0.31 * warm, 0.84 - 0.46 * warm)
        set_sun(el, az, 4.4 * sm(-1.5, 10, el), col, 0.22 + 0.7 * night)
        for L in interiors:
            L.data.energy = 350 + 2850 * max(night, 0.45 * low)
        for sck in win_strength:
            sck.default_value = 1.4 * night
        lb.inputs["Emission Strength"].default_value = 40 * night
        for pl in lamps:
            pl.data.energy = 450 * night
        hvol.inputs["Density"].default_value = 0.0003 + 0.0005 * low
        scene.view_settings.exposure = -0.3 - 0.45 * sm(30, 55, el) + 0.3 * low + 0.15 * night
        if key is not None:
            for prop in ("sun_elevation", "sun_rotation"):
                sky.keyframe_insert(prop, frame=key)
            bg.inputs[1].keyframe_insert("default_value", frame=key)
            sun.data.keyframe_insert("energy", frame=key); sun.data.keyframe_insert("color", frame=key); sun.keyframe_insert("rotation_euler", frame=key)
            for L in interiors:
                L.data.keyframe_insert("energy", frame=key)
            for sck in win_strength:
                sck.keyframe_insert("default_value", frame=key)
            lb.inputs["Emission Strength"].keyframe_insert("default_value", frame=key)
            for pl in lamps:
                pl.data.keyframe_insert("energy", frame=key)
            hvol.inputs["Density"].keyframe_insert("default_value", frame=key)
            scene.view_settings.keyframe_insert("exposure", frame=key)

    if LOOK == "detail":
        time_of_day(30, -150)
    elif LOOK == "golden":
        time_of_day(6.5, -150)
        hvol.inputs["Color"].default_value = (*srgb("#f3d8bd"), 1)
    elif LOOK == "dusk":
        time_of_day(-4.5, -150)
        hvol.inputs["Color"].default_value = (*srgb("#9fb3d6"), 1)
    elif LOOK == "daycycle":
        # sunrise to past sunset over the whole move: the sun rises on the left, crosses the front, sets over the bay on the right
        def el_at(u):
            if u < 0.02:
                return -3.0
            if u <= 0.88:
                return -3.0 + 55.0 * math.sin(math.pi * (u - 0.02) / 0.86) ** 1.8   # lingers near the horizon at both ends
            return -3.0 - 4.0 * (u - 0.88) / 0.12
        step = 4
        for f in list(range(F0, F1 + 1, step)) + [F1]:
            u = (f - F0) / max(1, F1 - F0)
            time_of_day(el_at(u), -95 - 120 * u, key=f)
        for idb in (world.node_tree, sun.data, scene, *[L.data for L in interiors], *[pl.data for pl in lamps], hm.node_tree, lampm.node_tree,
                    *[m.node_tree for m in [M("Tower"), M("TowerWhite"), *deco]], sun):
            ad = getattr(idb, "animation_data", None)
            act = ad.action if ad else None
            for fc in (getattr(act, "fcurves", None) or []):
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
    print("LOOK", LOOK)

engines = [i.identifier for i in r.bl_rna.properties["engine"].enum_items]
if ENGINE == "CYCLES":
    r.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = SAMPLES; cy.use_denoising = True; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02
    cy.max_bounces = 8; cy.transmission_bounces = 8; cy.caustics_reflective = False; cy.caustics_refractive = False
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("ONEAPI", "OPTIX", "CUDA", "HIP", "METAL"):
            try:
                prefs.compute_device_type = kind
                prefs.get_devices()
                devs = [d for d in prefs.devices if d.type == kind]
                if devs:
                    for d in prefs.devices:
                        d.use = d.type == kind
                    cy.device = "GPU"
                    print("GPU", kind, [d.name for d in devs])
                    break
            except TypeError:
                continue
    except Exception as e:  # noqa: BLE001
        print("no GPU", e)
else:
    r.engine = next(e for e in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE") if e in engines)
    ee = scene.eevee
    ee.taa_render_samples = SAMPLES
    for attr, val in (("use_raytracing", True), ("use_shadows", True), ("shadow_ray_count", 2), ("shadow_step_count", 8),
                      ("use_fast_gi", True), ("fast_gi_method", "GLOBAL_ILLUMINATION")):
        if hasattr(ee, attr):
            try:
                setattr(ee, attr, val)
            except (TypeError, ValueError):
                pass
    if hasattr(ee, "ray_tracing_options"):
        ee.ray_tracing_options.resolution_scale = "1"

if STILL:
    STILL_U = float(opt("--at", STILL_U))
    scene.frame_set(round(F0 + STILL_U * (F1 - F0)))
    cam.animation_data_clear(); cam.location = cam_at(STILL_U)
    if opt("--cam") == "close":   # nearer three-quarter view of the shopfront corner, to show the surface detail
        tgt.location = Vector((mid.x + 1.0, blo.y, 6.0)); ang = math.radians(24)
        cam.location = Vector((tgt.location.x + math.sin(ang) * 34, tgt.location.y - math.cos(ang) * 34, 9.0)); cam_data.lens = 40
    r.image_settings.file_format = "JPEG" if STILL.lower().endswith(".jpg") else "PNG"
    if r.image_settings.file_format == "JPEG":
        r.image_settings.quality = 90
    r.filepath = STILL
    bpy.ops.render.render(write_still=True)
    print("STILL", STILL)
if ANIM:
    r.image_settings.file_format = "PNG"
    r.filepath = ANIM.rstrip("/") + "/f_"
    bpy.ops.render.render(animation=True)
    print("ANIM", ANIM)
