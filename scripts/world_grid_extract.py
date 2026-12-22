"""Worldwide electricity grid from OpenStreetMap, through Overture Maps (base theme, infrastructure type).

Pulls transmission lines, underground/submarine cables and substations with their voltage, and writes
GeoJSON-lines files for the tile build (tippecanoe). Overture publishes OpenStreetMap data under the ODbL:
attribution "© OpenStreetMap contributors, via Overture Maps Foundation", and the derived tiles stay ODbL.

Each feature gets a "tippecanoe" minzoom by voltage, so the world view shows the backbone and detail appears
as you zoom in.

Usage: python scripts/world_grid_extract.py --release 2026-12-16.0 --out build/world-grid [--bbox w,s,e,n] [--threads 4]
"""
from __future__ import annotations

import argparse
import json
import re
import time
from pathlib import Path

ATTRIBUTION = "\u00a9 OpenStreetMap contributors (ODbL), via Overture Maps Foundation"
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"
NUM = re.compile(r"\d+(?:\.\d+)?")


def kv_of(voltage: str | None) -> int | None:
    """Highest voltage in an OSM voltage tag, in kV. '400000;220000' -> 400; '132 kV' -> 132; junk -> None."""
    if not voltage:
        return None
    best = None
    for part in re.split(r"[;,/]", voltage):
        m = NUM.search(part.replace(" ", ""))
        if not m:
            continue
        v = float(m.group())
        kv = v if "kv" in part.lower() else v / 1000  # OSM voltage is in volts unless the mapper wrote "kV"
        if 0 < kv <= 1500:
            best = kv if best is None else max(best, kv)
    return None if best is None else (round(best, 1) if best < 10 else round(best))


def band(kv: int | None) -> str:
    if kv is None:
        return "unknown"
    for lo, name in ((500, "500+"), (300, "300-499"), (200, "200-299"), (100, "100-199"), (50, "50-99")):
        if kv >= lo:
            return name
    return "<50"


def line_minzoom(kv: int | None, cls: str) -> int:
    if kv is None:
        return 8
    if kv >= 300:
        return 0
    if kv >= 200:
        return 3
    if kv >= 100:
        return 5
    if kv >= 50:
        return 7
    return 9


def station_minzoom(kv: int | None) -> int:
    if kv is None:
        return 10
    if kv >= 300:
        return 4
    if kv >= 100:
        return 6
    return 9


def clean(s, n=60):
    s = (s or "").strip()
    return s[:n] if s else None


def extract(release: str, out: Path, bbox=None, threads: int = 4) -> dict:
    import duckdb
    con = duckdb.connect()
    con.execute(f"SET threads={int(threads)}; INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
    src = f"read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=base/type=infrastructure/*', hive_partitioning=1)"
    where = ""
    if bbox:
        w, s, e, n = bbox
        where = f" AND bbox.xmin <= {e} AND bbox.xmax >= {w} AND bbox.ymin <= {n} AND bbox.ymax >= {s}"
    out.mkdir(parents=True, exist_ok=True)
    counts = {}
    queries = {
        "lines": f"""SELECT id, class, source_tags['voltage'] AS voltage, source_tags['cables'] AS cables, source_tags['operator'] AS operator,
                      names.primary AS name, ST_AsGeoJSON(geometry) AS g
                     FROM {src} WHERE subtype = 'power' AND class IN ('power_line', 'cable'){where}""",
        "substations": f"""SELECT id, class, source_tags['voltage'] AS voltage, source_tags['operator'] AS operator, names.primary AS name,
                      source_tags['substation'] AS kind, ST_AsGeoJSON(ST_PointOnSurface(geometry)) AS g
                     FROM {src} WHERE subtype = 'power' AND class = 'substation'{where}""",
    }
    for layer, q in queries.items():
        t = time.time()
        cur = con.execute(q)
        n = 0
        with open(out / f"{layer}.geojsonl", "w", encoding="utf-8", newline="\n") as f:
            while True:
                rows = cur.fetchmany(50_000)
                if not rows:
                    break
                for r in rows:
                    if layer == "lines":
                        _id, cls, volt, cables, op, name, g = r
                        kv = kv_of(volt)
                        props = {"kv": kv, "band": band(kv), "cls": "cable" if cls == "cable" else "line"}
                        mz = line_minzoom(kv, cls)
                    else:
                        _id, cls, volt, op, name, kind, g = r
                        kv = kv_of(volt)
                        props = {"kv": kv, "band": band(kv)}
                        if kind:
                            props["kind"] = clean(kind, 20)
                        mz = station_minzoom(kv)
                    if name:
                        props["name"] = clean(name)
                    if op:
                        props["op"] = clean(op, 40)
                    props = {k: v for k, v in props.items() if v is not None}
                    f.write('{"type":"Feature","tippecanoe":{"minzoom":%d},"properties":%s,"geometry":%s}\n'
                            % (mz, json.dumps(props, ensure_ascii=False, separators=(",", ":")), g))
                    n += 1
        counts[layer] = n
        print(f"{layer}: {n:,} features in {time.time() - t:.0f} s", flush=True)
    meta = {"schemaVersion": 1, "release": release, "counts": counts, "attribution": ATTRIBUTION, "license": LICENSE,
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
    if not bbox and (meta["counts"]["lines"] < 500_000 or meta["counts"]["substations"] < 300_000):
        raise SystemExit(f"Too few features {meta['counts']}: refusing a partial grid")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
