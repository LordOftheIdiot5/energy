"""More 3D symbols for the World map, used by blender_map_models.py (run that file, not this one).

SITES stand on real sites of the map. So do battery, hydrogen and tidal from LIBRARY, where a project list names them; the rest of
LIBRARY is for things a user can place later, and the map never puts those on a real location. Every function gets the Mesh class and returns its finished objects.
"""
import math

TAU = 2 * math.pi


# ------------------------------------------------------------------ shared pieces
def ring(x, y, r, z, n=20):
    return [(x + r * math.cos(i * TAU / n), y + r * math.sin(i * TAU / n), z) for i in range(n)]


def hall(m, size, at, wall="white", roof="dark", stripe=None):
    """A building standing on the ground at (x, y), with a thin roof and an optional coloured band."""
    (w, d, h), (x, y) = size, at
    m.box((w, d, h), (x, y, h / 2 + .8), wall)
    m.box((w + 1.4, d + 1.4, 1.2), (x, y, h + 1.2), roof)
    if stripe:
        m.box((w + .5, d + .5, h * .16), (x, y, h * .74), stripe)


def gable(m, size, at, wall="white", roof="red"):
    (w, d, h), (x, y) = size, at
    m.box((w, d, h), (x, y, h / 2 + .8), wall)
    a, b, z = w / 2 + .8, d / 2 + .8, h + .8
    m.loft([[(x - a, y - b, z), (x - a, y + b, z), (x - a, y, z + d * .45)], [(x + a, y - b, z), (x + a, y + b, z), (x + a, y, z + d * .45)]], roof)


def stack(m, x, y, h, r=2.2, color="white", band="red"):
    m.tube(r * 1.25, r * .85, (x, y, .5), (x, y, h), color, 14)
    for k in (.94, .8):
        m.tube(r * .96, r * .94, (x, y, h * k), (x, y, h * k + h * .05), band, 14)


def tank(m, x, y, r, h, color="tank", roof="grey"):
    m.tube(r, r, (x, y, .8), (x, y, h), color, 20)
    m.tube(r, r * .12, (x, y, h), (x, y, h + r * .2), roof, 20)


def cooling(m, x, y, s=1.0):
    shape = ((27, 7), (23.5, 22), (19.6, 42), (17.2, 62), (16.6, 76), (17.6, 92))
    m.loft([ring(x, y, r * s, z * s) for r, z in shape] + [ring(x, y, 16.4 * s, 92 * s), ring(x, y, 15.2 * s, 78 * s)], "concrete")
    m.tube(15.1 * s, 15.1 * s, (x, y, 77.6 * s), (x, y, 78.4 * s), "dark", 20)
    for i in range(0, 20, 2):
        a, b = i * TAU / 20, (i + 1) * TAU / 20
        m.tube(.9 * s, .9 * s, (x + 28.5 * s * math.cos(a), y + 28.5 * s * math.sin(a), .8), (x + 26.6 * s * math.cos(b), y + 26.6 * s * math.sin(b), 7.6 * s), "concrete2", 5)


def basin(m, x, y, r, water="water", bridge=True):
    """A round settling tank with a walkway over it."""
    m.tube(r, r, (x, y, .5), (x, y, 5), "concrete", 22)
    m.tube(r - 1.4, r - 1.4, (x, y, 5), (x, y, 5.15), water, 22)
    m.tube(1.6, 1.6, (x, y, 5), (x, y, 7.6), "grey", 10)
    if bridge:
        m.box((r, 1.5, .8), (x + r / 2, y, 7), "steel")
        m.box((r, .3, 1.2), (x + r / 2, y + .7, 8), "yellow")


def pool(m, size, at, water="water", lanes=1):
    (w, d), (x, y) = size, at
    m.box((w, d, 5), (x, y, 2.8), "concrete")
    lw = (d - 1.2) / lanes
    for k in range(lanes):
        m.box((w - 2.4, lw - 1.2, .3), (x, y - d / 2 + .6 + lw * (k + .5), 5.3), water)


def tree(m, x, y, s=1.0):
    m.tube(.6 * s, .5 * s, (x, y, .3), (x, y, 3 * s), "wood", 5)
    m.tube(3.2 * s, .2, (x, y, 2.4 * s), (x, y, 11 * s), "leaf", 7)


def sea(m, r):
    m.tube(r, r, (0, 0, -.6), (0, 0, .5), "water", 28)
    for k, f in enumerate((.55, .8)):
        for i in range(5):
            a = i * TAU / 5 + k * .7
            m.box((r * .16, .9, .25), (r * f * math.cos(a), r * f * math.sin(a), .6), "foam")


def transformer(m, x, y, s=1.0):
    m.box((9 * s, 6 * s, 6.5 * s), (x, y, 3.6 * s + .5), "dark")
    for k in (-1, 1):
        m.box((8 * s, 1.6 * s, 5 * s), (x, y + k * 3.9 * s, 3.2 * s + .5), "grey")
    for k in (-2.6, 0, 2.6):
        m.tube(.7 * s, .45 * s, (x + k * s, y, 7 * s), (x + k * s, y, 10.6 * s), "copper", 7)


def steam(m, x, y, z, s=1.0):
    """A soft plume: overlapping puffs that grow and drift to one side."""
    for dx, dy, dz, r in ((0, 0, 0, 2.6), (1.4, .6, 3, 3.3), (4.2, -.4, 5.4, 3.9), (3.4, 1.8, 8.8, 3.6), (7.8, .6, 9.4, 4.6), (11.8, -.8, 12.6, 4.2), (9, 2, 14.4, 3.4)):
        m.ball(r * s, (x + dx * s, y + dy * s, z + dz * s), "foam", .82, 9, 6)


def truck(m, x, y, color="white"):
    m.box((9, 3, 3.4), (x, y, 3), color)
    m.box((2.6, 3, 3), (x + 6.2, y, 2.6), "red")
    for k in (-3, 2, 6):
        m.box((1.5, 3.3, 1.3), (x + k, y, 1.1), "black")


# ------------------------------------------------------------------ on real sites
def hydro(M):
    m = M()
    ridge = [(-75, 58), (-40, 74), (0, 80), (40, 76), (75, 60)]
    m.loft([[(x, -2, 2), (x, 14, h * .45), (x, 36, h), (x, 62, h * .92), (x, 70, -1), (x, -2, -1)] for x, h in ridge], "grass")
    m.box((150, 40, 1.4), (0, -20, .2), "pad")
    m.loft([[(-75, -70, 1), (75, -70, 1), (75, -38, 1), (-75, -38, 1)], [(-75, -70, -1), (75, -70, -1), (75, -38, -1), (-75, -38, -1)]], "water")
    for x in (-22, 0, 22):                                                          # penstocks down the hillside
        m.tube(3.1, 3.1, (x, 40, 80), (x, 12, 37), "steel", 12)
        m.tube(3.1, 3.1, (x, 12, 37), (x, -12, 7), "steel", 12)
        for f in (.2, .55, .9):
            m.box((8.5, 3, 5), (x, 12 - 24 * f, 37 - 30 * f - 3), "concrete")
        m.box((9, 5, 5), (x, -34.5, 2.4), "dark")                                    # outlets with rushing water
        m.box((8, 14, .7), (x, -44, 1.2), "foam")
    m.box((70, 12, 9), (0, 42, 82), "concrete")                                     # intake house on top
    m.box((72, 14, 1.4), (0, 42, 87), "dark")
    hall(m, (76, 20, 19), (0, -22), "white", "red")
    for x in range(-32, 33, 8):
        m.box((4.6, 1, 9), (x, -32.2, 11), "glass")
    transformer(m, 52, -20, 1.1)
    for x, y in ((-56, -12), (-64, -22), (-50, -26)):
        tree(m, x, y, 1.1)
    return [m.finish("body")]


def gas(M):
    m = M()
    m.box((180, 120, 1.4), (0, 0, .2), "pad")
    for x in (-48, 10):                                                             # two units: turbine hall, heat recovery, stack
        hall(m, (38, 44, 21), (x, -26), "white", "dark", "cell2")
        m.box((16, 12, 12), (x - 12, -42 - 10, 7), "grey")                          # air intake
        m.box((17, 1.2, 9), (x - 12, -58.4, 7.6), "dark")
        m.loft([[(x - 6, -4, 3), (x + 6, -4, 3), (x + 6, -4, 13), (x - 6, -4, 13)], [(x - 10, 6, 1), (x + 10, 6, 1), (x + 10, 6, 29), (x - 10, 6, 29)]], "steel")
        m.box((20, 26, 30), (x, 19, 16), "steel")
        for z in (9, 17, 25):
            m.box((21, 27, 1), (x, 19, z), "dark")
        stack(m, x, 40, 64, 3.4, "white", "red")
    m.box((40, 60, 3), (65, 12, 19), "grey")                                        # air-cooled condenser on legs
    for x in (49, 65, 81):
        for y in (-14, 12, 38):
            m.box((1.8, 1.8, 18), (x, y, 9.6), "dark")
    for x in (55, 75):
        for y in (-7, 12, 31):
            m.tube(7.6, 7.6, (x, y, 20.5), (x, y, 23.5), "white", 16)
            m.tube(6.5, 6.5, (x, y, 23.5), (x, y, 23.8), "dark", 16)
    for y in (-46, -36):
        m.tube(1.3, 1.3, (30, y, 5), (88, y, 5), "yellow", 8)
        for x in (38, 58, 78):
            m.box((1.4, 1.4, 5), (x, y, 2.8), "dark")
    m.box((13, 9, 8), (80, -50, 5), "tank")
    return [m.finish("body")]


def coal(M):
    m = M()
    m.box((210, 135, 1.4), (0, 0, .2), "pad")
    cooling(m, -68, 28, .92)
    hall(m, (40, 34, 58), (-6, 18), "steel", "dark", "cell2")                       # boiler house
    m.box((30, 26, 10), (-6, 18, 64), "grey")
    hall(m, (62, 26, 24), (-6, -16), "white", "dark")                               # turbine hall
    for x in range(-32, 21, 8):
        m.box((4.6, 1, 9), (x, -29.2, 14), "glass")
    m.box((28, 24, 26), (32, 18, 14), "grey")                                       # dust filter
    for x in (24, 32, 40):
        m.tube(4.6, 1, (x, 6.5, 13), (x, 6.5, 3), "dark", 8)
    stack(m, 60, 18, 118, 4.4, "concrete", "red")
    for x, y, r, h in ((62, -40, 24, 17), (30, -48, 17, 12)):                       # coal heaps
        m.tube(r, .6, (x, y, .8), (x, y, h), "black", 11)
    m.tube(1.9, 1.9, (62, -40, 24), (16, 10, 56), "yellow", 6)                      # conveyor
    for f in (.25, .55, .8):
        x, y, z = 62 - 46 * f, -40 + 50 * f, 24 + 32 * f
        for s in (-3, 3):
            m.tube(.6, .6, (x + s, y, .8), (x, y, z), "dark", 5)
    m.tube(.9, .9, (62, -40, .8), (62, -40, 25), "yellow", 6)
    transformer(m, -48, -32, 1.1)
    transformer(m, -64, -32, 1.1)
    return [m.finish("body")]


def bio(M):
    m = M()
    m.box((150, 105, 1.4), (0, 0, .2), "grass")
    m.box((120, 84, 1.6), (4, -2, .3), "pad")
    hall(m, (32, 30, 40), (2, 12), "leaf", "dark")                                  # boiler house
    hall(m, (48, 22, 18), (0, -16), "wood", "leaf")
    for x in (-16, -5, 6, 17):
        m.box((6, 1, 8), (x, -27.2, 10), "glass")
    stack(m, 30, 18, 66, 2.8, "white", "leaf")
    for x in (-42, -28):                                                            # chip silos
        m.tube(6, 6, (x, 24, .8), (x, 24, 30), "steel", 16)
        m.tube(6, .8, (x, 24, 30), (x, 24, 35), "grey", 16)
    m.tube(1.5, 1.5, (-46, -12, 9), (-35, 24, 34), "yellow", 6)
    m.tube(17, 1, (-46, -18, .8), (-46, -18, 13), "wood", 11)                       # wood chips
    for row, n in ((0, 5), (1, 4), (2, 3)):                                         # logs
        for i in range(n):
            y = -40 + (i + row / 2) * 5
            m.tube(2.4, 2.4, (38, y, 3.2 + row * 4.2), (62, y, 3.2 + row * 4.2), "wood", 8)
            m.tube(1.9, 1.9, (37.8, y, 3.2 + row * 4.2), (62.2, y, 3.2 + row * 4.2), "tank", 8)
    truck(m, 48, 10, "leaf")
    for x, y in ((-66, 38), (-68, 8), (68, 40), (54, 42), (68, 22)):
        tree(m, x, y, 1.2)
    return [m.finish("body")]


def geothermal(M):
    m = M()
    m.box((160, 110, 1.4), (0, 0, .2), "grass")
    m.box((74, 44, 1.6), (26, -14, .3), "pad")
    hall(m, (46, 22, 17), (18, -18), "white", "cell")
    for x in (2, 12, 22, 32):
        m.box((5.4, 1, 7), (x, -29.2, 9), "glass")
    for x in (46, 57):                                                              # fan cooling cells
        m.box((9.6, 24, 13), (x, -14, 7.4), "concrete")
        for y in (-20, -8):
            m.tube(4.2, 3.6, (x, y, 14), (x, y, 18), "grey", 14)
            if (x, y) in ((46, -20), (57, -8)):
                steam(m, x, y, 19)
    wells = ((-60, 30), (-30, 40), (4, 34), (-58, -14))
    for x, y in wells:                                                              # wells, silver pipes with expansion loops
        m.box((12, 12, 1.6), (x, y, 1), "concrete2")
        m.tube(2.3, 2.3, (x, y, 1), (x, y, 9), "red", 10)
        m.tube(3.2, 3.2, (x, y, 9), (x, y, 10.4), "yellow", 10)
        m.tube(4.6, 4.6, (x + 7, y - 7, 1), (x + 7, y - 7, 13), "steel", 14)        # silencer with steam
        steam(m, x + 7, y - 7, 14, .9)
    m.tube(1.7, 1.7, (-60, 26, 5), (-60, 8, 5), "steel", 9)
    m.tube(1.7, 1.7, (-30, 36, 5), (-30, 8, 5), "steel", 9)
    m.tube(1.7, 1.7, (4, 30, 5), (4, 8, 5), "steel", 9)
    m.tube(1.7, 1.7, (-58, -10, 5), (-58, 8, 5), "steel", 9)
    m.tube(2.3, 2.3, (-62, 8, 5), (16, 8, 5), "steel", 9)
    m.tube(2.3, 2.3, (16, 9, 5), (16, -8, 5), "steel", 9)
    for x in range(-54, 16, 14):
        m.box((1.4, 5, 4), (x, 8, 2.2), "dark")
    m.loft([ring(-28, -28, 14, .9, 14), ring(-28, -28, 14, 1.4, 14)], "cell2")      # warm pond
    return [m.finish("body")]


def lng(M):
    m = M()
    m.box((190, 76, 1.6), (0, 26, .4), "pad")
    m.box((190, 62, 1), (0, -43, -.2), "water")
    for x in (-66, -14, 38):                                                        # domed storage tanks
        m.tube(21, 21, (x, 34, .8), (x, 34, 30), "white", 26)
        m.tube(21.5, 21.5, (x, 34, 28), (x, 34, 30.4), "concrete2", 26)
        m.ball(21, (x, 34, 30), "white", .36, 26, 10)
        m.box((7, 7, 3), (x, 34, 38.5), "grey")
        m.tube(.8, .8, (x + 21.8, 34, .8), (x + 21.8, 34, 34), "yellow", 6)
        m.tube(.8, .8, (x + 21.8, 34, 34), (x + 3, 34, 39), "yellow", 6)
    for x in (72, 84):
        m.tube(4, 4, (x, 40, 1), (x, 40, 38 if x == 72 else 28), "steel", 14)
        m.ball(4, (x, 40, 38 if x == 72 else 28), "steel", .7, 14, 6)
    hall(m, (26, 14, 10), (76, 14), "white", "cell")
    for y in (6, 9, 12):
        m.tube(1, 1, (-84, y, 5), (60, y, 5), "steel" if y != 9 else "yellow", 7)
    m.box((9, 30, 1.8), (-8, -10, 4.4), "concrete2")                                # jetty and loading arms
    m.box((44, 7, 1.8), (-8, -24, 4.4), "concrete2")
    for x in (-26, -8, 10):
        m.tube(1.2, 1.2, (x, -24, -.5), (x, -24, 4), "dark", 7)
    for x in (-14, -8, -2):
        m.tube(.8, .8, (x, -24, 5), (x, -24, 19), "red", 7)
        m.tube(.7, .7, (x, -24, 19), (x, -36, 13), "red", 7)
    hull = lambda k, z: [(-72 * k, -46, z), (-66 * k, -46 - 12 * k, z), (50 * k, -46 - 12 * k, z), (68 * k, -46, z), (50 * k, -46 + 12 * k, z), (-66 * k, -46 + 12 * k, z)]
    m.loft([hull(.93, .2), hull(1, 9), hull(1, 11)], "red")
    m.loft([hull(.98, 11), hull(.98, 12.2)], "concrete2")
    for x in (-32, -9, 14, 37):                                                     # ship with ball tanks
        m.ball(9.6, (x, -46, 14.5), "white", 1, 18, 10)
        m.tube(10.2, 10.2, (x, -46, 12), (x, -46, 14), "grey", 18)
    m.box((10, 18, 17), (-56, -46, 20), "white")
    m.box((10.5, 18.5, 2.4), (-56, -46, 26), "glass")
    m.tube(2.4, 2, (-64, -46, 12), (-64, -46, 31), "cell", 10)
    return [m.finish("body")]


def gasplant(M):
    m = M()
    m.box((150, 105, 1.4), (0, 0, .2), "pad")
    for x, r, h, c in ((-50, 3.8, 46, "steel"), (-37, 5, 58, "steel"), (-23, 3, 40, "white"), (-12, 4, 50, "steel")):
        m.tube(r + 1.2, r + .4, (x, 24, .8), (x, 24, 6), "concrete", 14)
        m.tube(r, r, (x, 24, 6), (x, 24, h), c, 14)
        m.ball(r, (x, 24, h), c, .7, 14, 6)
        for k in (1, 2, 3):
            z = 6 + (h - 6) * k / 4
            m.tube(r + 1.4, r + 1.4, (x, 24, z), (x, 24, z + .9), "yellow", 14)
    for y in (-2, 8):                                                               # pipe rack
        for x in range(-56, 60, 18):
            m.box((1.2, 1.2, 10), (x, y, 5.6), "dark")
    for k, c in enumerate(("yellow", "steel", "yellow", "rust")):
        m.tube(1.1, 1.1, (-60, -1 + k * 2.9, 11.2), (60, -1 + k * 2.9, 11.2), c, 7)
    for x in (18, 38, 58):                                                          # gas spheres
        m.ball(8, (x, 28, 13), "white", 1, 16, 9)
        for a in range(6):
            c, s = math.cos(a * TAU / 6), math.sin(a * TAU / 6)
            m.tube(.7, .7, (x + 7 * c, 28 + 7 * s, .8), (x + 7 * c, 28 + 7 * s, 12), "dark", 5)
    for x in (-50, -28, -6):                                                        # compressor houses
        gable(m, (17, 20, 9), (x, -28), "cell2", "grey")
        m.tube(1.5, 1.3, (x, -22, 12), (x, -22, 25), "steel", 10)
    for y in (-20, -29, -38):                                                       # bullets
        m.tube(3.4, 3.4, (18, y, 5.6), (48, y, 5.6), "white", 14)
        for x in (18, 48):
            m.ball(3.4, (x, y, 5.6), "white", 1, 14, 8)
        for x in (24, 42):
            m.box((2, 6, 4), (x, y, 2.4), "concrete")
    m.tube(1.2, .8, (66, -40, .8), (66, -40, 60), "steel", 8)
    m.tube(2.0, .15, (66, -40, 60), (69, -40, 70), "flame", 8)
    return [m.finish("body")]


def waterworks(M):
    m = M()
    m.box((150, 100, 1.4), (0, 0, .2), "grass")
    m.box((70, 26, 1.6), (-30, -34, .3), "pad")
    for x in (-52, -14):
        basin(m, x, 24, 17)
    for y in (9, 25, 41):
        pool(m, (52, 13), (42, y), "cell2", 1)
        m.box((52, 1.2, 1), (42, y + 6.4, 6), "steel")
    gable(m, (58, 20, 15), (-32, -30), "white", "cell")                             # filter hall
    for x in range(-56, -7, 8):
        m.box((4.6, 1, 8), (x, -40.4, 8.4), "glass")
    for x in (22, 50):                                                              # clean-water tanks
        tank(m, x, -26, 12, 13, "white", "cell2")
        m.tube(12.2, 12.2, (x, -26, 9), (x, -26, 11), "cell2", 20)
    m.tube(1.8, 1.8, (-4, -26, 4), (12, -26, 4), "cell2", 10)
    m.tube(1.8, 1.8, (-33, 7, 3), (-33, -18, 3), "cell2", 10)
    for x, y in ((-70, 42), (-70, -8), (-34, 44), (70, -42), (6, -6), (70, -4)):
        tree(m, x, y, 1.1)
    return [m.finish("body")]


def wastewater(M):
    m = M()
    m.box((165, 110, 1.4), (0, 0, .2), "grass")
    m.box((150, 96, 1.5), (0, 0, .3), "pad")
    for x, y in ((-54, 28), (-16, 28), (-54, -8), (-16, -8)):
        basin(m, x, y, 16, "murk" if y < 0 else "water")
    pool(m, (52, 44), (42, 22), "murk", 4)                                          # aeration lanes
    for i in range(4):
        for x in (24, 36, 48, 60):
            m.box((3, 1.6, .25), (x, 22 - 22 + .6 + 10.7 * (i + .5), 5.6), "foam")
    for x in (24, 46):                                                              # egg-shaped digesters
        shape = ((3, 1), (7.4, 6), (9.4, 13), (8.8, 20), (6, 26), (2.6, 30))
        m.loft([ring(x, -22, r, z, 18) for r, z in shape], "steel")
        m.tube(3.4, 3.4, (x, -22, 29.5), (x, -22, 31), "dark", 14)
    m.box((26, 3, 1.4), (35, -22, 32), "yellow")
    m.ball(9, (64, -30, 6), "tank", .9, 16, 9)                                      # biogas
    hall(m, (40, 14, 11), (-40, -40), "white", "leaf")
    for x in (-54, -45, -36, -27):
        m.box((4.6, 1, 5), (x, -47.2, 6.6), "glass")
    return [m.finish("body")]


def desalination(M):
    m = M()
    m.box((170, 74, 1.5), (0, 20, .3), "sand")
    m.box((170, 48, 1), (0, -41, -.2), "water")
    for x in (-52, -12):                                                            # membrane halls with open fronts
        hall(m, (34, 34, 15), (x, 30), "white", "cell")
        m.box((29, 1, 10), (x, 12.7, 7), "dark")
        for z in (4, 7, 10):
            for k in range(7):
                m.tube(1.1, 1.1, (x - 12 + k * 4, 12.4, z), (x - 12 + k * 4, 9.4, z), "cell2" if k % 2 else "white", 8)
    for x, r in ((26, 13), (56, 13)):
        tank(m, x, 38, r, 15, "white", "grey")
        m.tube(r + .2, r + .2, (x, 38, 11), (x, 38, 13), "cell2", 20)
    for x in (22, 32, 42, 52, 62):                                                  # pressure filters
        m.tube(3.4, 3.4, (x, 10, 3), (x, 10, 12), "steel", 12)
        m.ball(3.4, (x, 10, 12), "steel", .7, 12, 6)
    m.tube(1.4, 1.4, (-72, 5, 4), (68, 5, 4), "cell2", 9)
    for x, c in ((-30, "leaf"), (-20, "leaf"), (36, "rust")):                       # intake and outfall into the sea
        m.tube(2.4, 2.4, (x, 4, 4), (x, -22, 4), c, 12)
        m.tube(2.4, 2.4, (x, -22, 4.2), (x, -46, .6), c, 12)
    m.box((26, 13, 5), (-25, -20, 2.4), "concrete")
    m.box((20, 9, 8), (-25, -20, 8), "white")
    m.box((21, 10, 1), (-25, -20, 12.4), "cell")
    return [m.finish("body")]


def pumping(M):
    m = M()
    m.box((74, 50, 1.2), (0, 0, .2), "grass")
    m.box((60, 34, 1.4), (0, -2, .3), "pad")
    gable(m, (32, 18, 11), (0, 6), "brick", "dark")
    for x in (-10, 0, 10):
        m.box((5, .8, 6), (x, -3.3, 6.4), "glass")
        m.tube(2.1, 2.1, (x, -3, 3.4), (x, -14, 3.4), "cell2", 12)                  # pipes with valves
        m.tube(3, 3, (x, -9, 3.4), (x, -10.2, 3.4), "dark", 12)
        m.tube(.35, .35, (x, -9.6, 5), (x, -9.6, 8), "red", 6)
        m.tube(1.7, 1.7, (x, -9.6, 7.8), (x, -9.6, 8.3), "red", 12)
    m.tube(2.9, 2.9, (-28, -14, 3.6), (28, -14, 3.6), "cell2", 14)
    for x in (-22, 22):
        m.box((3, 7, 3), (x, -14, 2), "concrete")
    m.box((5, 4, 6), (23, 8, 3.6), "grey")
    tree(m, -30, 16, .9)
    tree(m, 31, 18, .8)
    return [m.finish("body")]


def datacentre(M):
    m = M()
    m.box((180, 125, 1.4), (0, 0, .2), "grass")
    m.box((168, 112, 1.5), (0, 0, .3), "pad")
    for y in (30, -14):                                                             # two halls with rooftop coolers
        hall(m, (116, 34, 17), (-20, y), "white", "grey")
        m.box((116.6, 34.6, 3.4), (-20, y, 13.4), "cell")
        for k in range(12):
            m.box((3.6, .8, 6), (-73 + k * 9.6, y - 17.2, 6), "glass")
        for k in range(9):
            for s in (-8, 8):
                x = -70 + k * 12.5
                m.box((9.4, 11, 4.4), (x, y + s, 21), "steel")
                m.tube(3.6, 3.6, (x, y + s, 23.2), (x, y + s, 23.8), "dark", 12)
    for k in range(5):                                                              # backup generators
        y = 42 - k * 12
        m.box((17, 7, 7.4), (54, y, 4.6), "leaf")
        m.tube(.9, .9, (60, y, 8), (60, y, 14), "dark", 8)
    for y in (36, 18, 0):
        transformer(m, 75, y, .95)
    for y in (-26, 46):                                                             # power line in
        m.tube(.6, .5, (75, y, .8), (75, y, 21), "steel", 6)
    m.tube(.6, .6, (75, -26, 21), (75, 46, 21), "steel", 6)
    hall(m, (32, 15, 10), (-58, -45), "glass", "dark")                              # office
    for k in range(9):
        m.box((3.4, 6, 2), (-30 + k * 6, -47, 2), ("white", "red", "cell2", "dark")[k % 4])
    for x in (30, 44, 58, 72):
        tree(m, x, -50, 1)
    return [m.finish("body")]


def gauge(M):
    """A river station: hut over the bank, staff gauge, cable across the river."""
    m = M()
    m.loft([[(-32, y, 6), (-13, y, 6), (-7, y, .4), (7, y, .4), (13, y, 6), (32, y, 6), (32, y, -1), (-32, y, -1)] for y in (-24, 0, 24)], "grass")
    m.loft([[(-10.6, y, 2.8), (10.6, y, 2.8), (10.6, y, 2.2), (-10.6, y, 2.2)] for y in (-24.1, 24.1)], "water")
    for x, y in ((-3, -14), (4, -2), (-5, 9), (2, 18)):
        m.box((5, .7, .2), (x, y, 2.95), "foam")
    m.tube(2.2, 2.2, (-13, 2, 1), (-13, 2, 9), "concrete", 12)
    m.box((8, 7, 7.4), (-15, 2, 12), "white")
    m.box((9.4, 8.4, 1), (-15, 2, 16.2), "red")
    m.box((.6, 2.6, 5), (-10.8, 2, 11), "dark")
    for k in range(6):                                                              # staff gauge
        m.box((1.4, .5, 1.3), (-8.4, -6, 1.5 + k * 1.3), "white" if k % 2 else "red")
    m.tube(.45, .35, (-20, 2, 6), (-20, 2, 27), "steel", 6)
    m.loft([[(-24, .5, 21), (-16.5, .5, 21), (-16.5, 3.6, 25), (-24, 3.6, 25)], [(-24, .5, 21.5), (-16.5, .5, 21.5), (-16.5, 3.6, 25.5), (-24, 3.6, 25.5)]], "cell")
    for x in (-24, 20):
        m.tube(.7, .6, (x, 14, 5.5), (x, 14, 15), "wood", 6)
    m.tube(.22, .22, (-24, 14, 14.6), (20, 14, 14.6), "dark", 5)
    m.box((3, 2, 1.6), (1, 14, 13.6), "yellow")
    m.tube(.15, .15, (1, 14, 13), (1, 14, 3), "dark", 4)
    for x, y in ((24, -12), (27, 4), (-27, -14)):
        m.tube(.6, .5, (x, y, 5.5), (x, y, 8), "wood", 5)
        m.tube(3, .2, (x, y, 7.6), (x, y, 16), "leaf", 7)
    return [m.finish("body")]


# ------------------------------------------------------------------ the building library
def factory(M):
    m = M()
    m.box((160, 100, 1.4), (0, 0, .2), "pad")
    m.box((100, 56, 17), (-18, 12, 9.3), "brick")
    for k in range(5):                                                              # saw-tooth roof
        x = -68 + k * 20
        m.loft([[(x, y, 17.8), (x + 20, y, 17.8), (x + 1.5, y, 29)] for y in (-16.6, 40.6)], "grey")
        m.loft([[(x + .1, y, 19), (x + .9, y, 28), (x - .5, y, 28), (x - .9, y, 19)] for y in (-14, 38)], "glass")
    for x in range(-60, 27, 14):
        m.box((8, 1, 8), (x, -16.6, 9), "glass")
    hall(m, (32, 30, 24), (54, 20), "white", "cell")
    stack(m, 56, 42, 58, 2.8, "brick", "white")
    for x in (44, 54, 64):
        m.box((7, 1.2, 9), (x, 4.6, 5.4), "dark")
    for x, c in ((-50, "white"), (-20, "yellow"), (10, "white")):
        truck(m, x, -34, c)
    for x in (44, 58):                                                              # finished transformers
        transformer(m, x, -32, 1)
    return [m.finish("body")]


def battery(M):
    m = M()
    m.box((120, 84, 1.4), (0, 0, .2), "pad")
    for r in range(4):
        y = 28 - r * 17
        for c in range(4):
            x = -44 + c * 20
            m.box((16, 7.4, 8), (x, y, 5), "white")
            m.box((16.3, 7.7, 1.2), (x, y, 7.4), "leaf")
            for k in (-5, 0, 5):
                m.box((3.8, .5, 4.6), (x + k, y - 3.8, 4), "grey")
            m.box((11, 5, 1.4), (x, y, 9.6), "steel")
            for k in (-3, 3):
                m.tube(1.9, 1.9, (x + k, y, 10.3), (x + k, y, 10.7), "dark", 10)
        m.box((7, 6, 6.4), (33, y, 4.2), "cell2")                                   # inverter
        m.tube(.5, .5, (-52, y + 5.4, 1.6), (38, y + 5.4, 1.6), "copper", 6)
    for y in (18, -10):
        transformer(m, 49, y, 1.05)
    for y in (-26, 34):
        m.tube(.6, .5, (49, y, .8), (49, y, 20), "steel", 6)
    m.tube(.6, .6, (49, -26, 20), (49, 34, 20), "steel", 6)
    return [m.finish("body")]


def hydrogen(M):
    m = M()
    m.box((150, 100, 1.4), (0, 0, .2), "pad")
    hall(m, (62, 40, 18), (-36, 18), "white", "cell2", "leaf")
    m.box((52, 1, 12), (-36, -2.4, 7.6), "dark")
    for k in range(6):                                                              # electrolyser stacks in the open front
        x = -57 + k * 8.4
        m.tube(3, 3, (x, -2, 5), (x, -8, 5), "cell2", 12)
        m.tube(3.5, 3.5, (x, -7.4, 5), (x, -8.4, 5), "steel", 12)
        m.tube(3.5, 3.5, (x, -2.4, 5), (x, -3.2, 5), "steel", 12)
    for k in range(4):                                                              # long pressure tanks
        y = 38 - k * 12
        m.tube(4.4, 4.4, (16, y, 7), (62, y, 7), "white", 16)
        for x in (16, 62):
            m.ball(4.4, (x, y, 7), "white", 1, 16, 8)
        m.tube(4.55, 4.55, (36, y, 7), (42, y, 7), "leaf", 16)
        for x in (23, 55):
            m.box((2.4, 8, 5), (x, y, 2.8), "concrete")
    m.ball(10, (54, -26, 14), "white", 1, 18, 10)
    m.tube(10.3, 10.3, (54, -26, 13.2), (54, -26, 14.8), "leaf", 18)
    for a in range(6):
        c, s = math.cos(a * TAU / 6), math.sin(a * TAU / 6)
        m.tube(.8, .8, (54 + 8.8 * c, -26 + 8.8 * s, .8), (54 + 8.8 * c, -26 + 8.8 * s, 13), "dark", 5)
    tank(m, 22, -28, 8.5, 14, "cell2", "white")                                     # water
    for z in (4, 7):
        m.tube(1, 1, (-60, -14, z), (44, -14, z), "yellow" if z == 7 else "cell2", 8)
    for x in range(-56, 42, 16):
        m.box((1.2, 1.2, 8), (x, -14, 4.6), "dark")
    transformer(m, -56, -32, 1.1)
    transformer(m, -38, -32, 1.1)
    return [m.finish("body")]


def smr(M):
    m = M()
    m.box((140, 96, 1.4), (0, 0, .2), "grass")
    m.box((124, 82, 1.5), (0, 0, .3), "pad")
    for x in (-34, 0, 34):                                                          # three small reactors in a row
        m.tube(11.5, 11.5, (x, 16, .8), (x, 16, 19), "concrete", 20)
        m.ball(11.5, (x, 16, 19), "white", .75, 20, 9)
        m.tube(11.8, 11.8, (x, 16, 17.4), (x, 16, 19.2), "leaf", 20)
        m.box((10, 9, 9), (x, 1, 5.3), "white")
    hall(m, (96, 18, 15), (0, -13), "glass", "dark")
    m.box((96.6, 18.6, 3), (0, -13, 11), "white")
    for k in range(6):                                                              # dry cooling instead of tall towers
        x = -46 + k * 14
        m.box((12.6, 13, 8), (x, 34, 6), "steel")
        m.tube(4.6, 4.6, (x, 34, 10), (x, 34, 11.4), "dark", 14)
    m.tube(1.3, 1, (54, 14, .8), (54, 14, 38), "white", 10)
    m.tube(1.3, 1.2, (54, 14, 32), (54, 14, 35), "red", 10)
    hall(m, (26, 12, 9), (-42, -34), "white", "leaf")
    transformer(m, 20, -33, 1)
    transformer(m, 36, -33, 1)
    for x, y in ((-64, 40), (-64, 4), (64, 40), (64, -8), (64, -40), (-10, -42)):
        tree(m, x, y, 1)
    return [m.finish("body")]


def converter(M):
    """HVDC converter station: two tall valve halls where a long cable meets the normal grid."""
    m = M()
    m.box((160, 105, 1.4), (0, 0, .2), "pad")
    for x in (-34, 22):
        hall(m, (44, 34, 32), (x, 22), "steel", "dark", "cell")
        for k in (-13, 0, 13):                                                      # wall bushings
            m.tube(1.2, .7, (x + k, 5, 16), (x + k, -7, 22), "copper", 8)
            m.ball(1.5, (x + k, -7, 22), "steel", 1, 8, 6)
            transformer(m, x + k, -14, 1.05)
            m.tube(.25, .25, (x + k, -7, 22), (x + k, -14, 11.6), "yellow", 4)
    hall(m, (18, 22, 15), (-6, 24), "white", "red")
    for x in range(-66, 67, 22):                                                    # portals to the grid
        for s in (-1.4, 1.4):
            m.tube(.55, .4, (x + s, -38, .8), (x + s * .4, -38, 25), "steel", 5)
    for s in (-.9, .9):
        m.tube(.45, .45, (-66, -38 + s, 25), (66, -38 + s, 25), "steel", 5)
    for x in range(-55, 56, 11):
        m.tube(.8, .8, (x, -38, 24.6), (x, -38, 20), "copper", 7)
    for y in (4, 18, 32):                                                           # smoothing coils
        for k in (-5, 0, 5):
            m.tube(.5, .5, (62 + k * .6, y + k * .6, .8), (62 + k * .6, y + k * .6, 9), "white", 6)
        m.tube(5.4, 5.4, (62, y, 9), (62, y, 19), "tank", 16)
        m.tube(5.9, 5.9, (62, y, 13), (62, y, 14.4), "dark", 16)
    return [m.finish("body")]


def pylon(M):
    m = M()
    levels = ((0, 6.2), (14, 4.3), (26, 2.8), (36, 1.9), (46, 1.6), (56, 1.3), (62, .5))
    corners = lambda z, r: [(r * a, r * b, z) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        m.box((2.6, 2.6, 1.6), (6.2 * a, 6.2 * b, .6), "concrete")
    for (z0, r0), (z1, r1) in zip(levels, levels[1:]):
        p, q = corners(z0, r0), corners(z1, r1)
        for i in range(4):
            j = (i + 1) % 4
            m.tube(.42, .38, p[i], q[i], "steel", 5)
            m.tube(.22, .22, p[i], q[j], "steel", 4)
            m.tube(.22, .22, p[j], q[i], "steel", 4)
            m.tube(.24, .24, q[i], q[j], "steel", 4)
    for z, w in ((36, 11), (46, 14.5), (56, 9.5)):                                  # arms, insulators, a bit of each wire
        for s in (-1, 1):
            tip = (s * w, 0, z + .4)
            for y in (-1.5, 1.5):
                m.tube(.32, .26, (s * 1.6, y, z), tip, "steel", 5)
                m.tube(.26, .22, (s * 1.4, y, z + 3.4), tip, "steel", 4)
            m.tube(.62, .62, (s * w, 0, z), (s * w, 0, z - 4.6), "copper", 7)
            m.tube(.24, .24, (s * w, -14, z - 5.6), (s * w, 0, z - 4.8), "dark", 4)
            m.tube(.24, .24, (s * w, 0, z - 4.8), (s * w, 14, z - 5.6), "dark", 4)
    return [m.finish("body")]


def charging(M):
    m = M()
    m.box((76, 46, 1), (0, 0, .2), "pad")
    for x in range(-24, 25, 12):
        m.box((.5, 13, .2), (x - 6, -6, .85), "white")
    m.box((.5, 13, .2), (30, -6, .85), "white")
    for x in (-24, 0, 24):                                                          # canopy with solar cells
        m.tube(.7, .7, (x, 6, .5), (x, 6, 12), "white", 8)
        m.tube(.5, .5, (x, 6, 8), (x, -5, 13), "white", 6)
    deck = [(-34, 9, 11.4), (34, 9, 11.4), (34, -13, 14.6), (-34, -13, 14.6)]
    m.loft([[(x, y, z - .8) for x, y, z in deck], deck], "white")
    for k in range(8):
        x = -33 + k * 8.3
        for y0, y1 in ((8.4, -1.6), (-2.2, -12.4)):
            f = lambda y: 11.4 + (9 - y) / 22 * 3.2 + .3
            m.loft([[(x, y0, f(y0) - .25), (x + 7.7, y0, f(y0) - .25), (x + 7.7, y1, f(y1) - .25), (x, y1, f(y1) - .25)],
                    [(x, y0, f(y0)), (x + 7.7, y0, f(y0)), (x + 7.7, y1, f(y1)), (x, y1, f(y1))]], "cell")
    for k, x in enumerate((-24, -12, 0, 12, 24)):
        m.box((2, 1.6, 5.4), (x, 3.4, 3.2), "leaf")
        m.box((1.4, .3, 1.5), (x, 2.5, 4.6), "glass")
        if k == 3:
            continue
        c = ("red", "white", "cell2", "white", "yellow")[k]
        m.box((4.2, 9.4, 1.7), (x, -6.4, 1.9), c)
        m.loft([[(x - 2, -10, 2.7), (x + 2, -10, 2.7), (x + 2, -2.6, 2.7), (x - 2, -2.6, 2.7)], [(x - 1.6, -8.4, 4.4), (x + 1.6, -8.4, 4.4), (x + 1.6, -4.4, 4.4), (x - 1.6, -4.4, 4.4)]], "dark")
        for s in (-1.9, 1.9):
            for y in (-9.4, -3.4):
                m.tube(.9, .9, (x + s - .3, y, 1.3), (x + s + .3, y, 1.3), "black", 8)
        m.tube(.2, .2, (x + .8, 2.6, 3.6), (x + 1.6, -1.8, 2.2), "black", 4)
    m.box((9, 6, 7), (30, 17, 4), "white")
    m.box((9.6, 6.6, .8), (30, 17, 7.8), "leaf")
    transformer(m, 14, 17, .7)
    return [m.finish("body")]


def jacket(m, w, d, top):
    legs = [(a * w, b * d) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = lambda i, z: (legs[i][0] * (1.22 - .22 * z / top), legs[i][1] * (1.22 - .22 * z / top), z)
    for i in range(4):
        j = (i + 1) % 4
        m.tube(1.7, 1.5, f(i, 0), f(i, top), "yellow", 9)
        m.tube(.8, .8, f(i, 1), f(j, top * .9), "yellow", 6)
        m.tube(.8, .8, f(j, 1), f(i, top * .9), "yellow", 6)


def platform(M):
    """Offshore substation: collects the power of a wind farm at sea."""
    m = M()
    sea(m, 48)
    jacket(m, 17, 12, 24)
    m.box((44, 32, 2), (0, 0, 25), "grey")
    m.box((38, 26, 13), (0, 0, 32.4), "white")
    m.box((38.6, 26.6, 2.4), (0, 0, 35), "cell")
    m.box((44, 32, 1.6), (0, 0, 39.7), "grey")
    m.box((22, 24, 9), (-7, 0, 45), "white")
    for y in (-8, 0, 8):
        m.box((5, 5, 5), (12, y, 43), "dark")
        m.tube(.6, .4, (12, y, 45.4), (12, y, 49.4), "copper", 7)
    m.tube(10.5, 10.5, (-10, 0, 52), (-10, 0, 53), "leaf", 8)                        # helideck
    m.tube(6.5, 6.5, (-10, 0, 53), (-10, 0, 53.15), "yellow", 16)
    m.tube(5.6, 5.6, (-10, 0, 53.1), (-10, 0, 53.3), "leaf", 16)
    for x, y in ((-16, 6), (-4, 6), (-16, -6), (-4, -6)):
        m.tube(.6, .6, (x, y, 49), (x, y, 52), "dark", 6)
    m.tube(.9, .7, (18, 12, 40), (18, 12, 58), "yellow", 7)                          # crane
    m.tube(.7, .5, (18, 12, 57), (30, -6, 63), "yellow", 6)
    m.tube(.15, .15, (30, -6, 63), (30, -6, 45), "dark", 4)
    for x in (-10, 0, 10):                                                          # sea cables
        m.tube(.7, .7, (x, -12, 25), (x, -13, .5), "black", 7)
    return [m.finish("body")]


def rig(M):
    """Oil and gas platform."""
    m = M()
    sea(m, 56)
    for x, y in ((-17, -13), (17, -13), (17, 13), (-17, 13)):
        m.tube(5.2, 3.6, (x, y, 0), (x, y, 25), "concrete", 14)
    m.box((58, 42, 3), (0, 0, 26.4), "yellow")
    m.box((54, 38, 7), (0, 0, 31), "grey")
    m.box((58, 42, 1.6), (0, 0, 35), "yellow")
    m.box((16, 30, 17), (-19, 0, 44), "white")                                      # living quarters
    for z in (39.5, 44, 48.5):
        m.box((16.4, 27, 1.7), (-19, 0, z), "glass")
    m.tube(10, 10, (-24, 0, 53.6), (-24, 0, 54.6), "leaf", 8)
    m.tube(5.8, 5.8, (-24, 0, 54.6), (-24, 0, 54.8), "yellow", 16)
    base, top = 7.5, 1.8                                                            # derrick
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        m.tube(.8, .6, (6 + base * a, base * b, 35), (6 + top * a, top * b, 82), "red", 6)
    for k in range(5):
        z0, z1 = 35 + k * 9.4, 35 + (k + 1) * 9.4
        r0, r1 = (base + (top - base) * (z - 35) / 47 for z in (z0, z1))
        c0, c1 = ([(6 + r * a, r * b, z) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for r, z in ((r0, z0), (r1, z1)))
        for i in range(4):
            m.tube(.35, .35, c0[i], c1[(i + 1) % 4], "red", 4)
            m.tube(.35, .35, c1[i], c1[(i + 1) % 4], "red", 4)
    for y in (-12, 12):
        m.tube(3.2, 3.2, (18, y, 39.6), (27, y, 39.6), "steel", 12)
    m.box((8, 10, 9), (22, 0, 40), "rust")
    m.tube(1, .7, (28, 14, 35), (47, 26, 60), "steel", 7)                            # flare boom
    m.tube(2.2, .15, (47, 26, 60), (50, 27, 72), "flame", 8)
    m.tube(1, .8, (24, -16, 36), (24, -16, 54), "yellow", 7)
    m.tube(.8, .5, (24, -16, 53), (42, -28, 62), "yellow", 6)
    m.tube(1.3, 1.3, (6, 0, 0), (6, 0, 25), "dark", 9)
    return [m.finish("body")]


def tidal(M):
    """A floating tidal turbine: yellow hull, two rotors shown lifted out of the water."""
    m = M()
    sea(m, 54)
    m.tube(4.4, 4.4, (0, -28, 3.4), (0, 28, 3.4), "yellow", 16)
    m.tube(4.4, 1, (0, 28, 3.4), (0, 38, 4.4), "yellow", 16)
    m.tube(4.4, 1.4, (0, -28, 3.4), (0, -36, 3.8), "yellow", 16)
    m.box((3, 9, 5), (0, 12, 9.6), "white")
    m.box((3.4, 9.4, .8), (0, 12, 12.4), "red")
    m.tube(.4, .3, (0, 14, 12), (0, 14, 22), "steel", 6)
    m.ball(1, (0, 14, 22), "red", 1, 8, 6)
    for s in (-1, 1):
        hub = (s * 25, -10, 17)
        m.tube(1.5, 1.3, (s * 3, -8, 6), (s * 25, -8, 17), "steel", 9)
        m.tube(2.3, 2.3, (s * 25, -14, 17), (s * 25, -2, 17), "white", 14)
        m.ball(2.3, (s * 25, -14, 17), "red", 1, 14, 8)
        for k in range(2):
            a = k * math.pi + .5
            dx, dz = math.cos(a), math.sin(a)
            r = [(1.4, 1.2, .7), (6, 2.1, .5), (12, 1.5, .35), (16.5, .5, .2)]
            m.loft([[(hub[0] + dx * d - dz * w, -13 - t, hub[2] + dz * d + dx * w), (hub[0] + dx * d + dz * w, -13 - t * .2, hub[2] + dz * d - dx * w),
                     (hub[0] + dx * d + dz * w, -13 + t * .6, hub[2] + dz * d - dx * w), (hub[0] + dx * d - dz * w, -13 + t, hub[2] + dz * d + dx * w)] for d, w, t in r], "dark")
    return [m.finish("body")]


def capture(M):
    """CO2 capture: absorber and stripper columns, compressor, tanks."""
    m = M()
    m.box((130, 90, 1.4), (0, 0, .2), "pad")
    m.box((22, 22, 62), (-36, 14, 31.8), "white")                                   # absorber
    for z in (14, 28, 42, 56):
        m.box((24, 24, 1.2), (-36, 14, z), "leaf")
    m.tube(4.5, 3.6, (-36, 14, 62), (-36, 14, 76), "steel", 14)
    m.tube(4.6, 4.6, (-8, 20, .8), (-8, 20, 50), "steel", 16)                        # stripper
    m.ball(4.6, (-8, 20, 50), "steel", .7, 16, 6)
    for z in (12, 24, 36, 46):
        m.tube(6, 6, (-8, 20, z), (-8, 20, z + .9), "yellow", 16)
    m.tube(4, 4, (-62, 14, 10), (-47, 14, 10), "steel", 14)                          # flue gas in
    m.tube(1.3, 1.3, (-25, 14, 40), (-8, 20, 40), "leaf", 8)
    m.tube(1.3, 1.3, (-25, 14, 8), (-8, 20, 8), "rust", 8)
    m.tube(1.1, 1.1, (-8, 20, 53), (14, 20, 53), "cell2", 8)
    m.tube(1.1, 1.1, (14, 20, 53), (14, 20, 12), "cell2", 8)
    hall(m, (26, 18, 13), (16, 20), "cell2", "dark")
    for x in (40, 54):                                                              # liquid CO2
        for y in (4, 18, 32):
            m.tube(5, 5, (x, y, 2), (x, y, 24), "white", 16)
            m.ball(5, (x, y, 24), "white", .8, 16, 7)
            m.tube(5.15, 5.15, (x, y, 14), (x, y, 17), "leaf", 16)
    for x in (-48, -30, -12, 6):
        tank(m, x, -26, 7, 11, "tank", "grey")
    m.tube(1.6, 1.6, (18, -26, 4), (62, -26, 4), "leaf", 10)                         # pipeline out
    for x in (26, 40, 54):
        m.box((2, 5, 3), (x, -26, 2), "concrete")
    return [m.finish("body")]


def town(M):
    m = M()
    m.box((150, 110, 1.2), (0, 0, .2), "grass")
    m.box((150, 8, 1.3), (0, -6, .3), "dark")
    m.box((8, 110, 1.3), (12, 0, .3), "dark")
    for x in range(-68, 70, 14):
        if abs(x - 12) > 8:
            m.box((6, .7, .2), (x, -6, 1.05), "white")
    def block(x, y, w, d, h, c):
        m.box((w, d, h), (x, y, h / 2 + .8), c)
        m.box((w + 1, d + 1, 1), (x, y, h + 1.2), "dark")
        for k in range(int(h // 6)):
            m.box((w - 2, d + .5, 2.2), (x, y, 4.6 + k * 6), "glass")
            m.box((w + .5, d - 2, 2.2), (x, y, 4.6 + k * 6), "glass")
    for x, y, w, d, h, c in ((34, 16, 18, 16, 48, "white"), (58, 18, 16, 18, 34, "tank"), (36, 40, 20, 14, 28, "brick"), (60, 42, 18, 12, 20, "white")):
        block(x, y, w, d, h, c)
    roofs = ("red", "dark", "rust")
    for i, (x, y) in enumerate(((-62, 12), (-42, 12), (-22, 12), (-62, 32), (-42, 32), (-22, 32), (-62, -26), (-42, -26), (-22, -26), (-2, -26), (30, -28), (50, -28), (66, -28))):
        gable(m, (11, 9, 6), (x, y), ("white", "tank", "brick", "white")[i % 4], roofs[i % 3])
    m.box((10, 14, 11), (-6, 30, 6), "white")                                       # church
    m.box((6, 6, 20), (-6, 21, 10.6), "white")
    m.tube(4.6, .2, (-6, 21, 20.6), (-6, 21, 36), "dark", 4)
    for x, y in ((-52, 22), (-32, 22), (-70, 44), (-50, 46), (-28, 46), (-52, -40), (-30, -42), (-8, -42), (24, -44), (46, -44), (68, 2), (24, 4)):
        tree(m, x, y, 1)
    for x, c in ((-54, "red"), (-20, "yellow"), (40, "cell2")):
        m.box((5, 2.2, 1.6), (x, -8, 2), c)
        m.box((2.8, 2, 1.2), (x, -8, 3.2), "dark")
    return [m.finish("body")]


SITES = (("hydro", hydro, 150), ("gas", gas, 130), ("coal", coal, 165), ("bio", bio, 120), ("geothermal", geothermal, 110), ("lng", lng, 130),
         ("gasplant", gasplant, 115), ("waterworks", waterworks, 100), ("wastewater", wastewater, 110), ("desalination", desalination, 115),
         ("pumping", pumping, 52), ("datacentre", datacentre, 120), ("gauge", gauge, 50))
LIBRARY = (("factory", factory, 112), ("battery", battery, 80), ("hydrogen", hydrogen, 102), ("smr", smr, 95), ("converter", converter, 110), ("pylon", pylon, 66),
           ("charging", charging, 52), ("platform", platform, 88), ("rig", rig, 105), ("tidal", tidal, 78), ("capture", capture, 100), ("town", town, 105))
