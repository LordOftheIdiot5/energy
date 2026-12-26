"""Nordic grid and power plants in one small file, for the Simulated map's "find real power" (map.html, world-map-sim.js).

What it holds, for Norway, Sweden, Finland and Denmark:
  areas      the 12 electricity price areas, simplified outlines (entsoe-py, MIT), and neighbouring land to rule places out
  stations   substations of 45 kV and more, with every mapped voltage (OpenStreetMap via Overture Maps, ODbL)
  lines      overhead lines and cables of 45 kV and more, simplified to about 50 m (same source)
  plants     operating power plants of 20 MW and more (Global Energy Monitor, CC BY 4.0)

Left out on purpose, because a new site cannot simply be connected there: direct-current links, railway supply
(16.7 Hz, "traction"), and substations mapped as belonging to an industrial site. Capacity left on the grid is not in any
of these sources, and the file says so.

Usage: python scripts/nordic_power.py --latest work --out data/world-map/nordic-power-v1.json [--report report.md] [--accept]
         finds the newest releases itself and keeps the downloads in the folder work. This is how .github/workflows/nordic-grid-refresh.yml runs it.
         The file at --out is the last good one: it stays if a source fails or if the new one is much smaller (--accept takes it anyway).
       python scripts/nordic_power.py --release 2026-12-16.0 --plants integrated_map.csv --gem-release 2026-09
         --zones folder --world ne_50m_admin_0_countries.geojson --out data/world-map/nordic-power-v1.json [--raw saved.parquet]
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gem_power_plants as gem  # noqa: E402
import norway_wind  # noqa: E402
import plant_doubts  # noqa: E402
from world_grid_extract import ATTRIBUTION, clean  # noqa: E402

ZONES = {"NO1": "Norway", "NO2": "Norway", "NO3": "Norway", "NO4": "Norway", "NO5": "Norway", "SE1": "Sweden", "SE2": "Sweden", "SE3": "Sweden", "SE4": "Sweden",
         "FI": "Finland", "DK1": "Denmark", "DK2": "Denmark"}
NORDIC = {"Norway", "Sweden", "Finland", "Denmark"}
NEIGHBOURS = ("RUS", "EST", "LVA", "LTU", "POL", "DEU", "BLR")
BOX = (3, 54, 32, 72)
MIN_KV, MIN_MW = 45, 20
AGENT = "Mozilla/5.0 (compatible; open-data-reader/1.0)"
OVERTURE = "https://stac.overturemaps.org/catalog.json"
OUTLINES = "https://raw.githubusercontent.com/EnergieID/entsoe-py/master/entsoe/geo/geojson/{}.geojson"
WORLD = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_countries.geojson"
LOST = 0.1                     # share of the substations, lines or plants that may go between two runs
DIRECT = {250, 285, 350}       # and anything above 430 kV: in the Nordic countries only direct-current links use these
NUM = re.compile("[0-9]+(?:[.][0-9]+)?")


def voltages(tag: str | None) -> list[int]:
    """Every voltage in an OSM voltage tag, in kV, highest first. '420000;132000;22000' -> [420, 132, 22]"""
    out = set()
    for part in re.split("[;,/]", tag or ""):
        m = NUM.search(part.replace(" ", ""))
        if m:
            v = float(m.group())
            kv = v if "kv" in part.lower() else v / 1000
            if 1 <= kv <= 1500:
                out.add(round(kv))
    return sorted(out, reverse=True)


def alternating(frequency: str | None) -> bool:
    """False for direct current (0) and railway supply (16.7 Hz). No tag means ordinary 50 Hz."""
    parts = [p.strip() for p in (frequency or "").split(";") if p.strip()]
    return not parts or any(p.startswith("50") for p in parts)


def number(tag: str | None) -> int | None:
    m = NUM.match((tag or "").strip())
    n = int(float(m.group())) if m else 0
    return n if 1 <= n <= 12 else None


def circuits(tag: str | None, cables: str | None) -> int:
    """Circuits on a line: as tagged, else from the number of wires (three to a circuit), else one."""
    n, c = number(tag), number(cables)
    return n or (max(1, c // 3) if c else 1)


def at_the_top(voltage: str | None, tag: str | None, cables: str | None) -> tuple[int, str, bool]:
    """(circuits at the highest voltage, the other voltages on the same masts as '132/66', whether the map says so).

    Masts often carry several voltages, and the map gives one number of circuits for all of them. Only where it lists a voltage for
    every circuit do we know how many run at the highest one. Otherwise it is counted as one, the least there can be."""
    n, kvs = circuits(tag, cables), voltages(voltage)
    if len(kvs) < 2:
        return n, "", True
    every = [v for part in re.split("[;,/]", voltage) for v in voltages(part)]
    known = len(every) == n
    return every.count(kvs[0]) if known else 1, "/".join(map(str, kvs[1:4])), known


def ask(url: str, method: str = "GET"):
    """The answer, or None when it is not there. Anything else that goes wrong is tried three times."""
    for wait in (5, 20, None):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}, method=method), timeout=120)
        except OSError as e:
            if isinstance(e, urllib.error.HTTPError) and e.code == 404:
                return None
            if wait is None:
                raise
            time.sleep(wait)


def save(url: str, target: Path) -> Path:
    if not target.exists():
        r = ask(url)
        if r is None:
            raise RuntimeError(f"Not there any more: {url}")
        part = target.with_suffix(".part")
        with r, open(part, "wb") as f:
            while block := r.read(1 << 20):
                f.write(block)
        part.replace(target)
    return target


def newest_plants(today, there=lambda url: ask(url, "HEAD") is not None) -> str:
    """The newest release of the plant list, YYYY-MM. There is no list of releases, so the months are tried backwards."""
    y, m = today.year, today.month
    for _ in range(18):
        if there(gem.URL.format(r=f"{y}-{m:02}")):
            return f"{y}-{m:02}"
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    raise RuntimeError("No release of the plant list in the last 18 months")


def latest(work: Path) -> dict:
    """Everything build needs, downloaded into work, as the arguments a person would give."""
    work.mkdir(parents=True, exist_ok=True)
    release, plants = json.load(ask(OVERTURE))["latest"], newest_plants(datetime.now(timezone.utc))
    for z in ZONES:
        save(OUTLINES.format(outline_name(z)), work / f"{outline_name(z)}.geojson")
    return {"release": release, "gem_release": plants, "zones": str(work), "world": str(save(WORLD, work / "world.geojson")),
            "plants": str(save(gem.URL.format(r=plants), work / f"plants-{plants}.csv")), "raw": str(work / f"grid-{release}.parquet")}


def outline_name(zone: str) -> str:
    return zone if zone == "FI" else zone[:2] + "_" + zone[2:]


COUNTED = ("stations", "lines", "plants")


def shrunk(old: dict, new: dict) -> list[str]:
    """What went missing, in words. Too much missing means a source changed, not the grid."""
    return [f"{k}: {len(new[k])} left of {len(old[k])}" for k in COUNTED if len(new[k]) < len(old[k]) * (1 - LOST)]


def told(old: dict, new: dict) -> str:
    """The report for the pull request."""
    spot = lambda d: {(s[0], s[1]) for s in d["stations"]}  # noqa: E731
    lines = ["| Grid file | Before | Now |", "|---|---|---|", *(f"| {k.capitalize()} | {len(old[k]):,} | {len(new[k]):,} |" for k in COUNTED)]
    return "\n".join(lines + ["", f"{len(spot(new) - spot(old))} substations are new or moved, {len(spot(old) - spot(new))} are gone or moved.", "",
                              "Wind farms in Norway that NVE does not confirm, left out: " + "; ".join(f"{x[0]}, {x[1]} MW ({x[2]})" for x in new.get("plantsLeftOut", [])), "",
                              f"Now from: {new['sources']['grid']}; {new['sources']['plants']}. Before: {old['sources']['grid']}; {old['sources']['plants']}."]) + "\n"


def pull(release: str, target: Path, box: tuple = BOX) -> None:
    import duckdb
    w, s, e, n = box
    con = duckdb.connect()
    con.execute("SET threads=4; INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
    con.execute(f"""COPY (SELECT id, class, source_tags['voltage'] AS voltage, source_tags['operator'] AS operator, names.primary AS name,
        source_tags['substation'] AS kind, source_tags['circuits'] AS circuits, source_tags['cables'] AS cables, source_tags['frequency'] AS frequency,
        ST_AsGeoJSON(CASE WHEN class = 'substation' THEN ST_PointOnSurface(geometry) ELSE geometry END) AS g
        FROM read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=base/type=infrastructure/*', hive_partitioning=1)
        WHERE subtype = 'power' AND class IN ('power_line', 'cable', 'substation') AND source_tags['voltage'] IS NOT NULL
          AND bbox.xmin <= {e} AND bbox.xmax >= {w} AND bbox.ymin <= {n} AND bbox.ymax >= {s}) TO '{target.as_posix()}' (FORMAT parquet)""")


def rows(path: Path) -> list[dict]:
    import duckdb
    cur = duckdb.connect().execute("SELECT * FROM read_parquet(?)", [path.as_posix()])
    names = [d[0] for d in cur.description]
    return [dict(zip(names, r)) for r in cur.fetchall()]


def grid(found: list[dict], near) -> tuple[list, list, list]:
    """near(lon, lat): whether a point belongs to the Nordic price areas or the sea right outside them.
    The third list says which lines share their masts: [number of the line, the other voltages, 1 if the map says how many circuits run at the highest]."""
    from shapely.geometry import shape
    stations, lines = [], []
    for r in found:
        kv = voltages(r["voltage"])
        if not kv or kv[0] < MIN_KV or not alternating(r["frequency"]) or kv[0] > 430 or kv[0] in DIRECT:
            continue
        g = shape(json.loads(r["g"]))
        if r["class"] == "substation":
            if (r["kind"] or "") in ("industrial", "traction", "converter") or not near(g.x, g.y):
                continue
            stations.append([round(g.x, 4), round(g.y, 4), "/".join(map(str, kv[:4])), clean(r["name"]) or "", clean(r["operator"], 40) or "", 1 if r["kind"] == "generation" else 0])
            continue
        for part in getattr(g, "geoms", [g]):
            if part.geom_type != "LineString":
                continue
            c = list(part.simplify(0.0005).coords)
            if not any(near(x, y) for x, y in (c[0], c[len(c) // 2], c[-1])):
                continue
            q = [(round(x * 1e4), round(y * 1e4)) for x, y in c]
            flat = [q[0][0], q[0][1]]
            for a, b in zip(q, q[1:]):
                if a != b:
                    flat += [b[0] - a[0], b[1] - a[1]]
            if len(flat) > 2:
                n, others, known = at_the_top(r["voltage"], r["circuits"], r["cables"])
                lines.append(([kv[0], 1 if r["class"] == "cable" else 0, n] + flat, others, int(known)))
    lines.sort()
    return sorted(stations), [x[0] for x in lines], [[i, others, known] for i, (_, others, known) in enumerate(lines) if others]


def outline(geometry, tolerance: float) -> list:
    """Outer rings only, without specks: [[lon, lat], ...] per ring."""
    parts = sorted(getattr(geometry, "geoms", [geometry]), key=lambda p: -p.area)
    return [[[round(x, 3), round(y, 3)] for x, y in p.simplify(tolerance).exterior.coords] for i, p in enumerate(parts) if p.geom_type == "Polygon" and (i == 0 or p.area > 0.0005)]


def build(found, plants, zones: dict, others: list, release: str, gem_release: str, aland=None) -> dict:
    from shapely import prepare
    from shapely.geometry import Point
    from shapely.ops import unary_union
    whole, land = unary_union([z.buffer(0) for z in zones.values()] + ([aland] if aland is not None else [])), unary_union(others) if others else None
    reach = whole.buffer(0.6)
    prepare(whole)
    prepare(reach)
    if land is not None:
        prepare(land)

    def near(x, y):
        p = Point(x, y)
        return whole.contains(p) or (reach.contains(p) and not (land is not None and land.contains(p)))
    stations, lines, shared = grid(found, near)
    big = [[p["lon"], p["lat"], p["type"], p["mw_operating"], p["name"]] for p in plants if p["country"] in NORDIC and p["status"] == "operating" and p["mw_operating"] >= MIN_MW]
    return {"schemaVersion": 1, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "note": "Mapped lines and substations of 45 kV and more. Direct-current links, railway supply and industrial substations are left out. "
                    "How much more power a line or substation can deliver is not in these sources; only the grid company can say.",
            "sources": {"grid": f"{ATTRIBUTION} ({release})", "gridLicense": "https://opendatacommons.org/licenses/odbl/1-0/",
                        "plants": gem.attribution(gem_release), "plantsLicense": gem.LICENSE,
                        "areas": "Price area outlines: entsoe-py (EnergieID, Frank Boerman), MIT, simplified; neighbouring land: Natural Earth, public domain"},
            "stationFields": ["lon", "lat", "kv", "name", "operator", "atPowerPlant"], "plantFields": ["lon", "lat", "type", "mw", "name"],
            "lineFormat": "kv, 1 for a cable, circuits, then lon and lat in ten-thousandths of a degree and the steps from there",
            "sharedFormat": "number of the line, the other voltages on the same masts, 1 if the map says how many circuits run at the highest voltage; if 0, one is counted",
            # Aland is Finnish but is priced with SE3
            "areas": [{"zone": z, "country": ZONES[z], "rings": outline(g, 0.005)} for z, g in zones.items()]
            + ([{"zone": "SE3", "country": "Finland", "rings": outline(aland, 0.005)}] if aland is not None else []),
            "outside": [r for g in others for r in outline(g, 0.01)],
            "stations": stations, "lines": lines, "shared": shared, "plants": big}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--latest", metavar="FOLDER", help="find and download the newest releases into this folder; the arguments below are then not needed")
    given = ("release", "plants", "gem_release", "zones", "world")
    for x in given:
        ap.add_argument("--" + x.replace("_", "-"))
    ap.add_argument("--raw", help="keep the pulled rows here, and use them if the file exists")
    ap.add_argument("--report", help="write what changed here, as Markdown")
    ap.add_argument("--accept", action="store_true", help="take a file that is much smaller than the last one")
    a = ap.parse_args(argv)
    if a.latest:
        vars(a).update(latest(Path(a.latest)))
    elif not all(getattr(a, x) for x in given):
        ap.error("give --latest, or all of --release --plants --gem-release --zones --world")
    from shapely.geometry import box, shape
    raw = Path(a.raw) if a.raw else Path(a.out).with_suffix(".parquet")
    if not raw.exists():
        part = raw.with_suffix(".part")          # half a download must not pass for a whole one next time
        pull(a.release, part)
        part.replace(raw)
    zones = {}
    for z in ZONES:
        zones[z] = shape(json.loads((Path(a.zones) / f"{outline_name(z)}.geojson").read_text(encoding="utf-8"))["features"][0]["geometry"])
    world = json.loads(Path(a.world).read_text(encoding="utf-8"))["features"]
    others = [shape(f["geometry"]).buffer(0).intersection(box(*BOX)) for f in world if f["properties"]["ADM0_A3"] in NEIGHBOURS]
    aland = next((shape(f["geometry"]).buffer(0) for f in world if f["properties"]["ADM0_A3"] == "ALD"), None)
    with open(a.plants, encoding="utf-8", errors="replace", newline="") as f:
        kept, left, notes = norway_wind.checked(csv.DictReader(f))
    plants = gem.plants(kept)
    d = build(rows(raw), plants, zones, others, a.release, a.gem_release, aland)
    d["plantsLeftOut"] = [x for x in left if x[1] >= MIN_MW]
    shown = {p[4] for p in d["plants"]}
    d["plantNotes"] = sorted([x for x in notes if x[0] in shown] + plant_doubts.said(d["plants"]))
    d["sources"]["windInNorway"] = json.loads(norway_wind.OUT.read_text(encoding="utf-8"))["source"]
    if len(d["stations"]) < 3000 or len(d["lines"]) < 5000 or len(d["plants"]) < 400:
        raise SystemExit(f"Too little: {len(d['stations'])} substations, {len(d['lines'])} lines, {len(d['plants'])} plants. The published file is kept.")
    if Path(a.out).exists():
        old = json.loads(Path(a.out).read_text(encoding="utf-8"))
        if shrunk(old, d) and not a.accept:
            raise SystemExit(f"Much smaller than the last file ({'; '.join(shrunk(old, d))}). The published file is kept.")
        if a.report:
            Path(a.report).write_text(told(old, d), encoding="utf-8")
        if {**old, "generated": None} == {**json.loads(json.dumps(d)), "generated": None}:
            print("Nothing changed. The file is left as it is.")
            return 0
    Path(a.out).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print({k: len(d[k]) for k in ("areas", "outside", "stations", "lines", "plants")}, Path(a.out).stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
