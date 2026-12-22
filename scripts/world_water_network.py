"""Canals and water towers worldwide from OpenStreetMap, through Overture Maps, as input for the World map tiles.

Overture sorts OpenStreetMap waterways into canals, ditches and drains; only canals are used here (lines, not outlines).
Overture does not carry pumping stations: those come from scripts/world_water.py.

Each feature gets a "tippecanoe" minzoom. Canals: long named ones and ship canals first. Water towers have no size to
rank by, so each zoom level shows one tower per small square of the screen; from zoom 9 every tower is there.

Usage: python scripts/world_water_network.py --release 2026-12-16.0 --out build/water [--bbox w,s,e,n] [--threads 4]
"""
from __future__ import annotations

import argparse
import json
import math
import re
import time
from pathlib import Path

from world_grid_extract import ATTRIBUTION, LICENSE, clean

ALL_TOWERS_ZOOM = 9
CELL_PX = 3              # one tower per 3 x 3 pixel square while zoomed out
MIN_COUNTS = {"canals": 400_000, "towers": 90_000}
SHIP = {"yes", "designated", "permissive", "motor"}


def use_of(cemt: str | None, boat: str | None, ship: str | None, usage: str | None, service: str | None) -> str | None:
    """What the mappers say the canal is for. Most canals carry no such tag; then nothing is claimed."""
    if (cemt and cemt.strip() not in ("0", "no")) or (ship or "").lower() in SHIP:
        return "ship"
    if (boat or "").lower() in SHIP:
        return "boat"
    if "irrigation" in f"{usage or ''} {service or ''}".lower():
        return "irrigation"
    return None


def metres(text: str | None) -> float | None:
    """'22', '22 m' or '22.5' -> metres. Other units and junk -> None."""
    m = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*m?\s*", text or "")
    v = float(m.group(1)) if m else 0
    return round(v, 1) if 0 < v <= 500 else None


def canal_minzoom(use: str | None, named_km: float | None) -> int:
    """named_km: length of all pieces with this name in the same part of the world; None = the piece has no name."""
    km = named_km or 0
    if km >= 100:
        return 1
    if use == "ship" or km >= 40:
        return 3
    if use == "boat" or km >= 10:
        return 5
    return 7 if named_km is not None else 8


class Thin:
    """The lowest zoom at which a point is the first one in its square of the screen."""

    def __init__(self) -> None:
        self.taken: list[set[tuple[int, int]]] = [set() for _ in range(ALL_TOWERS_ZOOM)]

    def minzoom(self, lon: float, lat: float) -> int:
        lat = max(-85.0, min(85.0, lat))
        x = (lon + 180) / 360
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
        for z, taken in enumerate(self.taken):
            n = 512 * 2 ** z / CELL_PX
            cell = (int(x * n), int(y * n))
            if cell not in taken:
                for deeper in range(z, ALL_TOWERS_ZOOM):      # it keeps its square at every deeper zoom
                    m = 512 * 2 ** deeper / CELL_PX
                    self.taken[deeper].add((int(x * m), int(y * m)))
                return z
        return ALL_TOWERS_ZOOM


def line(minzoom: int, props: dict, geometry: str) -> str:
    props = {k: v for k, v in props.items() if v is not None}
    return '{"type":"Feature","tippecanoe":{"minzoom":%d},"properties":%s,"geometry":%s}\n' % (
        minzoom, json.dumps(props, ensure_ascii=False, separators=(",", ":")), geometry)


def extract(release: str, out: Path, bbox=None, threads: int = 4) -> dict:
    import duckdb
    con = duckdb.connect()
    con.execute(f"SET threads={int(threads)}; INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
    src = lambda kind: f"read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=base/type={kind}/*', hive_partitioning=1)"
    where = ""
    if bbox:
        w, s, e, n = bbox
        where = f" AND bbox.xmin <= {e} AND bbox.xmax >= {w} AND bbox.ymin <= {n} AND bbox.ymax >= {s}"
    out.mkdir(parents=True, exist_ok=True)
    counts, uses = {}, {}
    # an approximate length (degrees with a latitude factor): good enough to rank names, and used for nothing else
    canals = f"""WITH c AS (SELECT names.primary AS name, source_tags['CEMT'] AS cemt, source_tags['boat'] AS boat, source_tags['ship'] AS ship,
                      source_tags['usage'] AS usage, source_tags['service'] AS service, source_tags['width'] AS width, source_tags['operator'] AS op,
                      ST_Length(geometry) * 111.2 * (1 + cos(radians(bbox.ymin))) / 2 AS km, bbox.xmin AS x, bbox.ymin AS y, ST_AsGeoJSON(geometry) AS g
                    FROM {src('water')} WHERE subtype = 'canal' AND class = 'canal' AND ST_GeometryType(geometry) IN ('LINESTRING', 'MULTILINESTRING'){where})
                 SELECT name, cemt, boat, ship, usage, service, width, op, g,
                   CASE WHEN name IS NULL THEN NULL ELSE sum(km) OVER (PARTITION BY name, floor(x / 6), floor(y / 6)) END AS named_km FROM c"""
    towers = f"""SELECT names.primary AS name, source_tags['operator'] AS op, source_tags['height'] AS height, source_tags['start_date'] AS built,
                   ST_X(ST_Centroid(geometry)) AS x, ST_Y(ST_Centroid(geometry)) AS y
                 FROM {src('infrastructure')} WHERE (class = 'water_tower' OR source_tags['man_made'] = 'water_tower'){where} ORDER BY name IS NULL, id"""
    t = time.time()
    cur, n = con.execute(canals), 0
    with open(out / "canals.geojsonl", "w", encoding="utf-8", newline="\n") as f:
        while rows := cur.fetchmany(50_000):
            for name, cemt, boat, ship, usage, service, width, op, g, named_km in rows:
                use = use_of(cemt, boat, ship, usage, service)
                f.write(line(canal_minzoom(use, named_km), {"use": use, "name": clean(name), "cemt": clean(cemt, 8), "width": metres(width), "op": clean(op, 40)}, g))
                uses[use or "not tagged"] = uses.get(use or "not tagged", 0) + 1
                n += 1
    counts["canals"] = n
    print(f"canals: {n:,} pieces in {time.time() - t:.0f} s, use {uses}", flush=True)
    t, n, thin = time.time(), 0, Thin()
    cur = con.execute(towers)
    with open(out / "towers.geojsonl", "w", encoding="utf-8", newline="\n") as f:
        while rows := cur.fetchmany(50_000):
            for name, op, height, built, x, y in rows:
                f.write(line(thin.minzoom(x, y), {"name": clean(name), "op": clean(op, 40), "height": metres(height), "built": clean(built, 12)},
                             '{"type":"Point","coordinates":[%.6f,%.6f]}' % (x, y)))
                n += 1
    counts["towers"] = n
    print(f"towers: {n:,} in {time.time() - t:.0f} s", flush=True)
    meta = {"schemaVersion": 1, "release": release, "counts": counts, "canalUse": uses, "attribution": ATTRIBUTION, "license": LICENSE,
            "source": f"https://docs.overturemaps.org/guides/base/ (release {release})"}
    (out / "meta.json").write_text(json.dumps(meta, indent=1) + "\n", encoding="utf-8")
    return meta


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--release", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--bbox", help="w,s,e,n for a test extract")
    ap.add_argument("--threads", type=int, default=4)
    a = ap.parse_args(argv)
    bbox = [float(x) for x in a.bbox.split(",")] if a.bbox else None
    meta = extract(a.release, Path(a.out), bbox, a.threads)
    if not bbox and any(meta["counts"][k] < least for k, least in MIN_COUNTS.items()):
        raise SystemExit(f"Too few features {meta['counts']}: refusing a partial water network")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
