"""Study only: how complete are mapped lines, substations and plants per European country, against known totals?

Reads OpenStreetMap through Overture Maps and Global Energy Monitor with the same rules as scripts/nordic_power.py, and compares with
ENTSO-E's Inventory of Transmission (circuit km per voltage) and Ember's yearly installed power. The Nordic countries are the yardstick.
Usage: python scripts/europe_real_study.py --work folder --out folder
"""
import argparse
import csv
import gzip
import json
import math
import sys
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gem_power_plants as gem
import nordic_power as nordic

BOX = (-25, 34, 45, 72)
BORDERS = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson"
INVENTORY = "https://www.entsoe.eu/publications/data/power-stats/2025/inventory_of_transmission_2025.csv"
EMBER = "https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_yearly_global.csv"
# ISO3: (ISO2, name with GEM, name with Ember)
LANDS = {"NOR": ("NO", "Norway"), "SWE": ("SE", "Sweden"), "FIN": ("FI", "Finland"), "DNK": ("DK", "Denmark"), "EST": ("EE", "Estonia"), "LVA": ("LV", "Latvia"), "LTU": ("LT", "Lithuania"),
         "DEU": ("DE", "Germany"), "POL": ("PL", "Poland"), "NLD": ("NL", "Netherlands"), "BEL": ("BE", "Belgium"), "LUX": ("LU", "Luxembourg"), "FRA": ("FR", "France"), "GBR": ("GB", "United Kingdom"),
         "IRL": ("IE", "Ireland"), "ESP": ("ES", "Spain"), "PRT": ("PT", "Portugal"), "ITA": ("IT", "Italy"), "CHE": ("CH", "Switzerland"), "AUT": ("AT", "Austria"), "CZE": ("CZ", "Czechia"),
         "SVK": ("SK", "Slovakia"), "HUN": ("HU", "Hungary"), "SVN": ("SI", "Slovenia"), "HRV": ("HR", "Croatia"), "BIH": ("BA", "Bosnia and Herzegovina"), "SRB": ("RS", "Serbia"), "MNE": ("ME", "Montenegro"),
         "MKD": ("MK", "North Macedonia"), "ALB": ("AL", "Albania"), "GRC": ("GR", "Greece"), "BGR": ("BG", "Bulgaria"), "ROU": ("RO", "Romania"), "ISL": ("IS", "Iceland"), "MDA": ("MD", "Moldova")}
OTHER_NAMES = {"Czechia": {"Czech Republic"}, "North Macedonia": {"Macedonia"}, "Bosnia and Herzegovina": {"Bosnia Herzegovina"}}
CLASSES = (("45-99", 45, 99), ("100-219", 100, 219), ("220", 220, 274), ("275-300", 275, 329), ("330", 330, 379), ("380-420", 380, 430), ("over 430", 431, 1500))
KNOWN = {"100-219": ("ACL_110kV_220kV",), "220": ("ACL_220kV",), "275-300": ("ACL_275kV",), "330": ("ACL_330kV",), "380-420": ("ACL_380_400kV",), "over 430": ("ACL_750kV",)}
DIRECT = {150: 0, 250: 1, 285: 1, 320: 1, 350: 1, 450: 1, 500: 1, 515: 1, 525: 1}
KINDS = {"Solar": "solar", "Wind": "wind", "Hydro": "hydro", "Nuclear": "nuclear", "Coal": "coal", "Gas": "gas", "Bioenergy": "bioenergy", "Other fossil": "gas"}


def klass(kv):
    return next((n for n, a, b in CLASSES if a <= kv <= b), None)


def km(c):
    t = 0.0
    for (x1, y1), (x2, y2) in zip(c, c[1:]):
        p = math.radians((y1 + y2) / 2)
        t += math.hypot(math.radians(x2 - x1) * math.cos(p), math.radians(y2 - y1)) * 6371.0
    return t


def per_circuit(kv, n):
    """Which voltage each circuit has. '380000;110000' with 4 circuits: one at 110 kV and the rest at 380 kV."""
    lower = kv[1:]
    out = Counter(lower)
    out[kv[0]] += max(1, n - len(lower))
    return out


def pull(release, target):
    import duckdb
    w, s, e, n = BOX
    con = duckdb.connect()
    con.execute("SET threads=4; INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
    con.execute(f"""COPY (SELECT class, source_tags['voltage'] AS voltage, source_tags['operator'] AS operator, names.primary AS name, source_tags['substation'] AS kind,
        source_tags['circuits'] AS circuits, source_tags['cables'] AS cables, source_tags['frequency'] AS frequency,
        ST_AsWKB(CASE WHEN class = 'substation' THEN ST_PointOnSurface(geometry) ELSE geometry END) AS g
        FROM read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=base/type=infrastructure/*', hive_partitioning=1)
        WHERE subtype = 'power' AND class IN ('power_line', 'cable', 'substation')
          AND bbox.xmin <= {e} AND bbox.xmax >= {w} AND bbox.ymin <= {n} AND bbox.ymax >= {s}) TO '{target.as_posix()}' (FORMAT parquet)""")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    import duckdb
    from shapely import STRtree, from_wkb, points
    from shapely.geometry import shape
    work, out = Path(a.work), Path(a.out)
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    release = json.load(nordic.ask(nordic.OVERTURE))["latest"]
    gem_release = nordic.newest_plants(datetime.now(timezone.utc))
    raw = work / f"europe-{release}.parquet"
    if not raw.exists():
        pull(release, raw)
    print("pulled", raw.stat().st_size, flush=True)
    borders = json.loads(nordic.save(BORDERS, work / "borders.geojson").read_text(encoding="utf-8"))["features"]
    names, parts = [], []
    for f in borders:
        g = shape(f["geometry"]).buffer(0)
        code = f["properties"]["ADM0_A3"]
        for p in getattr(g, "geoms", [g]):
            names.append(code)
            parts.append(p)
    tree = STRtree(parts)

    def lands(xy):
        """The country of each point; at sea the nearest country within half a degree, marked with *."""
        pts, got = points(xy), [None] * len(xy)
        i, j = tree.query(pts, predicate="intersects")
        for x, y in zip(i, j):
            got[x] = names[y]
        lost = [k for k, v in enumerate(got) if v is None]
        if lost:
            i, j = tree.query_nearest(pts[lost], max_distance=0.5, all_matches=False)
            for x, y in zip(i, j):
                got[lost[x]] = names[y] + "*"
        return got

    circuit, route, count = defaultdict(Counter), defaultdict(Counter), defaultdict(Counter)
    files = {k: {"stations": [], "lines": []} for k in LANDS}
    cur = duckdb.connect().execute("SELECT * FROM read_parquet(?)", [raw.as_posix()])
    cols = [d[0] for d in cur.description]
    while batch := cur.fetchmany(50000):
        rows = [dict(zip(cols, r)) for r in batch]
        geo = from_wkb([bytes(r["g"]) for r in rows])
        todo = []
        for r, g in zip(rows, geo):
            for p in getattr(g, "geoms", [g]):
                if p.geom_type == "Point":
                    todo.append((r, p, (p.x, p.y)))
                elif p.geom_type == "LineString":
                    c = p.coords
                    todo.append((r, p, c[len(c) // 2] if len(c) > 2 else ((c[0][0] + c[-1][0]) / 2, (c[0][1] + c[-1][1]) / 2)))
        for (r, p, _), land in zip(todo, lands([t[2][:2] for t in todo])):
            code = (land or "").rstrip("*")
            if code not in LANDS:
                continue
            kv, ac = nordic.voltages(r["voltage"]), nordic.alternating(r["frequency"])
            if ac and kv and not r["frequency"] and DIRECT.get(kv[0]):
                ac = False
            if r["class"] == "substation":
                kind = r["kind"] or ""
                count[code]["substations"] += 1
                if not kv:
                    count[code]["substations, no voltage, " + (kind or "no kind")] += 1
                if not kv or kv[0] < 45 or not ac or kind in ("industrial", "traction", "converter"):
                    continue
                count[code]["substations 45+"] += 1
                count[code]["substations 100+"] += kv[0] >= 100
                count[code]["substations 45+ named"] += bool(r["name"])
                files[code]["stations"].append([round(p.x, 4), round(p.y, 4), "/".join(map(str, kv[:4])), nordic.clean(r["name"]) or "", nordic.clean(r["operator"], 40) or "", 1 if kind == "generation" else 0])
                continue
            length = km([q[:2] for q in p.coords])
            if not kv:
                route[code]["no voltage" + (", cable" if r["class"] == "cable" else "")] += length
                continue
            if not ac:
                route[code]["direct current or railway"] += length
                continue
            if kv[0] < 45:
                continue
            n = nordic.circuits(r["circuits"], r["cables"])
            cable = " cable" if r["class"] == "cable" else ""
            route[code][klass(kv[0]) + cable] += length
            for v, m in per_circuit(kv, n).items():
                if klass(v):
                    circuit[code][klass(v) + cable] += length * m
            c = list(p.simplify(0.0005).coords)
            q = [(round(x[0] * 1e4), round(x[1] * 1e4)) for x in c]
            flat = [q[0][0], q[0][1]]
            for s, e in zip(q, q[1:]):
                if s != e:
                    flat += [e[0] - s[0], e[1] - s[1]]
            if len(flat) > 2:
                files[code]["lines"].append([kv[0], 1 if cable else 0, n] + flat)
    known = defaultdict(dict)
    with open(nordic.save(INVENTORY, work / "inventory.csv"), encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r["LengthOfCircuits"]:
                known[r["Country"]][r["Category"]] = float(r["LengthOfCircuits"])
    ember = defaultdict(lambda: defaultdict(dict))
    with open(nordic.save(EMBER, work / "ember.csv"), encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r["Is aggregated source"] == "False" and r["Capacity (GW)"]:
                ember[r["ISO 3 code"]][int(r["Year"])][r["Electricity source"]] = float(r["Capacity (GW)"]) * 1000
    with open(nordic.save(gem.URL.format(r=gem_release), work / "plants.csv"), encoding="utf-8", errors="replace", newline="") as f:
        plants = gem.plants(csv.DictReader(f))
    result = {}
    for code, (two, name) in LANDS.items():
        mine = [p for p in plants if p["country"] in {name} | OTHER_NAMES.get(name, set()) and p["status"] == "operating"]
        big = [p for p in mine if p["mw_operating"] >= 20]
        kinds, all_kinds = Counter(), Counter()
        for p in big:
            kinds[p["type"]] += p["mw_operating"]
        for p in mine:
            all_kinds[p["type"]] += p["mw_operating"]
        year = max(ember[code]) if ember[code] else None
        em = Counter()
        for k, v in (ember[code][year] if year else {}).items():
            em[KINDS.get(k, "other")] += v
        f = {"stations": sorted(files[code]["stations"]), "lines": sorted(files[code]["lines"]), "plants": [[p["lon"], p["lat"], p["type"], p["mw_operating"], p["name"]] for p in big]}
        sizes = {}
        for low in (45, 100, 200):
            cut = {"stations": [s for s in f["stations"] if int(s[2].split("/")[0]) >= low], "lines": [x for x in f["lines"] if x[0] >= low], "plants": f["plants"]}
            text = json.dumps(cut, ensure_ascii=False, separators=(",", ":")).encode()
            sizes[low] = {"stations": len(cut["stations"]), "lines": len(cut["lines"]), "bytes": len(text), "gzip": len(gzip.compress(text, 9))}
            if low == 45:
                (out / f"{two}.json").write_bytes(text)
        result[two] = {"name": name, "circuit_km": {k: round(v) for k, v in sorted(circuit[code].items())}, "route_km": {k: round(v) for k, v in sorted(route[code].items())},
                       "known_circuit_km": {n: sum(known[two].get(c, 0) for c in cs) for n, cs in KNOWN.items() if any(c in known[two] for c in cs)}, "known_all": known[two], "count": dict(count[code]),
                       "plants": len(mine), "plants_20": len(big), "plants_20_exact": sum(p["accuracy"] == "exact" for p in big), "mw": {k: round(v) for k, v in all_kinds.items()}, "mw_20": {k: round(v) for k, v in kinds.items()},
                       "ember_year": year, "ember_mw": {k: round(v) for k, v in em.items()}, "sizes": sizes}
    (out / "study.json").write_text(json.dumps({"overture": release, "gem": gem_release, "countries": result}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(release, gem_release, len(result))


if __name__ == "__main__":
    main()
