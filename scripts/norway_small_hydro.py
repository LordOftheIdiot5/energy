"""Norway's hydro plants under 20 MW in one small file, for "Show what's here" on the Simulated map (world-map-real.js).

Two open sources of NVE, the Norwegian Water Resources and Energy Directorate, both under NLOD 1.0 and with the same plant numbers:
  the live register           NVE's register of hydro plants in operation: name size and normal yearly production, 1991-2020 (read as in scripts/hydro_extended.py)
  the map service below       where each power station stands
Only plants that are in both are kept. The plants of 20 MW and more come from another source, data/world-map/nordic-power-v1.json.

Left out, and counted in the file:
  pumps               they use power
  under 0.1 MW        smaller than what the page can show
  maybe counted       a unit within 3 km of a large plant whose size in the other source is larger than in NVE's register by about this unit

Usage: python scripts/norway_small_hydro.py [--saved folder] [--accept]
  The last good file stays if NVE does not answer, or if more than a tenth of the plants would go (--accept takes it anyway).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from hydro_extended import PLANTS, plant_records  # noqa: E402

OUT = ROOT / "data/world-map/norway-small-hydro-v1.json"
LARGE = ROOT / "data/world-map/nordic-power-v1.json"
LAYER = "https://gis3.nve.no/map/rest/services/Mapservices/VassdragsreguleringVannkraft/MapServer/1/query"
AGENT = "Mozilla/5.0 (compatible; open-data-reader/1.0)"
MIN_MW, MAX_MW, PAGE = .1, 20, 1000


def km(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 110.57)


def read(url: str, saved: Path | None, name: str):
    """NVE's answer; with a folder it is kept there and read again from it."""
    kept = saved / name if saved else None
    if kept and kept.exists():
        return json.loads(kept.read_bytes())
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=60) as r:
        raw = r.read()
    if kept:
        saved.mkdir(parents=True, exist_ok=True)
        kept.write_bytes(raw)
    time.sleep(1)
    return json.loads(raw)


def places(saved: Path | None = None) -> list[dict]:
    """Every power station of the layer: [{nr, mw, lon, lat}]. NVE answers a thousand at a time."""
    out, start = [], 0
    while True:
        url = f"{LAYER}?where=1%3D1&outFields=vannkraftverkNr,maksYtelse_MW&orderByFields=OBJECTID&outSR=4326&f=json&resultOffset={start}&resultRecordCount={PAGE}"
        d = read(url, saved, f"nve-{start}.json")
        if "features" not in d:
            raise ValueError(f"NVE: {str(d.get('error'))[:200]}")
        for f in d["features"]:
            g, a = f.get("geometry") or {}, f["attributes"]
            if g.get("x") and g.get("y") and a.get("vannkraftverkNr"):
                out.append({"nr": a["vannkraftverkNr"], "mw": a.get("maksYtelse_MW") or 0, "lon": g["x"], "lat": g["y"]})
        if not d.get("exceededTransferLimit"):
            return out
        start += PAGE


def build(stations: list[dict], register: list[dict], large: list[list]) -> dict:
    at = {}
    for s in stations:      # a plant with several power stations stands at its largest one
        if s["nr"] not in at or s["mw"] > at[s["nr"]]["mw"]:
            at[s["nr"]] = s
    left = {"pumps": 0, "tooSmall": 0, "noPlace": 0, "maybeCounted": []}
    both = [(r, at.get(r["id"])) for r in register if (r.get("capacity_mw") or 0) > 0]
    big = [(r, p) for r, p in both if p and r["capacity_mw"] >= MAX_MW]
    first = lambda s: "".join(c for c in s.lower() if c.isalpha())[:6]      # noqa: E731
    counted = []      # a large plant of the other source, and by how much it is larger than the same plant in the register
    for p in large:
        if p[2] != "hydro" or not p[3]:
            continue
        near = sorted((km(p, (q["lon"], q["lat"])), r["capacity_mw"], r["name"]) for r, q in big if km(p, (q["lon"], q["lat"])) < 6)
        same = [n for n in near if first(n[2]) == first(p[4])] or near
        if same:
            counted.append((p, p[3] - same[0][1]))
    plants = []
    for r, p in both:
        mw = r["capacity_mw"]
        if mw >= MAX_MW:
            continue
        if r.get("type") == "Pumpe":
            left["pumps"] += 1
        elif mw < MIN_MW:
            left["tooSmall"] += 1
        elif not p or not (4 < p["lon"] < 32 and 57 < p["lat"] < 72):
            left["noPlace"] += 1
        elif mw >= 1 and any(km(q, (p["lon"], p["lat"])) < 3 and abs(rest - mw) <= max(.6, .15 * mw) for q, rest in counted):
            left["maybeCounted"].append([r["id"], r["name"].strip()])
        else:
            plants.append([round(p["lon"], 4), round(p["lat"], 4), round(mw, 2), r["name"].strip(), round(r["annual_generation_gwh_1991_2020"], 2) if (r.get("annual_generation_gwh_1991_2020") or 0) > 0 else None])
    left["maybeCounted"].sort()
    return {"plants": sorted(plants), "leftOut": left}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--saved", type=Path)
    ap.add_argument("--accept", action="store_true")
    ap.add_argument("--report", type=Path)
    a = ap.parse_args()
    large = json.loads(LARGE.read_text(encoding="utf-8"))["plants"]
    made, today = build(places(a.saved), plant_records(read(PLANTS, a.saved, "register.json")), large), datetime.now(timezone.utc).strftime("%Y-%m-%d")
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else None
    if old and len(made["plants"]) < .9 * len(old["plants"]) and not a.accept:
        print(f"Only {len(made['plants'])} plants instead of {len(old['plants'])}. The last good file stays.", file=sys.stderr)
        return 1
    n, was, left = len(made["plants"]), len(old["plants"]) if old else 0, made["leftOut"]
    line = f"Norway's small hydro: {n} plants (before: {was}), {sum(p[2] for p in made['plants']):.0f} MW. Left out: {left['pumps']} pumps, {left['tooSmall']} under {MIN_MW} MW, {left['noPlace']} without a place, {len(left['maybeCounted'])} maybe counted in a large plant ({', '.join(f'{name} (NVE {nr})' for nr, name in left['maybeCounted'])})."
    print(line)
    if a.report:
        a.report.write_text(line + "\n", encoding="utf-8")
    if old and old["plants"] == made["plants"] and old["leftOut"] == left:
        print("Nothing changed.")
        return 0
    head = {"schemaVersion": 1, "generated": today, "source": f"NVE, the Norwegian Water Resources and Energy Directorate, hydro plants in operation ({today}), NLOD 1.0",
            "license": "http://data.norge.no/nlod/no/1.0", "url": "https://kartkatalog.geonorge.no/metadata/f587a15a-c72a-4b21-aae9-4132df1bdd27",
            "note": f"Hydro plants in Norway from {MIN_MW} MW to under {MAX_MW} MW. Changed by Nordl: the register and the map are joined by plant number.", "plantFields": ["lon", "lat", "mw", "name", "GWh in a normal year, the average of 1991-2020; null when NVE has none"]}
    body = json.dumps({**head, **made}, ensure_ascii=False, separators=(",", ":")).replace('"plants":[[', '"plants":[\n[').replace("],[", "],\n[")
    OUT.write_text(body + "\n", encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
