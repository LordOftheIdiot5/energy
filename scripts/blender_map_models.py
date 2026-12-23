"""The 3D symbols of the World map, modelled in Blender: a wind turbine, a dam, a refinery,
a solar park, a nuclear plant, a water tower and a substation. The other kinds are in blender_map_models_more.py.

They are symbols of a type of site, not copies of any real one: we have no shapes, sizes or directions of the real sites.
Written as small JSON meshes (points, triangles, one colour per triangle) that world-map-3d.js draws itself.

One file per model, so that the map loads only the kinds it shows.

  blender -b --factory-startup -P scripts/blender_map_models.py -- --out data/world-map [--preview folder] [--only gas,coal]
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blender_map_models_more as more  # noqa: E402

COLORS = {
    "white": "#eef3f7", "grey": "#b9c4cd", "dark": "#5c6975", "red": "#e4573d", "concrete": "#cfc9bd", "concrete2": "#aaa497",
    "rock": "#6f675c", "grass": "#5f7a54", "water": "#3d8fd1", "foam": "#d9eefc", "pad": "#7d8288", "steel": "#d5dbe0",
    "tank": "#f1ead9", "rust": "#c97a4a", "flame": "#ffb347", "yellow": "#f3c84b",
    "cell": "#2b5fa8", "cell2": "#3f7fce", "glass": "#8fb7d9", "copper": "#b87e4b",
    "black": "#30353b", "wood": "#9a6b43", "leaf": "#3f8f5f", "murk": "#7f8f5c", "brick": "#b4664c", "sand": "#d8c79a",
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


def turbine(at_sea=False):
    b = Mesh()
    if at_sea:                                                    # stands on a yellow pile in the water
        more.sea(b, 26)
        b.tube(4, 4, (0, 0, 0), (0, 0, 15), "yellow", 16)
        b.tube(6.4, 6.4, (0, 0, 14), (0, 0, 15.2), "dark", 16)
    else:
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


def solar():
    m = Mesh()
    m.box((150, 104, 1), (0, 0, .2), "grass")
    for row in range(6):                                          # tilted tables of panels, low side towards -y
        y = -40 + row * 15.5
        for x in (-49, -16.5, 16.5, 49):
            if row == 5 and x > 40:
                continue                                          # room for the station house
            w, d, lo, hi = 14.8, 5.2, 2.0, 7.4
            deck = [(x - w, y - d, lo), (x + w, y - d, lo), (x + w, y + d, hi), (x - w, y + d, hi)]
            m.loft([[(a, b, c - .5) for a, b, c in deck], deck], "grey")
            for k in range(4):                                    # the cells, just above the frame
                x0, x1 = x - w + .5 + k * 7.4, x - w + 7.1 + k * 7.4
                for j in (0, 1):
                    f0, f1 = .03 + j * .49, .48 + j * .49
                    p = lambda xx, f: (xx, y - d + 2 * d * f, lo + (hi - lo) * f + .25)
                    m.loft([[(a, b, c - .2) for a, b, c in (p(x0, f0), p(x1, f0), p(x1, f1), p(x0, f1))], [p(x0, f0), p(x1, f0), p(x1, f1), p(x0, f1)]], "cell" if (k + j) % 2 else "cell2")
            for s in (-9, 9):
                m.box((.8, .8, 5), (x + s, y + 1.5, 2.6), "dark")
    m.box((13, 8, 7), (50, 38, 4), "white")
    m.box((14, 9, 1), (50, 38, 8), "red")
    return [m.finish("body")]


def nuclear():
    m = Mesh()
    m.box((210, 130, 1.4), (0, 0, .3), "pad")
    def ring(x, y, r, z, n=22):
        return [(x + r * math.cos(i * 2 * math.pi / n), y + r * math.sin(i * 2 * math.pi / n), z) for i in range(n)]
    for x, y in ((-66, 26), (-10, 36)):                           # cooling towers
        shape = ((27, 7), (23.5, 22), (19.6, 42), (17.2, 62), (16.6, 76), (17.6, 92))
        m.loft([ring(x, y, r, z) for r, z in shape] + [ring(x, y, 16.4, 92), ring(x, y, 15.2, 78)], "concrete")
        m.tube(15.1, 15.1, (x, y, 77.6), (x, y, 78.4), "dark", 22)
        for i in range(0, 22, 2):                                 # the air inlet: slanted legs
            a, b = i * 2 * math.pi / 22, (i + 1) * 2 * math.pi / 22
            m.tube(.8, .8, (x + 28.5 * math.cos(a), y + 28.5 * math.sin(a), 1), (x + 26.6 * math.cos(b), y + 26.6 * math.sin(b), 7.6), "concrete2", 5)
        m.tube(29.5, 29.5, (x, y, 1), (x, y, 2.4), "water", 22)
    for x in (30, 70):                                            # two reactor buildings
        m.tube(13, 13, (x, -8, 1), (x, -8, 32), "concrete", 20)
        m.ball(13, (x, -8, 32), "white", .8, 20, 10)
        m.tube(13.5, 13.5, (x, -8, 30.5), (x, -8, 32), "concrete2", 20)
        m.box((14, 16, 17), (x, -28, 9), "white")
    m.box((92, 22, 21), (42, -46, 11), "glass")                   # turbine hall
    m.box((94, 24, 2), (42, -46, 22), "dark")
    m.box((92.4, 22.4, 3), (42, -46, 15), "white")
    m.tube(2.2, 1.6, (50, 8, 1), (50, 8, 74), "white", 12)        # vent stack
    m.tube(1.9, 1.8, (50, 8, 62), (50, 8, 66), "red", 12)
    m.box((30, 16, 11), (-56, -42, 6), "white")
    m.box((31, 17, 1.4), (-56, -42, 12), "dark")
    m.box((22, 12, 8), (-22, -46, 4.5), "tank")
    return [m.finish("body")]


def watertower():
    m = Mesh()
    m.tube(9, 9, (0, 0, 0), (0, 0, .8), "pad", 18)
    m.tube(4.2, 2.7, (0, 0, .5), (0, 0, 24), "white", 16)
    m.tube(2.7, 10.5, (0, 0, 24), (0, 0, 31), "white", 20)
    m.tube(10.5, 10.5, (0, 0, 31), (0, 0, 37), "white", 20)
    m.tube(10.75, 10.75, (0, 0, 32.6), (0, 0, 35), "cell2", 20)
    m.tube(10.9, 1.6, (0, 0, 37), (0, 0, 41), "grey", 20)
    m.tube(1.6, 1.4, (0, 0, 41), (0, 0, 42.4), "dark", 10)
    m.box((1.8, .8, 3.4), (0, -4.1, 2.4), "dark")
    return [m.finish("body")]


def substation():
    m = Mesh()
    m.box((96, 70, 1), (0, 0, .2), "pad")
    for x in (-30, 0, 30):                                        # transformers
        m.box((12, 8, 8.5), (x, -18, 5), "dark")
        m.box((13, 9, .9), (x, -18, 9.6), "grey")
        for s in (-1, 1):
            for k in range(4):
                m.box((1.1, 2.4, 6.6), (x - 4.2 + k * 2.8, -18 + s * 5.4, 4.6), "grey")
        m.tube(1.6, 1.6, (x - 5, -18, 12.6), (x + 5, -18, 12.6), "grey", 10)
        for k in (-3.5, 0, 3.5):
            m.tube(.9, .55, (x + k, -16, 10), (x + k, -16, 14.6), "copper", 8)
    for y, h in ((2, 21), (26, 21)):                              # steel portals
        for x in (-44, -15, 15, 44):
            for s in (-1.4, 1.4):
                m.tube(.45, .35, (x + s, y, 1), (x + s * .4, y, h), "steel", 5)
            for z in (6, 11, 16):
                m.tube(.25, .25, (x - 1.2, y, z), (x + 1.2, y, z + 2.4), "steel", 4)
        for s in (-.9, .9):
            m.tube(.4, .4, (-44, y + s, h), (44, y + s, h), "steel", 5)
        for x in range(-40, 41, 5):
            m.tube(.2, .2, (x, y - .9, h), (x + 2.5, y + .9, h), "steel", 4)
    for bay in (-30, 0, 30):                                      # insulators and conductors
        for k in (-7, 0, 7):
            for y in (2, 26):
                m.tube(.75, .75, (bay + k, y, 20.6), (bay + k, y, 17), "copper", 7)
            m.tube(.22, .22, (bay + k, 2, 17), (bay + k, 26, 17), "yellow", 4)
            m.tube(.22, .22, (bay + k, 2, 17), (bay + k * .5, -16, 14.6), "yellow", 4)
            m.tube(.7, .5, (bay + k, 14, 1), (bay + k, 14, 8.6), "copper", 7)
    m.box((16, 9, 6.5), (-36, -29, 4), "white")
    m.box((17, 10, 1), (-36, -29, 7.6), "red")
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
    only = args[args.index("--only") + 1].split(",") if "--only" in args else None
    kinds = [("turbine", turbine, 155), ("dam", dam, 150), ("refinery", refinery, 130),
                             ("solar", solar, 105), ("nuclear", nuclear, 140), ("tower", watertower, 44), ("substation", substation, 70), ("offshore", lambda: turbine(True), 155)]
    kinds += [(n, lambda f=f: f(Mesh), size) for n, f, size in more.SITES + more.LIBRARY]
    for name, make, size in kinds:
        if only and name not in only:
            continue
        obs = make()
        bpy.context.view_layer.update()
        parts = [mesh_json(o) for o in obs]
        top = max((o.matrix_world @ v.co).z for o in obs for v in o.data.vertices)
        wide = max(max(abs(c) for c in (o.matrix_world @ v.co)[:2]) for o in obs for v in o.data.vertices) * 2
        doc = {"schemaVersion": 1, "unit": "decimetre", "up": "z", "note": "A symbol for a type of site, modelled by Nordl in Blender. Not a copy of a real site and not to scale.",
               "kind": name, "height": round(top, 1), "width": round(wide, 1), "colors": list(COLORS.values()), "parts": parts}
        target = out / f"model-{name}-v1.json"
        target.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
        print(name, "triangles", sum(len(p["colors"]) for p in parts), "height", doc["height"], "width", doc["width"], "bytes", target.stat().st_size)
        if shots:
            shots.mkdir(parents=True, exist_ok=True)
            preview(obs, shots / f"{name}.png", size)
        for o in obs:
            bpy.data.objects.remove(o, do_unlink=True)


main()
