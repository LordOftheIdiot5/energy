"""The 3D symbols of the World map, modelled in Blender: a wind turbine, a dam and a refinery.

They are symbols of a type of site, not copies of any real one: we have no shapes, sizes or directions of the real sites.
Written as small JSON meshes (points, triangles, one colour per triangle) that world-map-3d.js draws itself.

  blender -b --factory-startup -P scripts/blender_map_models.py -- --out data/world-map/models-v1.json [--preview folder]
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

COLORS = {
    "white": "#eef3f7", "grey": "#b9c4cd", "dark": "#5c6975", "red": "#e4573d", "concrete": "#cfc9bd", "concrete2": "#aaa497",
    "rock": "#6f675c", "grass": "#5f7a54", "water": "#3d8fd1", "foam": "#d9eefc", "pad": "#7d8288", "steel": "#d5dbe0",
    "tank": "#f1ead9", "rust": "#c97a4a", "flame": "#ffb347", "yellow": "#f3c84b",
}
NAMES = list(COLORS)


class Mesh:
    def __init__(self):
        self.bm = bmesh.new()

    def _add(self, make, color, matrix):
        old = set(self.bm.faces)
        make(matrix)
        for f in self.bm.faces:
            if f not in old:
                f.material_index = NAMES.index(color)

    def box(self, size, at, color, turn=0.0):
        m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Diagonal((*size, 1))
        self._add(lambda x: bmesh.ops.create_cube(self.bm, size=1, matrix=x), color, m)

    def tube(self, r1, r2, a, b, color, sides=12):
        """A closed (tapered) cylinder from point a to point b."""
        a, b = Vector(a), Vector(b)
        d = b - a
        m = Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        self._add(lambda x: bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=True, segments=sides, radius1=r1, radius2=r2, depth=d.length, matrix=x), color, m)

    def ball(self, r, at, color, squash=1.0, u=12, v=7):
        m = Matrix.Translation(at) @ Matrix.Diagonal((1, 1, squash, 1))
        self._add(lambda x: bmesh.ops.create_uvsphere(self.bm, u_segments=u, v_segments=v, radius=r, matrix=x), color, m)

    def loft(self, rings, color, closed_ends=True):
        """Join rings of equally many points into a skin."""
        old = set(self.bm.faces)
        vs = [[self.bm.verts.new(p) for p in r] for r in rings]
        n = len(rings[0])
        for r, s in zip(vs, vs[1:]):
            for i in range(n):
                self.bm.faces.new((r[i], r[(i + 1) % n], s[(i + 1) % n], s[i]))
        if closed_ends:
            self.bm.faces.new(list(reversed(vs[0])))
            self.bm.faces.new(vs[-1])
        for f in self.bm.faces:
            if f not in old:
                f.material_index = NAMES.index(color)

    def finish(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        bmesh.ops.triangulate(self.bm, faces=self.bm.faces)
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=0.001)
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for n in NAMES:
            me.materials.append(bpy.data.materials[n])
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        return ob


def turbine():
    b = Mesh()
    b.tube(9, 8, (0, 0, 0), (0, 0, 1.2), "concrete", 16)
    b.tube(3.0, 1.9, (0, 0, 1), (0, 0, 98), "white", 16)
    rings = []
    for y, w, h in ((-5.5, 1.5, 1.6), (-4.5, 2.1, 2.2), (4.5, 2.1, 2.3), (8.5, 1.5, 1.7)):      # nacelle, rounded box
        rings.append([(w * c, y, 100 + h * s) for c, s in ((-1, -.6), (-.6, -1), (.6, -1), (1, -.6), (1, .6), (.6, 1), (-.6, 1), (-1, .6))])
    b.loft(rings, "white")
    b.box((.5, .5, 2.2), (0, 7, 103), "red")
    body = b.finish("body")
    r = Mesh()                                                    # turns around the y axis through (0, -7, 100)
    r.ball(2.3, (0, 0, 0), "grey", u=12, v=8)
    for k in range(3):
        turn = Matrix.Rotation(k * 2 * math.pi / 3, 4, "Y")
        skin = []
        for z, chord, thick, twist in ((1.5, 2.0, 1.7, 0), (6, 2.6, 1.4, .25), (13, 4.4, .9, .22), (25, 3.4, .6, .13), (40, 2.2, .36, .05), (51, 1.2, .2, .0), (55, .35, .08, 0)):
            ring = []
            for x, y in ((-.3, 0), (0, .5), (.35, .34), (.7, 0), (.35, -.34), (0, -.5)):
                px, py = x * chord, y * thick
                c, s = math.cos(twist), math.sin(twist)
                ring.append(turn @ Vector((px * c - py * s, px * s + py * c, z)))
            skin.append(ring)
        r.loft(skin, "white")
        r.loft([[p * 1.0 for p in ring] for ring in ([[turn @ Vector((x * 1.45, y * .32, 47.2)) for x, y in ((-.36, 0), (0, .6), (.76, 0), (0, -.6))],
                                                      [turn @ Vector((x * 1.25, y * .28, 50.4)) for x, y in ((-.36, 0), (0, .6), (.76, 0), (0, -.6))]])], "red")
    rotor = r.finish("rotor")
    rotor.location = (0, -7, 100)
    return [body, rotor]


def dam():
    m = Mesh()
    steps, half, radius = 18, math.radians(48), 100
    centre = 62                                                   # the arch bulges towards the water (+y)
    def at(angle, r, z):
        return (r * math.sin(angle), r * math.cos(angle) - centre, z)
    def section(angle):
        base = 62 * (abs(angle) / half) ** 2.2                    # the valley floor rises towards the sides
        return [at(angle, radius - 26 * (1 - base / 75), base - 1), at(angle, radius + 3, base - 1), at(angle, radius + 1, 64), at(angle, radius + 1, 67.5), at(angle, radius - 6, 67.5), at(angle, radius - 6, 63)]
    angles = [-half + 2 * half * i / steps for i in range(steps + 1)]
    m.loft([section(a) for a in angles], "concrete")
    for a in angles[2:-2:2]:                                      # ribs on the dry side
        p, q = Vector(at(a, radius - 6.5, 62)), Vector(at(a, radius - 22 * (1 - 62 * (abs(a) / half) ** 2.2 / 75), 62 * (abs(a) / half) ** 2.2))
        m.tube(1.1, 1.3, p, q, "concrete2", 6)
    for a in (-.15, 0, .15):                                      # three gates with falling water
        top, low = Vector(at(a, radius - 6.6, 60)), Vector(at(a, radius - 27, 3))
        side = Vector((math.cos(a), -math.sin(a), 0)) * 4.2
        out = Vector((-math.sin(a), -math.cos(a), 0)) * 1.8
        mid = top.lerp(low, .5) + out * 1.6
        m.loft([[p - side, p + side, p + side + out, p - side + out] for p in (top, mid, low)], "foam")
        m.box((9, 3, 7), Vector(at(a, radius - 3, 70)), "dark", -a)
    # water: high behind the wall, low in front of it
    rim = [at(a, radius + 1, 60) for a in angles]
    m.loft([[(x, y, z) for x, y, z in rim] + [(92, 62, 60), (-92, 62, 60)], [(x, y, 54) for x, y, z in rim] + [(92, 62, 54), (-92, 62, 54)]], "water")
    m.loft([[(-30, -70, 1.5), (30, -70, 1.5), (26, 10, 1.5), (-26, 10, 1.5)], [(-30, -70, -1), (30, -70, -1), (26, 10, -1), (-26, 10, -1)]], "water")
    for s in (-1, 1):                                             # hillsides, coarse on purpose
        ridge = [(-72, 14, 40), (-40, 36, 58), (-8, 45, 71), (22, 26, 74), (32, 14, 66), (62, 64, 70)]
        inner = {-72: 32, -40: 29, -8: 33, 22: 40, 32: 30, 62: 90}
        rings = []
        for y, h1, h2 in ridge:
            x0 = inner[y]
            rings.append([(s * x0, y, -1), (s * (x0 + 14), y, h1), (s * (x0 + 34), y, h2), (s * 122, y, h2 * .8), (s * 128, y, -1)])
        m.loft(rings, "grass")
        m.box((11, 14, 9), (s * 82, 4 + 8, 70), "concrete2", s * .5)
    m.box((34, 13, 13), (0, -8, 6.5), "white")                    # power house
    m.box((36, 15, 1.5), (0, -8, 13.5), "red")
    return [m.finish("body")]


def refinery():
    m = Mesh()
    m.box((190, 130, 1.6), (0, 0, .4), "pad")
    for x, y, r, h, c in ((-72, 38, 17, 15, "tank"), (-34, 40, 15, 14, "tank"), (-74, -2, 14, 13, "tank"), (-42, 4, 11, 12, "steel")):   # storage tanks
        m.tube(r, r, (x, y, 1), (x, y, h), c, 20)
        m.tube(r, r * .12, (x, y, h), (x, y, h + r * .17), "grey", 20)
        m.tube(r + 3.2, r + 3.2, (x, y, .9), (x, y, 2.6), "concrete2", 20)
    for x, y, r, h in ((14, 30, 4.6, 66), (30, 32, 3.4, 52), (44, 28, 5.4, 42), (58, 34, 2.8, 58)):                                    # distillation columns
        m.tube(r + 1.2, r + .4, (x, y, 1), (x, y, 7), "concrete", 14)
        m.tube(r, r, (x, y, 7), (x, y, h), "steel", 14)
        m.ball(r, (x, y, h), "steel", .7, 14, 6)
        for k in range(1, 5):
            z = 7 + (h - 7) * k / 5
            m.tube(r + 1.5, r + 1.5, (x, y, z), (x, y, z + .9), "yellow" if k % 2 else "dark", 14)
        m.tube(.8, .8, (x + r + 1, y, h - 3), (x + r + 1, y, 6), "rust", 6)
    for i in range(7):                                                                                                                  # pipe rack
        x = -20 + i * 16
        for y in (4, 14):
            m.box((1.3, 1.3, 13), (x, y, 7), "dark")
        m.box((1.3, 12, 1.3), (x, 9, 13), "dark")
    for k, c in enumerate(("steel", "rust", "steel", "yellow", "steel")):
        m.tube(1.0, 1.0, (-24, 5 + k * 2.1, 14.7), (80, 5 + k * 2.1, 14.7), c, 7)
    for x in (4, 26):                                                                                                                   # furnaces
        m.box((15, 14, 14), (x, -20, 8), "rust")
        m.loft([[(x - 7.5, -27, 15), (x + 7.5, -27, 15), (x + 7.5, -13, 15), (x - 7.5, -13, 15)], [(x - 2, -22, 23), (x + 2, -22, 23), (x + 2, -18, 23), (x - 2, -18, 23)]], "dark")
        m.tube(2.0, 1.6, (x, -20, 22), (x, -20, 47), "white", 12)
        m.tube(1.8, 1.7, (x, -20, 42), (x, -20, 45), "red", 12)
    for x in (52, 68, 84):                                                                                                              # gas spheres
        m.ball(6.4, (x, -22, 11), "white", 1, 14, 8)
        for a in range(5):
            c, s = math.cos(a * 1.2566), math.sin(a * 1.2566)
            m.tube(.6, .6, (x + 5.4 * c, -22 + 5.4 * s, 1), (x + 5.4 * c, -22 + 5.4 * s, 10), "dark", 5)
    m.box((26, 12, 9), (-60, -44, 5.5), "white")
    m.box((27, 13, 1.2), (-60, -44, 10.5), "dark")
    m.box((18, 10, 7), (-26, -46, 4.5), "tank")
    m.tube(1.3, .8, (82, 48, 1), (82, 48, 84), "steel", 8)                                                                             # flare
    for a in range(3):
        c, s = math.cos(a * 2.094), math.sin(a * 2.094)
        m.tube(.22, .22, (82 + 11 * c, 48 + 11 * s, 1), (82, 48, 62), "dark", 4)
    m.tube(2.0, .15, (82, 48, 84), (85, 48, 95), "flame", 8)
    return [m.finish("body")]


def mesh_json(ob):
    me = ob.data
    pts, seen, tri, col = [], {}, [], []
    for p in me.polygons:
        ids = []
        for v in p.vertices:
            c = tuple(round(x * 10) for x in me.vertices[v].co)       # decimetres
            if c not in seen:
                seen[c] = len(pts) // 3
                pts.extend(c)
            ids.append(seen[c])
        if len(set(ids)) == 3:
            tri.extend(ids)
            col.append(p.material_index)
    return {"name": ob.name, "at": [round(x, 2) for x in ob.location], "points": pts, "triangles": tri, "colors": col}


def preview(objects, path, size):
    scene = bpy.context.scene
    if not scene.camera:
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        scene.collection.objects.link(cam)
        scene.camera = cam
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy = 3.2
        sun.rotation_euler = (math.radians(48), math.radians(8), math.radians(-35))
        scene.collection.objects.link(sun)
        scene.world = bpy.data.worlds.new("w")
        scene.world.color = (.18, .22, .28)
        scene.render.resolution_x, scene.render.resolution_y = 720, 560
        scene.view_settings.view_transform = "Standard"
    cam = scene.camera
    middle = Vector((0, 0, size * .42))
    cam.location = middle + Vector((.55, -1, .55)).normalized() * size * 2.5
    cam.rotation_euler = (middle - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = 5000
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


def main():
    args = sys.argv[sys.argv.index("--") + 1:]
    out = Path(args[args.index("--out") + 1])
    shots = Path(args[args.index("--preview") + 1]) if "--preview" in args else None
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n, h in COLORS.items():
        mat = bpy.data.materials.new(n)
        rgb = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        lin = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in rgb]
        mat.use_nodes = True
        bsdf = next(x for x in mat.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (*lin, 1)
        bsdf.inputs["Roughness"].default_value = .7
        mat.diffuse_color = (*lin, 1)
    models = {}
    for name, make, size in (("turbine", turbine, 155), ("dam", dam, 150), ("refinery", refinery, 130)):
        obs = make()
        bpy.context.view_layer.update()
        parts = [mesh_json(o) for o in obs]
        top = max((o.matrix_world @ v.co).z for o in obs for v in o.data.vertices)
        wide = max(max(abs(c) for c in (o.matrix_world @ v.co)[:2]) for o in obs for v in o.data.vertices) * 2
        models[name] = {"height": round(top, 1), "width": round(wide, 1), "parts": parts}
        print(name, "triangles", sum(len(p["colors"]) for p in parts), "height", models[name]["height"], "width", models[name]["width"])
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
            preview(obs, shots / f"{name}.png", size)
        for o in obs:
            bpy.data.objects.remove(o, do_unlink=True)
    doc = {"schemaVersion": 1, "unit": "decimetre", "up": "z", "note": "Symbols of a type of site modelled by Nordl in Blender. Not copies of real sites and not to scale.",
           "colors": list(COLORS.values()), "models": models}
    out.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print("wrote", out, out.stat().st_size, "bytes")


main()
