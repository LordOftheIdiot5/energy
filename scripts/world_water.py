"""Water plants worldwide, as mapped in OpenStreetMap (ODbL), for map.html.

Four files in data/world-map/:
  waterworks-v1.json     drinking-water works (man_made=water_works), without the desalination plants
  wastewater-v1.json     wastewater treatment plants (man_made=wastewater_plant)
  desalination-v1.json   works tagged as desalination, or whose own name says so
  pumping-v1.json        pumping stations (man_made=pumping_station), without those that pump gas, oil, brine or other fluids

Sites that volunteers have mapped: coverage differs by country, so this is not a census. OpenStreetMap almost never
records how much water a plant treats, so no capacity is given and nothing is estimated.

  python scripts/world_water.py --out data/world-map [--only pumping]
"""
from __future__ import annotations

import argparse
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from world_data_centres import AGENT, LICENSE, QLEVER, centre_area, merge

ATTRIBUTION = "\u00a9 OpenStreetMap contributors (ODbL), via QLever"
QUERY = ("PREFIX k: <https://www.openstreetmap.org/wiki/Key:> PREFIX geo: <http://www.opengis.net/ont/geosparql#> "
         "SELECT ?o ?w ?name ?op ?sub WHERE { ?o k:%s \"%s\" . ?o geo:hasGeometry/geo:asWKT ?w . "
         "OPTIONAL { ?o k:name ?name } OPTIONAL { ?o k:operator ?op } OPTIONAL { ?o k:substance ?sub } }")
TAGS = {"waterworks": (("man_made", "water_works"),), "wastewater": (("man_made", "wastewater_plant"),),
        "desalination": (("man_made", "desalination_plant"), ("water_works", "desalination")), "pumping": (("man_made", "pumping_station"),)}
MIN_SITES = {"waterworks": 30000, "wastewater": 60000, "desalination": 100, "pumping": 25000}   # fewer: the source is broken, keep our file
# What a pumping station moves, from OpenStreetMap's substance tag. No tag: kept, and nothing is claimed.
PUMPS = {"water": "water", "drinking_water": "drinking water", "rainwater": "rainwater", "drain": "drainage water", "sewage": "sewage", "wastewater": "sewage", "waterwaste": "sewage"}
# "desalination" in the languages of the coasts that use it. Reverse osmosis alone is not enough: it also treats fresh water.
DESAL = re.compile(r"d[eé]sal(in|ad|obr|l?em|t)|dessal|d[eé]ssal|entsalzung|dissala|avsalt|ontzilt|afsalt|опресн|תפלה|תפלת|αφαλ[αά]τ|تحلية|شیرین.?سازی|آب.?شیرین.?کن|淡化|淡水化|담수화", re.I)


def ask(query: str, limit_s: int = 1500) -> list[dict]:
    """One query. The service has an hourly budget and says how long to wait, so wait that long."""
    start = time.monotonic()
    while True:
        try:
            req = Request(QLEVER, data=urlencode({"query": query}).encode(), headers={"User-Agent": AGENT, "Accept": "application/sparql-results+json"})
            with urlopen(req, timeout=300) as r:
                return json.load(r)["results"]["bindings"]
        except HTTPError as e:
            wait = int(e.headers.get("Retry-After") or 60) + 2
            if e.code != 429 or time.monotonic() - start + wait > limit_s:
                raise
            print(f"  busy, waiting {wait} s", flush=True)
            time.sleep(wait)


def objects_of(bindings: list[dict]) -> tuple[dict[str, dict], int]:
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
        text = lambda k: re.sub(r"\s+", " ", (b.get(k) or {}).get("value", "")).strip()[:80] or None
        seen[ident] = {"id": ident, "name": text("name"), "operator": text("op"), "at": (lon, lat), "area": area}
        if "sub" in b:
            seen[ident]["pumps"] = b["sub"]["value"].strip().lower()
    return seen, skipped


def pumping(objects: dict[str, dict]) -> dict[str, dict]:
    """Water and sewage only: the same tag is also used for gas, oil, brine and heating water."""
    out = {}
    for ident, o in objects.items():
        kinds = [k.strip() for k in o.get("pumps", "").split(";") if k.strip()]
        if kinds and not any(k in PUMPS for k in kinds):
            continue
        out[ident] = {**o, "pumps": next((PUMPS[k] for k in kinds if k in PUMPS), None)}
    return out


def split(found: dict[str, list[dict]]) -> dict[str, tuple[dict[str, dict], int]]:
    """Desalination plants are waterworks too: each object goes to one list only."""
    out = {k: objects_of(v) for k, v in found.items()}
    works, desal = out["waterworks"][0], out["desalination"][0]
    for ident in [i for i, o in works.items() if i in desal or (o["name"] and DESAL.search(o["name"]))]:
        desal[ident] = works.pop(ident)
    return out


def document(objects: dict[str, dict], skipped: int, now: str, join: bool = True) -> dict:
    # small sewage pumps can stand close together, so pumping stations are listed as mapped, not joined into sites
    sites = merge(list(objects.values())) if join else list(objects.values())
    rows = []
    for s in sorted(sites, key=lambda s: s["id"]):
        r = [round(s["at"][0], 4), round(s["at"][1], 4), s["area"] or 0, s["name"], s["operator"], s.get("pumps") if not join else None]
        while r[-1] is None or (len(r) == 3 and r[-1] == 0):       # most sites have no name: leave the empty end off
            r.pop()
        rows.append(r)
    return {"schemaVersion": 1, "provider": "OpenStreetMap", "attribution": ATTRIBUTION, "license": LICENSE, "source": QLEVER,
            "retrieved": now, "objects": len(objects), "sites": len(rows), "named": sum(len(r) > 3 and r[3] is not None for r in rows),
            "skipped": skipped,
            "note": "Sites mapped by OpenStreetMap volunteers. Coverage differs by country; not a census. The amount of water treated is not recorded.",
            "rowFields": ["lon", "lat", "areaM2 (0 = mapped as a point)", "name", "operator"] + ([] if join else ["pumps"]), "rows": rows}


def write(path: Path, doc: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    head = json.dumps({k: v for k, v in doc.items() if k != "rows"}, ensure_ascii=False, separators=(",", ":"))
    body = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in doc["rows"])
    path.write_text(head[:-1] + ',"rows":[\n' + body + "\n]}\n", encoding="utf-8", newline="\n")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--raw", type=Path, help="folder with saved answers (key=value.json), instead of asking the service")
    ap.add_argument("--only", choices=["pumping"], help="refresh this file alone")
    a = ap.parse_args(argv)
    found: dict[str, list[dict]] = {}
    for kind, tags in TAGS.items():
        if a.only and kind != a.only:
            continue
        found[kind] = []
        for k, v in tags:
            got = json.loads((a.raw / f"{k}={v}.json").read_text(encoding="utf-8")) if a.raw else ask(QUERY % (k, v))
            print(f"{k}={v}: {len(got)}", flush=True)
            found[kind] += got
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    docs = {}
    if not a.only:
        docs = {k: document(o, s, now) for k, (o, s) in split({k: v for k, v in found.items() if k != "pumping"}).items()}
    objects, skipped = objects_of(found["pumping"])
    kept = pumping(objects)
    docs["pumping"] = {**document(kept, skipped, now, join=False), "otherFluids": len(objects) - len(kept)}
    for kind, doc in docs.items():                                  # check every file before writing any of them
        path = a.out / f"{kind}-v1.json"
        before = json.loads(path.read_text(encoding="utf-8"))["sites"] if path.exists() else 0
        if doc["sites"] < max(MIN_SITES[kind], before * .8):
            raise SystemExit(f"Only {doc['sites']} {kind} sites (published: {before}); keeping the published files")
    for kind, doc in docs.items():
        path = a.out / f"{kind}-v1.json"
        write(path, doc)
        print(f"{kind}: {doc['objects']} objects -> {doc['sites']} sites, {doc['named']} named, skipped {doc['skipped']}, {path.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
