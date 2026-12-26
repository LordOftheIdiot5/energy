"""Europe's large operating power plants, from Global Energy Monitor's Global Integrated Power Tracker (CC BY 4.0).

Feeds the overview's "Plants running now" estimate: each plant's installed MW times the current utilisation of its
fuel in its country (Energy-Charts output / Energy-Charts installed capacity). Only operating units count; units of
one project are summed into a plant. Groups match the Energy-Charts groups in europe_grid.py so the two can be joined.

Usage: python scripts/europe_large_plants.py --csv integrated_map_2026-09.csv --release 2026-09 --out data
       python scripts/europe_large_plants.py --download --release 2026-09 --out data
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import norway_wind  # noqa: E402
from europe_grid import COUNTRIES  # noqa: E402

NAME = "europe-large-plants-v1.json"
URL = "https://publicgemdata.nyc3.cdn.digitaloceanspaces.com/Current_maps/integrated-power/{r}/integrated_map_{r}.csv"
SOURCE = "https://globalenergymonitor.org/projects/global-integrated-power-tracker/"
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
MIN_MW = 250
ALIASES = {"Czech Republic": "CZ"}
ISO = {name: code for code, (_, name) in COUNTRIES.items()} | ALIASES


def group(asset: str, tech: str, fuel: str) -> str | None:
    a, t, f = asset.lower(), tech.lower(), fuel.lower()
    if a.startswith("hydro"):
        return "hydro"
    if a == "nuclear":
        return "nuclear"
    if a == "coal":
        return "coal"
    if a in ("oil/gas", "gas", "oil"):
        return "oil" if "oil" in f and "gas" not in f else "gas"
    if a == "wind":
        return "windOffshore" if "offshore" in t else "windOnshore"
    if "solar" in a:
        return "solar"
    if a == "bioenergy":
        return "biomass"
    return None   # geothermal and others: no matching utilisation series


def num(v) -> float | None:
    try:
        x = float(str(v).replace(",", ""))
    except ValueError:
        return None
    return x if x == x else None


def plants(rows) -> list[dict]:
    by = defaultdict(list)
    for r in rows:
        code = ISO.get((r.get("country-area1") or "").strip())
        if not code or (r.get("status") or "").strip().lower() != "operating":
            continue
        g = group(r.get("asset-type") or "", r.get("tech-type") or "", r.get("fuel") or "")
        mw, lat, lon = num(r.get("capacity")), num(r.get("Latitude")), num(r.get("Longitude"))
        pid = (r.get("project-id") or "").strip()
        if not g or not mw or mw <= 0 or lat is None or lon is None or not pid:
            continue
        by[pid].append((r, code, g, mw, lon, lat))
    out = []
    for pid, units in by.items():
        mw_by = defaultdict(float)
        for _, _, g, mw, _, _ in units:
            mw_by[g] += mw
        g = max(mw_by, key=mw_by.get)
        mw = sum(mw_by.values())
        if mw < MIN_MW:
            continue
        r, code, _, _, lon, lat = units[0]
        url = (r.get("url") or "").strip()
        out.append({"id": pid, "name": (r.get("name") or "").strip()[:80], "country": code, "group": g,
                    "mw": round(mw, 1), "lon": round(lon, 4), "lat": round(lat, 4),
                    "wiki": url if url.startswith("https://www.gem.wiki/") else None})
    out.sort(key=lambda p: (-p["mw"], p["id"]))
    return out


def document(rows: list[dict], release: str) -> dict:
    fields = ["id", "name", "country", "group", "mw", "lon", "lat", "wiki"]
    return {
        "schemaVersion": 1, "release": release, "source": SOURCE, "license": "CC BY 4.0", "licenseUrl": LICENSE_URL,
        "attribution": f"Global Energy Monitor, Global Integrated Power Tracker ({release}), CC BY 4.0",
        "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "note": (f"Operating plants of {MIN_MW} MW or more in the countries Energy-Charts covers; operating units of one "
                 "project summed; group = the fuel holding most of the plant's capacity. Installed capacity, not output."),
        "fields": fields, "rows": [[p[f] for f in fields] for p in rows],
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", type=Path)
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--release", required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)
    if a.download:
        req = urllib.request.Request(URL.format(r=a.release), headers={"User-Agent": "Nordl energy plant builder"})
        with urllib.request.urlopen(req, timeout=120) as r:
            text = r.read().decode("utf-8")
    else:
        text = a.csv.read_text(encoding="utf-8")
    rows = plants(norway_wind.checked(csv.DictReader(io.StringIO(text)))[0])
    if len(rows) < 500:
        raise SystemExit(f"only {len(rows)} plants: refusing a partial list")
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / NAME).write_text(json.dumps(document(rows, a.release), ensure_ascii=False, separators=(",", ":")) + "\n",
                              encoding="utf-8")
    by = defaultdict(int)
    for p in rows:
        by[p["group"]] += 1
    print(json.dumps({"plants": len(rows), "by_group": dict(sorted(by.items()))}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
