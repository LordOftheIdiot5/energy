"""Sea cables and the density of masts and telephone exchanges, as mapped in OpenStreetMap (ODbL).

  python scripts/telecom_map.py --out data/internet

Writes two files:
  sea-cables-v1.json    telecom lines that volunteers have mapped in the sea. The map is incomplete, so the file also says which
                        well-known systems were looked for by name and which were not found. Nothing is drawn from memory.
  mast-density-v1.json  how many communication towers, towers tagged for mobile, and telephone exchanges are mapped in each
                        half-degree square. The counting is done by the query service: single masts are never fetched or stored.

A mapped mast says nothing about coverage, and an empty square means "none mapped", not "no masts".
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
AGENT = "energy-map-build/1.0"
ATTRIBUTION = "\u00a9 OpenStreetMap contributors (ODbL), via QLever"
LICENSE = "https://opendatacommons.org/licenses/odbl/1-0/"
CELL = 0.5                 # degrees
SIMPLIFY = 0.02            # degrees, about 2 km: an overview map, not a chart for ships
KEEP = 0.8                 # an answer smaller than this share of the published file means a broken source
MIN_LINES, MIN_MASTS = 700, 400_000
KEY = "<https://www.openstreetmap.org/wiki/Key:%s>"
HEAD = ("PREFIX geo: <http://www.opengis.net/ont/geosparql#> PREFIX geof: <http://www.opengis.net/def/function/geosparql/> ")
LAYERS = (("towers", "tower:type", "communication"), ("mobile", "communication:mobile_phone", "yes"),
          ("exchanges", "telecom", "exchange"))
# Well-known systems, looked for by name. A list to test the map with, not a list of all cables.
KNOWN = (("2Africa", r"2africa"), ("AAE-1", r"\baae-?1\b|asia.africa.europe"), ("ACE", r"\bace\b|africa coast to europe"),
         ("Amitié", r"amiti[eé]"), ("BCS / Baltic Sea", r"\bbcs\b|baltic sea"), ("C-Lion1", r"c-?lion"), ("Curie", r"\bcurie\b"),
         ("Dunant", r"dunant"), ("EASSy", r"\beassy\b"), ("EllaLink", r"ellalink"), ("Equiano", r"equiano"), ("Farice", r"farice"),
         ("FASTER", r"\bfaster\b"), ("Grace Hopper", r"grace hopper"), ("Havfrue / AEC-2", r"havfrue|\baec-?2\b"),
         ("Havhingsten", r"havhingsten"), ("Hibernia Express", r"hibernia express"), ("IRIS", r"\biris\b"), ("JUPITER", r"\bjupiter\b"),
         ("MAREA", r"\bmarea\b"), ("NO-UK", r"\bno-uk\b"), ("PEACE", r"\bpeace\b"), ("SeaMeWe-3", r"me-?we.?3"),
         ("SeaMeWe-4", r"me-?we.?4"), ("SeaMeWe-5", r"me-?we.?5"), ("Skagenfiber", r"skagen"), ("Southern Cross", r"southern cross"),
         ("Svalbard", r"svalbard"), ("Tampnet", r"tampnet"), ("WACS", r"\bwacs\b|west africa cable"))


def cable_query() -> str:
    k = lambda x: KEY % x
    return (HEAD + f'SELECT ?o ?w ?name ?chart ?label ?wiki ?start ?disused WHERE {{ ?o {k("communication")} "line" . '
            f'?o geo:hasGeometry/geo:asWKT ?w . {{ ?o {k("submarine")} "yes" }} UNION {{ ?o {k("location")} "underwater" }} '
            f'UNION {{ ?o {k("seamark:type")} "cable_submarine" }} OPTIONAL {{ ?o {k("name")} ?name }} '
            f'OPTIONAL {{ ?o {k("seamark:name")} ?chart }} OPTIONAL {{ ?o {k("seamark:cable_submarine:name")} ?label }} '
            f'OPTIONAL {{ ?o {k("wikipedia")} ?wiki }} OPTIONAL {{ ?o {k("start_date")} ?start }} '
            f'OPTIONAL {{ ?o {k("disused")} ?disused }} }}')


def density_query(key: str, value: str) -> str:
    n = round(1 / CELL)
    return (HEAD + f'SELECT ?x ?y (COUNT(DISTINCT ?o) AS ?n) WHERE {{ ?o {KEY % key} "{value}" . ?o geo:hasGeometry/geo:asWKT ?w . '
            f'BIND(geof:centroid(?w) AS ?c) BIND(FLOOR(geof:longitude(?c)*{n}) AS ?x) BIND(FLOOR(geof:latitude(?c)*{n}) AS ?y) }} '
            'GROUP BY ?x ?y')


def ask(query: str, tries: int = 3) -> list[dict]:
    for n in range(tries):
        try:
            with urlopen(Request(QLEVER, data=urlencode({"query": query}).encode(),
                                 headers={"User-Agent": AGENT, "Accept": "application/sparql-results+json"}), timeout=60) as r:
                return json.load(r)["results"]["bindings"]
        except Exception:
            if n == tries - 1:
                raise
            time.sleep(5 * 2 ** n)
    raise RuntimeError("unreachable")


def points(wkt: str) -> list[tuple[float, float]]:
    """The points of a LINESTRING. Anything else (a node, an area) is not a cable line and gives an empty list."""
    if not wkt.strip().upper().startswith("LINESTRING"):
        return []
    nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?(?:[eE]-?\d+)?", wkt)]
    out = list(zip(nums[::2], nums[1::2]))
    return out if len(out) > 1 and all(-180 <= x <= 180 and -90 <= y <= 90 for x, y in out) else []


def km(line) -> float:
    total = 0.0
    for (x1, y1), (x2, y2) in zip(line, line[1:]):
        a, b, dx = math.radians(y1), math.radians(y2), math.radians(x2 - x1)
        h = math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(dx / 2) ** 2
        total += 2 * 6371.0088 * math.asin(min(1, math.sqrt(h)))
    return total


def simplify(line, tolerance: float = SIMPLIFY):
    """Douglas-Peucker without recursion. The two ends always stay."""
    keep, todo = {0, len(line) - 1}, [(0, len(line) - 1)]
    while todo:
        a, b = todo.pop()
        (x1, y1), (x2, y2) = line[a], line[b]
        dx, dy = x2 - x1, y2 - y1
        size, best, at = dx * dx + dy * dy, tolerance, None
        for i in range(a + 1, b):
            px, py = line[i]
            t = max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / size)) if size else 0
            d = math.hypot(px - x1 - t * dx, py - y1 - t * dy)
            if d > best:
                best, at = d, i
        if at is not None:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [line[i] for i in sorted(keep)]


def looked_for(texts: list[str]) -> tuple[list[str], list[str]]:
    joined = " | ".join(texts).lower()
    found = [name for name, pattern in KNOWN if re.search(pattern, joined)]
    return found, [name for name, _ in KNOWN if name not in found]


def cables(bindings: list[dict], now: str) -> dict:
    value = lambda b, k: ((b.get(k) or {}).get("value") or "").strip()
    rows, texts = {}, []
    for b in bindings:
        ident = value(b, "o").replace("https://www.openstreetmap.org/", "")
        if ident in rows:
            continue
        line = points(value(b, "w"))
        if not line:
            continue
        texts += [value(b, k) for k in ("name", "chart", "label", "wiki")]
        year = re.match(r"\d{4}", value(b, "start"))
        rows[ident] = {"osm": ident, "name": (value(b, "name") or value(b, "label") or value(b, "chart"))[:80] or None, "from": int(year[0]) if year else None,
                       "disused": value(b, "disused") == "yes", "km": round(km(line)),
                       "line": [[round(x, 2), round(y, 2)] for x, y in simplify(line)]}
    found, missing = looked_for(texts)
    out = sorted(rows.values(), key=lambda r: r["osm"])
    return {"schemaVersion": 1, "provider": "OpenStreetMap", "attribution": ATTRIBUTION, "license": LICENSE, "source": QLEVER,
            "retrieved": now, "complete": False,
            "note": "This map is incomplete. It shows sea cables that volunteers have mapped, not all cables. Lines are simplified and are not exact positions. "
                    f"{len(missing)} of {len(KNOWN)} well-known systems were not found by name; a line can also be mapped without a name.",
            "lines": len(out), "named": sum(r["name"] is not None for r in out), "km": sum(r["km"] for r in out),
            "lookedFor": len(KNOWN), "found": found, "notFound": missing, "rows": out}


def square_km(y: int) -> float:
    a, b = math.radians(y * CELL), math.radians((y + 1) * CELL)
    return 6371.0088 ** 2 * math.radians(CELL) * (math.sin(b) - math.sin(a))


def density(answers: dict[str, list[dict]], now: str) -> dict:
    cells: dict[tuple[int, int], dict[str, int]] = {}
    for layer, _, _ in LAYERS:
        for b in answers[layer]:
            if "x" not in b or "y" not in b:
                continue
            x, y = round(float(b["x"]["value"])), round(float(b["y"]["value"]))
            if -180 <= x * CELL < 180 and -90 <= y * CELL < 90:
                cells.setdefault((x, y), {})[layer] = int(b["n"]["value"])
    rows = [[round(x * CELL, 2), round(y * CELL, 2), *(c.get(name, 0) for name, _, _ in LAYERS),
             round(c.get("towers", 0) / square_km(y) * 1000, 2)] for (x, y), c in sorted(cells.items())]
    return {"schemaVersion": 1, "provider": "OpenStreetMap", "attribution": ATTRIBUTION, "license": LICENSE, "source": QLEVER,
            "retrieved": now, "cellDegrees": CELL,
            "note": "Number of masts and telephone exchanges that volunteers have mapped in each square. Mapping differs a lot between countries. "
                    "A mapped mast does not show coverage, and a square that is not listed means none mapped, not none there.",
            "totals": {name: sum(r[i + 2] for r in rows) for i, (name, _, _) in enumerate(LAYERS)},
            "rowFields": ["west", "south", "towers", "mobileTagged", "exchanges", "towersPer1000Km2"], "rows": rows}


def save(path: Path, doc: dict) -> None:
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False, separators=(",", ":"))
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in doc["rows"])
    path.write_text(head[:-1] + ',"rows":[\n' + body + "\n]}\n", encoding="utf-8", newline="\n")
    print(path.name, len(doc["rows"]), "rows", path.stat().st_size, "bytes")


def enough(path: Path, count: int, least: int, get) -> None:
    before = get(json.loads(path.read_text(encoding="utf-8"))) if path.exists() else 0
    if count < max(least, before * KEEP):
        raise SystemExit(f"{path.name}: only {count} (published: {before}); keeping the published file")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    out = ap.parse_args(argv).out
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    sea = cables(ask(cable_query()), now)
    masts = density({name: ask(density_query(k, v)) for name, k, v in LAYERS}, now)
    enough(out / "sea-cables-v1.json", sea["lines"], MIN_LINES, lambda d: d["lines"])
    enough(out / "mast-density-v1.json", masts["totals"]["towers"], MIN_MASTS, lambda d: d["totals"]["towers"])
    out.mkdir(parents=True, exist_ok=True)
    save(out / "sea-cables-v1.json", sea)
    save(out / "mast-density-v1.json", masts)
    print(f"{sea['lines']} lines, {sea['km']} km, not found by name: {', '.join(sea['notFound'])}; totals {masts['totals']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
