"""Data centres worldwide, as mapped in OpenStreetMap (ODbL).

Reads every object tagged as a data centre from QLever (University of Freiburg), a public query service over the full
OpenStreetMap planet, and writes one compact file for map.html and the Data centres page.

What the figures are: sites that volunteers have mapped. Coverage differs by country, so this is not a census, and
OpenStreetMap does not record electricity use. Nothing is estimated or filled in here.

  python scripts/world_data_centres.py --out data/world-map/data-centres-v1.json
"""
from __future__ import annotations

import argparse
import json
import math
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

QLEVER = "https://qlever.dev/api/osm-planet"
COUNTRIES = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson"
AGENT = "energy-map-build/1.0"
ATTRIBUTION = "\u00a9 OpenStreetMap contributors (ODbL), via QLever"
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"
TAGS = (("telecom", "data_center"), ("building", "data_center"), ("industrial", "data_centre"), ("industrial", "data_center"))
SAME_SITE_M = 300        # buildings of one operator closer than this are one site
MIN_SITES = 3000         # a smaller answer means the source is broken: keep the published file
QUERY = ("PREFIX k: <https://www.openstreetmap.org/wiki/Key:> PREFIX geo: <http://www.opengis.net/ont/geosparql#> "
         "SELECT ?o ?w ?name ?op WHERE { ?o k:%s \"%s\" . ?o geo:hasGeometry/geo:asWKT ?w . "
         "OPTIONAL { ?o k:name ?name } OPTIONAL { ?o k:operator ?op } }")
ALIASES = (("Amazon", r"^(amazon|aws)\b"), ("Microsoft", r"^(microsoft|azure)\b"), ("Google", r"^google\b"),
           ("Meta", r"^(meta|facebook)\b"), ("Equinix", r"^equinix\b"), ("Digital Realty", r"^(digital realty|interxion)\b"),
           ("NTT", r"^ntt\b"), ("Apple", r"^apple\b"), ("QTS", r"^qts\b"), ("CyrusOne", r"^cyrus ?one\b"),
           ("Vantage", r"^vantage\b"), ("Iron Mountain", r"^iron mountain\b"), ("Oracle", r"^oracle\b"))
R = 6371008.8


def fetch(url: str, data: bytes | None = None, accept: str = "application/json", tries: int = 4) -> dict:
    for n in range(tries):
        try:
            with urlopen(Request(url, data=data, headers={"User-Agent": AGENT, "Accept": accept}), timeout=60) as r:
                return json.load(r)
        except Exception:
            if n == tries - 1:
                raise
            time.sleep(10 * 2 ** n)
    raise RuntimeError("unreachable")


def rings(wkt: str) -> list[list[tuple[float, float]]]:
    """Outer rings (or the line or point itself) of a WKT geometry."""
    kind = wkt.split("(", 1)[0].strip().upper()
    out = []
    if kind == "MULTIPOLYGON":
        parts = [p.split("),(")[0] for p in re.sub(r"\s*([(),])\s*", r"\1", wkt).split(")),((")]
    elif kind == "POLYGON":
        parts = [re.sub(r"\s*([(),])\s*", r"\1", wkt).split("),(")[0]]
    else:
        parts = [wkt]
    for p in parts:
        nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?(?:[eE]-?\d+)?", p)]
        out.append(list(zip(nums[::2], nums[1::2])))
    return [r for r in out if r]


def centre_area(wkt: str) -> tuple[float, float, int | None]:
    """Centre (lon, lat) and mapped area in m2 (None for points and open lines)."""
    rs = rings(wkt)
    if not rs:
        raise ValueError("empty geometry")
    total = cx = cy = 0.0
    lon0, lat0 = rs[0][0]
    k = math.cos(math.radians(lat0))
    for r in rs:
        xy = [((x - lon0) * k, y - lat0) for x, y in r]
        if len(xy) < 4 or r[0] != r[-1]:
            continue
        a = gx = gy = 0.0
        for (x1, y1), (x2, y2) in zip(xy, xy[1:]):
            c = x1 * y2 - x2 * y1
            a += c
            gx += (x1 + x2) * c
            gy += (y1 + y2) * c
        if a:
            total += abs(a) / 2
            cx += gx / (3 * a) * abs(a) / 2
            cy += gy / (3 * a) * abs(a) / 2
    if total:
        return lon0 + cx / total / k, lat0 + cy / total, round(total * (math.pi / 180 * R) ** 2)
    pts = [p for r in rs for p in r]
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), None


def operator_of(op: str | None, name: str | None) -> str | None:
    """One spelling for the large operators; anything else stays as mapped. A name only counts for those large ones."""
    for source in (op, name):
        for label, pattern in ALIASES:
            if source and re.search(pattern, source.strip(), re.I):
                return label
    first = (op or "").split(";")[0].strip()          # several operators are separated by semicolons
    return first[:60] or None


def metres(a, b) -> float:
    k = math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * math.pi / 180 * R


def merge(objects: list[dict]) -> list[dict]:
    """Objects -> sites. Near objects are one site if the operators match, or if one of them carries no name at all."""
    grid: dict[tuple[int, int], list[dict]] = {}
    sites = []
    for o in sorted(objects, key=lambda x: (not (x["operator"] or x["name"]), -(x["area"] or 0), x["id"])):
        cell = (math.floor(o["at"][0] * 100), math.floor(o["at"][1] * 100))
        reach = math.ceil(SAME_SITE_M / (1112 * max(.1, math.cos(math.radians(o["at"][1])))))
        near = [s for dx in range(-reach, reach + 1) for dy in (-1, 0, 1) for s in grid.get((cell[0] + dx, cell[1] + dy), [])
                if metres(s["at"], o["at"]) <= SAME_SITE_M]
        blank = not (o["operator"] or o["name"])
        near = [s for s in near if blank or (o["operator"] and o["operator"] == s["operator"]) or (o["name"] and o["name"] == s["name"])]
        if near:
            s = min(near, key=lambda s: metres(s["at"], o["at"]))
            s["objects"] += 1
            # a campus outline already contains its buildings, so keep the larger area and never add them up
            s["area"] = max(s["area"] or 0, o["area"] or 0) or None
            continue
        s = {**o, "objects": 1}
        sites.append(s)
        grid.setdefault(cell, []).append(s)
    return sites


def country_index(doc: dict) -> list[tuple]:
    out = []
    for f in doc["features"]:
        p, g = f["properties"], f["geometry"]
        code = next((c for c in (p.get("ISO_A2_EH"), p.get("ISO_A2")) if c and c != "-99"), None)
        for poly in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]):
            xs, ys = [c[0] for c in poly[0]], [c[1] for c in poly[0]]
            out.append((min(xs), min(ys), max(xs), max(ys), poly, code, (p.get("ADMIN") or p.get("NAME") or "").replace(" S.A.R", "").replace("United States of America", "United States") or None))
    return out


def inside(pt, ring) -> bool:
    x, y, hit = pt[0], pt[1], False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def country_of(pt, index) -> tuple[str | None, str | None]:
    for a, b, c, d, poly, code, name in index:
        if a <= pt[0] <= c and b <= pt[1] <= d and inside(pt, poly[0]) and not any(inside(pt, h) for h in poly[1:]):
            return code, name
    # harbour and small-island sites can fall just outside the 1:50m coastline: nearest coast within about 20 km
    best, found = 20000.0, (None, None)
    for a, b, c, d, poly, code, name in index:
        if a - .4 <= pt[0] <= c + .4 and b - .2 <= pt[1] <= d + .2:
            m = min(metres(pt, v) for v in poly[0])
            if m < best:
                best, found = m, (code, name)
    return found


def build(bindings: list[dict], countries: dict, now: str) -> dict:
    seen, skipped = {}, 0
    for b in bindings:
        ident = b["o"]["value"].replace("https://www.openstreetmap.org/", "")
        if ident in seen:
            continue
        try:
            lon, lat, area = centre_area(b["w"]["value"])
        except ValueError:
            skipped += 1
            continue
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            skipped += 1
            continue
        name = (b.get("name") or {}).get("value", "").strip()[:80] or None
        seen[ident] = {"id": ident, "name": name, "operator": operator_of((b.get("op") or {}).get("value"), name),
                       "at": (round(lon, 5), round(lat, 5)), "area": area}
    sites = merge(list(seen.values()))
    index, names, per_country, per_operator, rows = country_index(countries), {}, {}, {}, []
    for s in sites:
        code, label = country_of(s["at"], index)
        code = code or "??"
        names[code] = label or "Unknown"
        per_country[code] = per_country.get(code, 0) + 1
        if s["operator"]:
            per_operator[s["operator"]] = per_operator.get(s["operator"], 0) + 1
        rows.append([s["at"][0], s["at"][1], s["name"], s["operator"], code, s["area"], s["objects"], s["id"]])
    rows.sort(key=lambda r: (r[4], r[7]))
    top = lambda d: sorted(d.items(), key=lambda x: (-x[1], x[0]))
    return {"schemaVersion": 1, "provider": "OpenStreetMap", "attribution": ATTRIBUTION, "license": LICENSE, "source": QLEVER,
            "retrieved": now, "objects": len(seen), "sites": len(rows), "skipped": skipped,
            "note": "Sites mapped by OpenStreetMap volunteers. Coverage differs by country; not a census. Electricity use is not recorded.",
            "countries": [[c, names[c], n] for c, n in top(per_country)], "operators": [[o, n] for o, n in top(per_operator)[:25]],
            "rowFields": ["lon", "lat", "name", "operator", "country", "areaM2", "objects", "osm"], "rows": rows}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)
    found = []
    for k, v in TAGS:
        d = fetch(QLEVER, urlencode({"query": QUERY % (k, v)}).encode(), "application/sparql-results+json")
        found += d["results"]["bindings"]
        print(f"{k}={v}: {len(d['results']['bindings'])}")
    doc = build(found, fetch(COUNTRIES), datetime.now(timezone.utc).isoformat(timespec="seconds"))
    before = json.loads(a.out.read_text(encoding="utf-8"))["sites"] if a.out.exists() else 0
    if doc["sites"] < max(MIN_SITES, before * .8):
        raise SystemExit(f"Only {doc['sites']} sites (published: {before}); keeping the published file")
    a.out.parent.mkdir(parents=True, exist_ok=True)
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False, separators=(",", ":"))
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in doc["rows"])
    a.out.write_text(head[:-1] + ',"rows":[\n' + body + "\n]}\n", encoding="utf-8", newline="\n")
    print(f"{doc['objects']} objects -> {doc['sites']} sites in {len(doc['countries'])} countries, skipped {doc['skipped']}, {a.out.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
