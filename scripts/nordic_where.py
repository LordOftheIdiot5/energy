"""The ground of the Nordic countries in squares of about 1 km, for "Where can it go?" on the Simulated map.

  python scripts/nordic_where.py --work <folder for downloads> --out data/world-map/nordic-where-v1.bin

Needs numpy, scipy, Pillow, tifffile and imagecodecs. Not run on GitHub: the sources change yearly at most.
In the work folder: NOR.tif SWE.tif FIN.tif DNK.tif ALA.tif (Global Wind Atlas 4, wind speed 100 m) and pop.tif (Eurostat Census-GRID 2021 V3).
Everything else is fetched and kept there.

How to rebuild, by hand:
  1. Make a new folder for the downloads. An old one still holds the old tiles, and they would be used again.
  2. Global Wind Atlas, globalwindatlas.info: download "wind speed", 100 m, for Norway, Sweden, Finland, Denmark and Aland. Name the files as above.
  3. Eurostat, "Census grid 2021" under GISCO geodata, version 3, 1 km GeoTIFF: save it as pop.tif.
  4. Run the command above, then node tests/test_world_where.cjs. It checks real wind farms and solar parks against the file.
  5. Look at the map ("Where can it go?") before the file is published, and update the years in header.sources in main().
When: look once a year, in January. Rebuild when one of these has a new edition:
  land (Corine is made every six years; 2018 is used), protected areas (new every year), wind (now and then), people (the next census grid), or when the price
  areas change. Heights and sunshine hardly change. A new nordic-power-v1.json does not call for it: only the areas are taken from there.

The squares lie on the web map's own grid (Mercator), 2,000 Mercator metres wide: 1.0 km at 60 degrees north, 1.2 in Denmark, 0.65 in the far north.
Land and protected areas are read four times finer, so a small reserve still counts with its share.

File: gzip of [length of header, uint32 little endian][header, JSON][one byte per square for each plane, row by row from the north-west].
  zone     0 none (sea, or another country), else 1 + place in header.zones
  land     group with the largest share, see GROUPS
  build    share of the square that is neither protected, water, bog, glacier nor town, %
  guard    share that is protected, %
  slope    mean steepness, degrees x 2
  people   0 none, else 1 + 4 x log2(people)
  wind     mean wind at 100 m, m/s x 10 (0 unknown)
  sun      sunshine on flat ground, kWh per m2 and year / 5 (0 unknown)
"""
import argparse
import base64
import gzip
import io
import json
import math
import os
import struct
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np

R = 6378137.0
CELL, FINE = 2000, 4
X0, Y1, W, H = 440000, 11560000, 1552, 2168       # west and north edge in Mercator metres, squares across and down
PLANES = ("zone", "land", "build", "guard", "slope", "people", "wind", "sun")
GROUPS = ("none", "town", "built", "farm", "forest", "open", "bog", "water", "ice")
EEA = "https://bio.discomap.eea.europa.eu/arcgis/rest/services/ProtectedSites/"
CLC = "https://image.discomap.eea.europa.eu/arcgis/rest/services/Corine/CLC2018_WM/MapServer"
AGENT = {"User-Agent": "Mozilla/5.0"}


def lat_of(y):
    return np.degrees(2 * np.arctan(np.exp(np.asarray(y) / R)) - math.pi / 2)


def lon_of(x):
    return np.degrees(np.asarray(x) / R)


def merc(lon, lat):
    return math.radians(lon) * R, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R


def group(code):
    """Corine class number, 111 to 523, to our group."""
    c = str(code)
    if c in ("141", "142") or c.startswith("11"):
        return 1
    if c.startswith("1"):
        return 2
    if c.startswith("2"):
        return 3
    if c.startswith("31"):
        return 4
    if c == "335":
        return 8
    if c.startswith("3"):
        return 5
    if c.startswith("4"):
        return 6
    return 7


CODES = [111, 112, 121, 122, 123, 124, 131, 132, 133, 141, 142, 211, 212, 213, 221, 222, 223, 231, 241, 242, 243, 244, 311, 312, 313, 321, 322, 323, 324, 331, 332, 333, 334, 335,
         411, 412, 421, 422, 423, 511, 512, 521, 522, 523]


def fetch(url, data=None, tries=4):
    for n in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, data=data, headers=AGENT), timeout=90).read()
        except Exception:
            if n == tries - 1:
                raise


def kept(path, make):
    if not os.path.exists(path):
        b = make()
        with open(path + ".part", "wb") as f:
            f.write(b)
        os.replace(path + ".part", path)
    with open(path, "rb") as f:
        return f.read()


def blocks(a, how):
    """FINE x FINE squares into one."""
    return how(a.reshape(H, FINE, W, FINE, *a.shape[2:]), axis=(1, 3))


def sheets(work, name, url, extra, pool):
    """A map service drawn at the fine step, in sheets, as an array of colours."""
    from PIL import Image
    step, n = CELL // FINE, 1552
    out = np.zeros((H * FINE, W * FINE, 4), np.uint8)

    def one(i, j):
        w, h = min(n, W * FINE - i), min(n, H * FINE - j)
        x, y = X0 + i * step, Y1 - j * step
        k = {"bbox": f"{x},{y - h * step},{x + w * step},{y}", "bboxSR": 3857, "imageSR": 3857, "size": f"{w},{h}", "format": "png32", "transparent": "true", "f": "image", **extra}
        b = kept(os.path.join(work, f"{name}_{i}_{j}.png"), lambda: fetch(url + "/export", urllib.parse.urlencode(k).encode()))
        out[j:j + h, i:i + w] = np.array(Image.open(io.BytesIO(b)).convert("RGBA"))
    list(pool.map(lambda a: one(*a), [(i, j) for i in range(0, W * FINE, n) for j in range(0, H * FINE, n)]))
    return out


def solid(layer):
    return json.dumps([{"id": layer, "source": {"type": "mapLayer", "mapLayerId": layer}, "drawingInfo": {"renderer": {"type": "simple", "symbol": {"type": "esriSFS", "style": "esriSFSSolid", "color": [255, 0, 0, 255], "outline": None}}}}])


def land_groups(work, pool):
    from PIL import Image
    img = sheets(work, "clc", CLC, {"layers": "show:1", "dpi": 96}, pool)
    legend = next(x for x in json.loads(kept(os.path.join(work, "clc_legend.json"), lambda: fetch(CLC + "/legend?f=json")))["layers"] if x["layerId"] == 1)["legend"]
    table = {}
    for code, entry in zip(CODES, legend):
        im = np.array(Image.open(io.BytesIO(base64.b64decode(entry["imageData"]))).convert("RGB"))
        table[tuple(int(v) for v in im[im.shape[0] // 2, im.shape[1] // 2])] = group(code)
    key = (img[..., 0].astype(np.uint32) << 16) | (img[..., 1].astype(np.uint32) << 8) | img[..., 2]
    colours, back = np.unique(np.where(img[..., 3] > 0, key, 0xFFFFFFFF), return_inverse=True)
    known = np.array([table.get((int(c) >> 16 & 255, int(c) >> 8 & 255, int(c) & 255), 0) if c != 0xFFFFFFFF else 0 for c in colours], np.uint8)
    lost = [hex(int(c)) for c, k in zip(colours, known) if not k and c != 0xFFFFFFFF]
    print("land colours", len(colours), "not in the legend", lost)
    return known[back].reshape(H * FINE, W * FINE)


def zones(work_power, is_land):
    """Price area per square from our own outlines; coast and islands the simplified outlines miss go to the nearest area within 12 squares."""
    from PIL import Image, ImageDraw
    from scipy.ndimage import distance_transform_edt
    names = [a["zone"] for a in work_power["areas"]]
    im, no = Image.new("L", (W, H), 0), Image.new("L", (W, H), 0)
    px = lambda ring: [((x - X0) / CELL, (Y1 - y) / CELL) for x, y in (merc(*p[:2]) for p in ring)]
    for n, a in enumerate(work_power["areas"]):
        for ring in a["rings"]:
            ImageDraw.Draw(im).polygon(px(ring), fill=n + 1)
    for ring in work_power["outside"]:
        ImageDraw.Draw(no).polygon(px(ring), fill=1)
    z, away = np.array(im), np.array(no) > 0
    d, (r, c) = distance_transform_edt(z == 0, return_indices=True)
    z = np.where((z == 0) & (d <= 12) & ~away, z[r, c], z)
    return np.where(is_land, z, 0).astype(np.uint8), names, [a["country"] for a in work_power["areas"]]


def slope(work, pool, on):
    """Mean steepness from height tiles at zoom 10, about 75 m between points at 60 degrees north. Coarser tiles smooth the mountains away:
    at zoom 8 the square of Galdhoepiggen came out at 7 degrees, at zoom 11 at 26."""
    from PIL import Image
    z = 10
    size = 2 * math.pi * R / 2 ** z
    step = size / 256
    rows, cols = np.nonzero(on)
    tiles = set()
    for dx in (0, CELL - 1):
        for dy in (0, CELL - 1):
            tiles |= set(zip(((X0 + cols * CELL + dx + math.pi * R) // size).astype(int).tolist(), ((math.pi * R - (Y1 - rows * CELL - dy)) // size).astype(int).tolist()))
    os.makedirs(os.path.join(work, "dem10"), exist_ok=True)

    def one(a):
        x, y = a
        b = kept(os.path.join(work, "dem10", f"{x}_{y}.png"), lambda: fetch(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"))
        t = np.array(Image.open(io.BytesIO(b)).convert("RGB")).astype(np.float32)
        h = np.maximum(t[..., 0] * 256 + t[..., 1] + t[..., 2] / 256 - 32768, 0)      # the sea floor is not a slope
        my, mx = math.pi * R - y * size - (np.arange(256) + .5) * step, x * size - math.pi * R + (np.arange(256) + .5) * step
        gy, gx = np.gradient(h)
        deg = np.degrees(np.arctan(np.hypot(gx, gy) / (step * np.cos(np.radians(lat_of(my))))[:, None]))
        r, c = np.meshgrid(np.floor((Y1 - my) / CELL).astype(int), np.floor((mx - X0) / CELL).astype(int), indexing="ij")
        ok = (r >= 0) & (r < H) & (c >= 0) & (c < W)
        cell, place = np.unique((r * W + c)[ok], return_inverse=True)
        return cell, np.bincount(place, deg[ok]), np.bincount(place)
    total, count = np.zeros(H * W), np.zeros(H * W)
    for cell, t, n in pool.map(one, sorted(tiles)):
        total[cell] += t
        count[cell] += n
    print(len(tiles), "height tiles")
    return (total / np.maximum(count, 1)).reshape(H, W)


def tif_at(path, lon, lat, page=0):
    """Values of a geographic GeoTIFF at places; NaN outside it."""
    import tifffile
    with tifffile.TiffFile(path) as t:
        p = t.pages[0]
        s, o = p.tags["ModelPixelScaleTag"].value, p.tags["ModelTiepointTag"].value
        a = p.asarray()
    c, r = ((lon - o[3]) / s[0]).astype(int), ((o[4] - lat) / s[1]).astype(int)
    ok = (c >= 0) & (r >= 0) & (c < a.shape[1]) & (r < a.shape[0])
    v = np.full(lon.shape, np.nan, np.float32)
    v[ok] = a[r[ok], c[ok]]
    v[(v <= 0) | (v > 60)] = np.nan
    return v


def laea(lon, lat):
    """Longitude and latitude to the European grid EPSG:3035 (Snyder 24-17 onwards, GRS80)."""
    a, f = 6378137.0, 1 / 298.257222101
    e2 = 2 * f - f * f
    e = math.sqrt(e2)
    q = lambda p: (1 - e2) * (np.sin(p) / (1 - e2 * np.sin(p) ** 2) - np.log((1 - e * np.sin(p)) / (1 + e * np.sin(p))) / (2 * e))
    p0, l0, p, l = math.radians(52), math.radians(10), np.radians(lat), np.radians(lon)
    qp, q0 = q(math.pi / 2), q(p0)
    b, b0, rq = np.arcsin(q(p) / qp), math.asin(q0 / qp), a * math.sqrt(qp / 2)
    d = a * math.cos(p0) / math.sqrt(1 - e2 * math.sin(p0) ** 2) / (rq * math.cos(b0))
    k = rq * np.sqrt(2 / (1 + math.sin(b0) * np.sin(b) + math.cos(b0) * np.cos(b) * np.cos(l - l0)))
    return 4321000 + k * d * np.cos(b) * np.sin(l - l0), 3210000 + k / d * (math.cos(b0) * np.sin(b) - math.sin(b0) * np.cos(b) * np.cos(l - l0))


def people(path, lon, lat):
    """People per square: the density of the 1 km census square under it, times the area of ours."""
    import tifffile
    with tifffile.TiffFile(path) as t:
        p = t.pages[0]
        s, o = p.tags["ModelPixelScaleTag"].value, p.tags["ModelTiepointTag"].value
        a = p.asarray()
    if a.ndim == 3:      # several counts: the first is all people
        a = a[..., 0] if a.shape[-1] < a.shape[0] else a[0]
    x, y = laea(lon, lat)
    c, r = ((x - o[3]) / s[0]).astype(int), ((o[4] - y) / s[1]).astype(int)
    ok = (c >= 0) & (r >= 0) & (c < a.shape[1]) & (r < a.shape[0])
    v = np.zeros(lon.shape, np.float32)
    v[ok] = a[r[ok], c[ok]]
    v[~(v > 0)] = 0
    return v * (CELL / 1000 * np.cos(np.radians(lat))) ** 2


def sun(work, lon, lat):
    """Yearly sunshine on flat ground from NASA POWER's long-term means, about 100 km between points, smoothed between them."""
    from scipy.interpolate import LinearNDInterpolator
    pts, vals = [], []
    for x in (3, 13, 23):
        for y in (53, 63):
            u = "https://power.larc.nasa.gov/api/temporal/climatology/regional?" + urllib.parse.urlencode({"parameters": "ALLSKY_SFC_SW_DWN", "community": "RE", "longitude-min": x, "longitude-max": x + 10, "latitude-min": y, "latitude-max": y + 10, "format": "JSON"})
            for f in json.loads(kept(os.path.join(work, f"sun_{x}_{y}.json"), lambda: fetch(u)))["features"]:
                v = f["properties"]["parameter"]["ALLSKY_SFC_SW_DWN"]["ANN"]
                if v > 0:
                    pts.append(f["geometry"]["coordinates"][:2])
                    vals.append(v * 365.25)
    pts, first = np.unique(np.array(pts), axis=0, return_index=True)
    return LinearNDInterpolator(pts, np.array(vals)[first])(lon, lat)


def code_people(v):
    return np.where(v < .5, 0, np.clip(1 + np.round(4 * np.log2(np.maximum(v, 1))), 1, 255)).astype(np.uint8)


def pack(planes, header):
    head = json.dumps({"schemaVersion": 1, "x0": X0, "y1": Y1, "cell": CELL, "width": W, "height": H, "planes": list(PLANES), "groups": list(GROUPS), **header}, ensure_ascii=False, separators=(",", ":")).encode()
    return gzip.compress(struct.pack("<I", len(head)) + head + b"".join(planes[p].astype(np.uint8).tobytes() for p in PLANES), 9, mtime=0)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--power", default="data/world-map/nordic-power-v1.json")
    a = ap.parse_args()
    pool = ThreadPoolExecutor(16)
    fine = land_groups(a.work, pool)
    shares = np.stack([blocks(fine == g, np.mean) for g in range(len(GROUPS))])
    dry = 1 - shares[0] - shares[7]
    guard = np.zeros(fine.shape, bool)
    guard |= sheets(a.work, "cdda", EEA + "CDDA_Dyna_WM/MapServer", {"dynamicLayers": solid(4), "dpi": 1}, pool)[..., 3] > 0
    guard |= sheets(a.work, "n2k", EEA + "Natura2000Sites/MapServer", {"dynamicLayers": solid(2), "dpi": 1}, pool)[..., 3] > 0
    print("land, water and nature read")
    with open(a.power, encoding="utf-8") as f:
        zone, names, countries = zones(json.load(f), dry >= .25)
    steep = slope(a.work, pool, zone > 0)
    print("slopes read")
    lon, lat = np.meshgrid(lon_of(X0 + (np.arange(W) + .5) * CELL), lat_of(Y1 - (np.arange(H) + .5) * CELL))
    wind = np.full((H, W), np.nan, np.float32)
    for c in ("NOR", "SWE", "FIN", "DNK", "ALA"):
        v = tif_at(os.path.join(a.work, c + ".tif"), lon, lat)
        wind = np.where(np.isnan(wind), v, wind)
    pop, shine = people(os.path.join(a.work, "pop.tif"), lon, lat), sun(a.work, lon, lat)
    on = zone > 0
    planes = {
        "zone": zone, "land": np.where(on, shares[1:7].argmax(0) + 1, 0), "guard": np.round(blocks(guard, np.mean) * 100),
        "build": np.round(blocks(~guard & np.isin(fine, (2, 3, 4, 5)), np.mean) * 100), "slope": np.clip(np.round(steep * 2), 0, 255), "people": code_people(pop),
        "wind": np.nan_to_num(np.clip(np.round(wind * 10), 0, 255)), "sun": np.nan_to_num(np.clip(np.round(shine / 5), 0, 255)),
    }
    # ice counts as open ground in the name of a square, never as ground to build on
    planes["land"] = np.where(on & (shares[8] > shares[1:7].max(0)), 8, planes["land"])
    for p in planes:
        planes[p] = np.where(on, planes[p], 0)
    header = {"zones": names, "countries": countries, "sources": {
        "land": "Corine Land Cover 2018, European Environment Agency and Copernicus", "nature": "European Environment Agency: nationally designated areas and Natura 2000 (2024)",
        "slope": "Terrain Tiles (Mapzen, AWS Open Data)", "people": "Eurostat, Census grid 2021 (1 km)", "wind": "Global Wind Atlas 4, DTU and World Bank Group, CC BY 4.0", "sun": "NASA POWER, long-term means"}}
    blob = pack(planes, header)
    with open(a.out, "wb") as f:
        f.write(blob)
    print(len(blob), "bytes;", int(on.sum()), "squares on land;", {n: int((zone == i + 1).sum()) for i, n in enumerate(names)}, "people", int(pop[on].sum()),
          "wind known", round(float((planes["wind"][on] > 0).mean()), 4), "sun known", round(float((planes["sun"][on] > 0).mean()), 4), "protected", round(float(planes["guard"][on].mean()), 1))


if __name__ == "__main__":
    main()
