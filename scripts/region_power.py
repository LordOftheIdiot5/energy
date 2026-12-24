"""Operating power capacity per country, by fuel, from Global Energy Monitor's Global Integrated Power Tracker
(CC BY 4.0), for the region power maps (power-map.html).

Each country gets: operating GW by fuel, the number of operating plants, its Ember code and continent (so it joins the
Ember wind/solar data and the region menu), and a marker point = the median longitude/latitude of its operating plants
(derived from GEM's plant coordinates; used only to place the country's marker, never as a facility location).

Usage: python scripts/region_power.py --csv integrated_map_2026-09.csv --ember data/ember-renewables-v1.json \
           --release 2026-09 --out data
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import statistics
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import norway_wind

NAME = "region-power-v1.json"
SOURCE = "https://globalenergymonitor.org/projects/global-integrated-power-tracker/"
# GEM spelling -> Ember spelling where they differ
ALIASES = {"Vietnam": "Viet Nam", "Czech Republic": "Czechia", "Taiwan": "Taiwan (China)", "Philippines": "The Philippines",
           "Bosnia and Herzegovina": "Bosnia Herzegovina", "Laos": "Lao PDR", "Hong Kong": "Hong Kong (SAR of China)",
           "Tanzania": "Tanzania (the United Republic of)", "DR Congo": "Congo (DRC)", "Côte d'Ivoire": "Cote d'Ivoire",
           "Brunei": "Brunei Darussalam", "Republic of the Congo": "Congo", "Palestine": "Palestine (State of)",
           "The Gambia": "Gambia", "Macao": "Macao (SAR of China)"}
FUELS = ["coal", "gas", "oil", "nuclear", "hydro", "wind", "solar", "bioenergy", "geothermal"]


def fuel(asset: str, f: str) -> str | None:
    a = asset.lower()
    if a.startswith("hydro"):
        return "hydro"
    if a in ("oil/gas", "gas", "oil"):
        # GEM lists the main fuel first ("fossil liquids: diesel, fossil gas: ...")
        return "oil" if f.strip().lower().startswith("fossil liquids") else "gas"
    if "solar" in a:
        return "solar"
    return a if a in FUELS else None


def num(v):
    try:
        x = float(str(v).replace(",", ""))
    except ValueError:
        return None
    return x if x == x else None


def build(rows, ember: dict) -> dict:
    geo = {g["name"]: g for g in ember["yearly"]["geographies"] if g["type"] == "Country or economy"}
    mw = defaultdict(lambda: defaultdict(float))
    plants = defaultdict(set)
    pts = defaultdict(list)
    for r in rows:
        if (r.get("status") or "").strip().lower() != "operating":
            continue
        name = (r.get("country-area1") or "").strip()
        g = geo.get(ALIASES.get(name, name))
        f = fuel(r.get("asset-type") or "", r.get("fuel") or "")
        cap = num(r.get("capacity"))
        if not g or not f or not cap or cap <= 0:
            continue
        code = g["code"]
        mw[code][f] += cap
        plants[code].add(r.get("project-id") or r.get("name"))
        lat, lon = num(r.get("Latitude")), num(r.get("Longitude"))
        if lat is not None and lon is not None:
            pts[code].append((lon, lat))
    out = {}
    for code, by in mw.items():
        g = next(x for x in geo.values() if x["code"] == code)
        p = pts[code]
        out[code] = {"name": g["name"], "continent": g.get("continent") or None,
                     "gw": {f: round(by[f] / 1000, 3) for f in FUELS if by.get(f)},
                     "plants": len(plants[code]),
                     "at": [round(statistics.median(x for x, _ in p), 2), round(statistics.median(y for _, y in p), 2)] if p else None}
    return dict(sorted(out.items()))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", type=Path, required=True)
    ap.add_argument("--ember", type=Path, required=True)
    ap.add_argument("--release", required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)
    ember = json.loads(a.ember.read_text(encoding="utf-8"))
    countries = build(norway_wind.checked(csv.DictReader(io.StringIO(a.csv.read_text(encoding="utf-8"))))[0], ember)
    if len(countries) < 150 or "CHN" not in countries or "USA" not in countries:
        raise SystemExit(f"only {len(countries)} countries: refusing a partial file")
    doc = {"schemaVersion": 1, "release": a.release, "source": SOURCE, "license": "CC BY 4.0",
           "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
           "attribution": f"Global Energy Monitor, Global Integrated Power Tracker ({a.release}), CC BY 4.0",
           "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
           "note": ("Operating capacity (GW) by fuel per country; 'at' is the median location of the country's operating "
                    "plants, used only to place a country marker. Country names and continents follow Ember."),
           "fuels": FUELS, "countries": countries}
    (a.out / NAME).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    tot = defaultdict(float)
    for c in countries.values():
        for f, v in c["gw"].items():
            tot[f] += v
    print(json.dumps({"countries": len(countries), "world_gw": {f: round(v) for f, v in sorted(tot.items())}}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
