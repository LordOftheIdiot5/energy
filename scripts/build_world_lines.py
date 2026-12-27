"""Makes data/living-map-lines-v1.json: the largest power lines of the world, for the globe. Out of our own map tiles (grid.pmtiles in
data/world-map/tiles-v1.json: OpenStreetMap through Overture Maps), read at one low zoom, so the lines are simplified and not exact.

rows: [volt group, lon, lat, lon, lat, ...]; groups in "groups". A line without a known voltage is not in the file, and that is no proof that it is small.
Run: python scripts/build_world_lines.py           (asks tiles.nordl.dev; not part of the site build)
     python scripts/build_world_lines.py --look    says what the tiles hold and writes nothing"""
import gzip, json, math, struct, sys, time, urllib.request
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/living-map-lines-v1.json"
ZOOM, LEAST = 5, 300                               # kV: smaller lines would fill the globe
GROUPS = [[300, "300 to 499 kV"], [500, "500 to 699 kV"], [700, "700 kV or more"]]
STEP = .06                                          # degrees: how far a corner may lie from the drawn line


def varint(b, i):
    v = s = 0
    while True:
        c = b[i]; i += 1; v |= (c & 127) << s; s += 7
        if c < 128:
            return v, i


def fields(b):
    i = 0
    while i < len(b):
        k, i = varint(b, i)
        if k & 7 == 0:
            v, i = varint(b, i)
        elif k & 7 == 2:
            n, i = varint(b, i); v = b[i:i + n]; i += n
        elif k & 7 == 1:
            v = struct.unpack("<d", b[i:i + 8])[0]; i += 8
        else:
            v = struct.unpack("<f", b[i:i + 4])[0]; i += 4
        yield k >> 3, v


def packed(b):
    out, i = [], 0
    while i < len(b):
        v, i = varint(b, i); out.append(v)
    return out


def layers(tile):
    """name -> [(properties, [[(x, y) in 0..1, ...], ...])]"""
    zig, out = (lambda n: (n >> 1) ^ -(n & 1)), {}
    for k, layer in fields(tile):
        if k != 3:
            continue
        name, keys, values, raw, extent = "", [], [], [], 4096
        for f, v in fields(layer):
            if f == 1: name = v.decode()
            elif f == 2: raw.append(v)
            elif f == 3: keys.append(v.decode())
            elif f == 4: values.append(next((x.decode() if t == 1 else zig(x) if t == 6 else x for t, x in fields(v)), None))
            elif f == 5: extent = v
        rows = []
        for r in raw:
            tags, geometry = [], []
            for f, v in fields(r):
                if f == 2: tags = packed(v)
                elif f == 4: geometry = packed(v)
            x = y = i = 0; parts = []
            while i < len(geometry):
                command, count = geometry[i] & 7, geometry[i] >> 3; i += 1
                if command == 7:
                    continue
                for _ in range(count):
                    x += zig(geometry[i]); y += zig(geometry[i + 1]); i += 2
                    if command == 1: parts.append([])
                    parts[-1].append((x / extent, y / extent))
            rows.append(({keys[a]: values[b] for a, b in zip(tags[::2], tags[1::2])}, parts))
        out[name] = rows
    return out


class Tiles:
    """the parts of a PMTiles v3 file that are needed, read piece by piece"""
    def __init__(self, url):
        self.url = url; h = self.read(0, 127); assert h[:7] == b"PMTiles" and h[7] == 3
        self.root, self.nroot, _, _, self.leaf, _, self.data, _ = struct.unpack("<8Q", h[8:72]); self.zooms = h[100], h[101]; self.kept = {}

    def read(self, at, n):
        for wait in (2, 8, None):
            try:
                q = urllib.request.Request(self.url, headers={"Range": f"bytes={at}-{at + n - 1}", "User-Agent": "energy-map-build"})
                with urllib.request.urlopen(q, timeout=60) as r:
                    b = r.read(); assert len(b) == n, len(b); return b
            except Exception:
                if wait is None: raise
                time.sleep(wait)

    def directory(self, at, n):
        if (at, n) not in self.kept:
            b = gzip.decompress(self.read(at, n)); count, i = varint(b, 0); cols = []
            for _ in range(4):
                c = []
                for _ in range(count):
                    v, i = varint(b, i); c.append(v)
                cols.append(c)
            ids, runs, sizes, offs = cols; now = 0; rows = []
            for j in range(count):
                now += ids[j]; off = rows[-1][3] + rows[-1][2] if offs[j] == 0 and j else offs[j] - 1; rows.append((now, runs[j], sizes[j], off))
            self.kept[at, n] = rows
        return self.kept[at, n]

    def tile(self, z, x, y):
        want, n = sum(4 ** i for i in range(z)), 1 << z; s = n // 2
        while s:
            rx, ry = int(bool(x & s)), int(bool(y & s)); want += s * s * ((3 * rx) ^ ry)
            if not ry:
                if rx: x, y = s - 1 - (x & (s - 1)), s - 1 - (y & (s - 1))
                x, y = y, x
            s //= 2
        at, size = self.root, self.nroot
        for _ in range(4):
            row = next((r for r in reversed(self.directory(at, size)) if r[0] <= want), None)
            if row is None: return None
            if row[1] == 0: at, size = self.leaf + row[3], row[2]; continue
            if want >= row[0] + row[1]: return None
            b = self.read(self.data + row[3], row[2]); return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b


def thin(p, step):
    """Douglas-Peucker: corners closer to the line than step are left out"""
    if len(p) < 3: return p
    (ax, ay), (bx, by) = p[0], p[-1]; dx, dy = bx - ax, by - ay; q = dx * dx + dy * dy; far, at = 0, 0
    for i in range(1, len(p) - 1):
        px, py = p[i]; t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / q)) if q else 0; d = math.hypot(px - ax - t * dx, py - ay - t * dy)
        if d > far: far, at = d, i
    return [p[0], p[-1]] if far <= step else thin(p[:at + 1], step)[:-1] + thin(p[at:], step)


def join(parts):
    """pieces that end where another begins become one line"""
    ends = defaultdict(list); parts = [list(p) for p in parts]; used = [False] * len(parts); key = lambda q: (round(q[0], 2), round(q[1], 2))
    for i, p in enumerate(parts):
        ends[key(p[0])].append(i); ends[key(p[-1])].append(i)
    out = []
    for i in range(len(parts)):
        if used[i]: continue
        used[i] = True; line = parts[i]
        for _ in range(2):
            while True:
                n = next((j for j in ends[key(line[-1])] if not used[j]), None)
                if n is None: break
                used[n] = True; p = parts[n]; line = line + (p if key(p[0]) == key(line[-1]) else p[::-1])[1:]
            line = line[::-1]
        out.append(line)
    return out


def main():
    index = json.loads((ROOT / "data/world-map/tiles-v1.json").read_text(encoding="utf-8")); T = Tiles(index["files"]["grid.pmtiles"]["url"]); print("zooms", T.zooms)
    n, found, seen, tiles = 1 << ZOOM, defaultdict(list), Counter(), 0
    for x in range(n):
        for y in range(n):
            b = T.tile(ZOOM, x, y)
            if not b: continue
            tiles += 1
            for name, rows in layers(b).items():
                for tags, parts in rows:
                    kv = tags.get("kv"); seen[name, tuple(sorted(tags)), int(kv) // 100 if isinstance(kv, (int, float)) else str(kv)] += 1
                    if not isinstance(kv, (int, float)) or kv < LEAST: continue
                    group = max(i for i, g in enumerate(GROUPS) if kv >= g[0])
                    for p in parts:
                        if len(p) > 1: found[group].append([((x + u) / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + v) / n))))) for u, v in p])
    print(tiles, "tiles", seen.most_common(14))
    if "--look" in sys.argv: return
    rows = []
    for group in sorted(found):
        for line in join(found[group]):
            p = thin(line, STEP)
            if math.hypot(p[0][0] - p[-1][0], p[0][1] - p[-1][1]) < .12 and len(p) < 4: continue
            rows.append([group] + [round(c, 2) for q in p for c in q])
    doc = {"schemaVersion": 1, "attribution": index["grid"]["attribution"], "license": index["grid"]["license"], "release": index["grid"]["release"], "groups": GROUPS,
           "note": "Simplified routes of lines of 300 kV or more that volunteers have mapped. Lines without a known voltage are not here. Not a census, and not what the lines carry.", "rows": rows}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"); print(len(rows), "lines", sum(len(r) // 2 for r in rows), "corners", OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
