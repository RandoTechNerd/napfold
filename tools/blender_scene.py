"""Turn a FloorPlanLab GLB into a ready-to-render Blender scene.

    blender --python tools/blender_scene.py -- out/sketch-01/house-full.glb [--render out.png] [--hour 15]

or paste/run it inside Blender (Scripting tab) after setting GLB below. It imports the house (named objects and
materials survive), puts it on a lawn, adds a physical sky + sun, a 3/4 camera that frames the house, makes the
glass actually transparent, and picks Cycles. Nothing here is specific to one plan.
"""
import math
import sys

import bpy
from mathutils import Vector

GLB = None          # set when running inside Blender without arguments
RENDER = None
HOUR = 15.0         # sun position: 6 = sunrise in the east, 12 = noon, 18 = sunset


def args():
    global GLB, RENDER, HOUR
    if "--" in sys.argv:
        a = sys.argv[sys.argv.index("--") + 1:]
        if a:
            GLB = a[0]
        if "--render" in a:
            RENDER = a[a.index("--render") + 1]
        if "--hour" in a:
            HOUR = float(a[a.index("--hour") + 1])


def build(glb=None, render=None, hour=None):
    glb = glb or GLB
    hour = HOUR if hour is None else hour
    # a new scene of its own, so whatever is already open in Blender is left alone
    scene = bpy.data.scenes.new("Floorplan")
    bpy.context.window.scene = scene
    scene.unit_settings.system = "METRIC"

    bpy.ops.import_scene.gltf(filepath=glb)
    house = [o for o in scene.objects if o.type == "MESH"]
    if not house:
        raise RuntimeError("the GLB had no meshes")
    lo = Vector((min(v[i] for o in house for v in (o.matrix_world @ Vector(c) for c in o.bound_box)) for i in range(3)))
    hi = Vector((max(v[i] for o in house for v in (o.matrix_world @ Vector(c) for c in o.bound_box)) for i in range(3)))
    centre, size = (lo + hi) / 2, hi - lo

    # glass: glTF brings it in as alpha-blended; make it real glass for Cycles
    for mat in bpy.data.materials:
        if mat.name.startswith("Glass") and mat.node_tree:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                for key, val in (("Transmission Weight", 1.0), ("Roughness", 0.02), ("IOR", 1.45), ("Alpha", 1.0)):
                    if key in bsdf.inputs:
                        bsdf.inputs[key].default_value = val

    # lawn
    bpy.ops.mesh.primitive_plane_add(size=max(size.x, size.y) * 8, location=(centre.x, centre.y, lo.z + 0.001))
    lawn = bpy.context.object
    lawn.name = "Lawn"
    m = bpy.data.materials.new("Lawn")
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.20, 0.33, 0.12, 1)
    bsdf.inputs["Roughness"].default_value = 0.95
    lawn.data.materials.append(m)

    # sky + sun: the sun's angle follows the hour, the sky texture follows the sun
    elev = max(5.0, 60.0 * math.sin(math.pi * (hour - 6) / 12))
    azim = 90.0 + (hour - 6) * 15.0
    world = bpy.data.worlds.new("Sky")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    sky = nt.nodes.new("ShaderNodeTexSky")
    for attr, val in (("sun_elevation", math.radians(elev)), ("sun_rotation", math.radians(azim)), ("sun_disc", False)):
        if hasattr(sky, attr):
            setattr(sky, attr, val)
    nt.links.new(sky.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 0.08   # the sky texture is physically bright; the sun lamp does the sunlight
    bpy.ops.object.light_add(type="SUN", location=centre + Vector((0, 0, 20)))
    sun = bpy.context.object
    sun.name = "Sun"
    sun.data.energy = 3.5
    sun.data.angle = math.radians(1.5)
    sun.rotation_euler = (math.radians(90 - elev), 0, math.radians(azim + 90))

    # camera: three-quarter view from the front-right, framing the whole house
    dist = max(size.x, size.y) * 1.7
    cam_loc = centre + Vector((dist * 0.75, -dist, dist * 0.55))
    bpy.ops.object.camera_add(location=cam_loc)
    cam = bpy.context.object
    cam.name = "Camera"
    cam.data.lens = 35
    direction = centre - cam_loc
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    try:
        scene.render.engine = "CYCLES"
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
    except (TypeError, AttributeError):
        pass
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    if render:
        scene.render.filepath = render
        bpy.ops.render.render(write_still=True)
    return {"objects": len(house), "size_m": [round(v, 2) for v in size]}


if __name__ == "__main__":
    args()
    if GLB:
        print(build(GLB, RENDER, HOUR))
