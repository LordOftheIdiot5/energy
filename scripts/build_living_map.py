"""Makes the two files the front page's living map draws from, out of files that are already in data/.

  data/living-map-v1.json         outlines and places of the countries: needed for the first drawing
  data/living-map-layers-v1.json  power plants, gas pipelines and data centres: asked for after the first drawing

Live figures (prices, flows, outages) are not in here; the page reads those from their own files.
What is left out on purpose: pipelines that are not reported as operating, and names of data centres.
The power plant list is an archive from 2021; "sources" says so and the page must say so too.
Run: python scripts/build_living_map.py   (writes nothing when nothing changed; tests/test_living_map.py checks that the files are current)
"""
import json, math, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE, LAYERS = "data/living-map-v1.json", "data/living-map-layers-v1.json"
# Lambert azimuthal equal area around 13 E, 53 N. living-map.js has the same sum for outages; the test compares the two.
LON0, LAT0, SCALE, X0, Y0 = 13, 53, 1450, 480, 560
FUELS = ["Wind", "Solar", "Hydro", "Nuclear", "Gas", "Coal", "Oil", "Biomass", "Other"]
SAME = {"Waste": "Biomass", "Petcoke": "Coal", "Wave and Tidal": "Hydro"}
# Where a country's figure and its flow lines stand, in degrees: a readable place inside the country, not a power station
PLACES = {"NO": (9.2, 61.2), "SE": (15.2, 60.3), "FI": (26, 62.3), "DK": (9.3, 56.1), "DE": (10.3, 51.2), "FR": (2.4, 46.7), "ES": (-3.6, 40.2), "PT": (-8.2, 39.6),
          "IT": (12.3, 43.1), "CH": (8.2, 46.8), "AT": (14.6, 47.5), "PL": (19.2, 52.1), "CZ": (15.3, 49.8), "SK": (19.4, 48.7), "HU": (19.3, 47.1), "SI": (14.8, 46.1),
          "HR": (16.4, 45.4), "BA": (17.8, 44.2), "RS": (20.8, 44.1), "RO": (24.9, 45.8), "BG": (25.2, 42.7), "GR": (22, 39.4), "AL": (20, 41), "ME": (19.2, 42.8),
          "MK": (21.7, 41.6), "XK": (20.9, 42.6), "BE": (4.6, 50.6), "NL": (5.6, 52.3), "GB": (-1.6, 52.8), "IE": (-8, 53.2), "EE": (25.6, 58.7), "LV": (25.2, 56.9),
          "LT": (23.9, 55.4), "LU": (6.1, 49.8), "UA": (26.5, 49.6), "MD": (28.5, 47.2), "TR": (28.6, 40.2), "BY": (28, 53.5), "RU": (31.5, 58), "MT": (14.4, 35.9), "CY": (33.1, 35.1)}


def project(lon, lat):
    l, p, p0 = math.radians(lon - LON0), math.radians(lat), math.radians(LAT0)
    k = math.sqrt(2 / (1 + math.sin(p0) * math.sin(p) + math.cos(p0) * math.cos(p) * math.cos(l))) * SCALE
    return X0 + k * math.cos(p) * math.sin(l), Y0 - k * (math.cos(p0) * math.sin(p) - math.sin(p0) * math.cos(p) * math.cos(l))


def number(v, digits=1):
    v = round(v, digits)
    return int(v) if v == int(v) else v


def thin(points, step, digits=1):
    out = []
    for lon, lat in points:
        q = tuple(number(v, digits) for v in project(lon, lat))
        if not out or abs(q[0] - out[-1][0]) + abs(q[1] - out[-1][1]) > step:
            out.append(q)
    return out


def path(points):
    return "M" + "L".join(f"{x} {y}" for x, y in points) + "Z"


def base(read):
    land = []
    for f in read("data/world-map/europe-countries-v1.json")["features"]:
        g = f["geometry"]
        rings = [r for poly in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]) for r in poly]
        shape = ""
        for ring in rings:
            q = thin(ring, 1.1)
            if len(q) < 4 or max(p[0] for p in q) < -60 or min(p[0] for p in q) > 1060 or min(p[1] for p in q) > 1130:
                continue
            shape += path(q)
        if shape:
            land.append([f["properties"]["code"], f["properties"]["name"], shape])
    around = ""
    for poly in read("data/atlas-world-land-v512.json")["polygons"]:
        if any(-45 < p[0] < 80 and 12 < p[1] < 83 for p in poly[0]):
            q = thin([(max(-60, min(85, p[0])), max(12, min(83, p[1]))) for p in poly[0]], 2, 0)
            if len(q) > 3:
                around += path(q)
    return {"schemaVersion": 1, "credit": "Natural Earth (public domain)", "land": land, "around": around, "at": {k: [round(v) for v in project(*p)] for k, p in PLACES.items()}}


def layers(read):
    iso2 = {v: k for k, v in read("data/geo-views-v1.json")["world"]["iso3"].items()}
    iso2.update(XKX="XK", MLT="MT")
    source = read("data/europe-plants-v1.json")
    plants = []
    for r in source["rows"]:
        x, y = project(*r["geometry"])
        fuel = SAME.get(r["fuel"], r["fuel"])
        plants.append([number(x), number(y), round(r["capacity_mw"]), FUELS.index(fuel if fuel in FUELS else "Other"), r["name"][:40], iso2.get(r["country"], r["country"])])
    plants.sort(key=lambda p: (p[2], p[4], p[0], p[1]))   # the largest last, so that they are drawn on top
    table = read("data/gem-gas-202511/gem-gas-pipelines-202511-v1.json")
    works = {r["id"] for r in table["rows"] if r["status"] == "operating"}
    pipes, drawn = [], set()
    for f in read("data/gem-gas-202511/gem-gas-pipeline-routes-202511-v1.geojson")["features"]:
        if f["properties"]["pipeline_id"] not in works:
            continue
        g = f["geometry"]
        for line in g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]:
            if not any(-25 < p[0] < 45 and 33 < p[1] < 72 for p in line):
                continue
            q = thin([p[:2] for p in line if -30 < p[0] < 62 and 27 < p[1] < 75], 1.6)
            if len(q) > 1:
                pipes.append([v for p in q for v in p])
                drawn.add(f["properties"]["pipeline_id"])
    sites = read("data/world-map/data-centres-v1.json")
    lon, lat, land = (sites["rowFields"].index(k) for k in ("lon", "lat", "country"))
    centres = [[*(number(v) for v in project(r[lon], r[lat])), r[land]] for r in sites["rows"] if -25 < r[lon] < 42 and 34 < r[lat] < 72]
    return {"schemaVersion": 1, "fuels": FUELS,
            "sources": {"plants": {"credit": source["attribution"], "licence": "CC BY 4.0", "year": source["release_year"], "note": source["notice"]},
                        "pipes": {"credit": table["attribution"], "licence": table["license"], "note": "Only pipelines reported as operating. " + table["caveat"], "pipelines": len(drawn)},
                        "centres": {"credit": sites["attribution"], "retrieved": sites["retrieved"][:10], "note": sites["note"]}},
            "plants": plants, "pipes": pipes, "centres": centres}


def text(doc):
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"


def build(root=ROOT):
    read = lambda name: json.loads((root / name).read_text(encoding="utf-8"))
    return {BASE: text(base(read)), LAYERS: text(layers(read))}


if __name__ == "__main__":
    for name, body in build().items():
        file = ROOT / name
        if not file.exists() or file.read_text(encoding="utf-8") != body:
            file.write_text(body, encoding="utf-8", newline="\n")
        print(name, len(body.encode()) // 1024, "KB")
    sys.exit(0)
