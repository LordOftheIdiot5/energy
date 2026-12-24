"""Global Energy Monitor, Global Integrated Power Tracker: every power plant worldwide, one row per plant.

Source: the public CSV that GEM's own tracker map loads (units, one row per generating unit). Units are grouped into
plants (GEM project id) and capacity is summed per status. A plant with any running unit is operating, else one with a
unit being built is under construction, else its status is the one holding most capacity. Its size (mw) is the capacity in
that status only; planned, retired and other parts are kept apart. Its type is
the asset type holding most capacity in that same status, so closed coal units do not make a wood-fired plant a coal plant;
technology, fuel and owner are those of its largest unit of that type and status. Licence: CC BY 4.0, attribution "Global Energy Monitor,
Global Integrated Power Tracker, <release>".

Outputs (for the world infrastructure map):
  <out>/plants.geojsonl   one GeoJSON feature per line, for the tile build (tippecanoe)
  <out>/search-v1.json    compact list for the map's search box
  <out>/index-v1.json     release, counts, attribution and licence

Usage: python scripts/gem_power_plants.py --csv integrated_map.csv --release 2026-09 --out build/gem-power
       (or --download to fetch the release's CSV itself)
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import urllib.request
from collections import defaultdict
from pathlib import Path

import norway_wind

URL = "https://publicgemdata.nyc3.cdn.digitaloceanspaces.com/Current_maps/integrated-power/{r}/integrated_map_{r}.csv"
SOURCE_PAGE = "https://globalenergymonitor.org/projects/global-integrated-power-tracker/"
LICENSE = "https://creativecommons.org/licenses/by/4.0/"
TYPES = {"utility-scale solar": "solar", "wind": "wind", "oil/gas": "gas", "coal": "coal", "hydropower": "hydro",
         "bioenergy": "bioenergy", "nuclear": "nuclear", "geothermal": "geothermal"}
# grouped for map filters; order = how "live" the plant is
STATUS = {"operating": "operating", "construction": "construction", "pre-construction": "planned", "announced": "planned",
          "mothballed": "mothballed", "shelved": "shelved", "cancelled": "cancelled", "retired": "retired"}


def status_of(mw: dict[str, float]) -> str:
    """What stands there today comes first: a large plan must not hide a running plant."""
    return next((s for s in ("operating", "construction") if s in mw), None) or max(mw, key=lambda s: mw[s])


def attribution(release: str) -> str:
    return f"Global Energy Monitor, Global Integrated Power Tracker ({release}), CC BY 4.0"


def num(s):
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def plants(rows) -> list[dict]:
    by = defaultdict(list)
    for r in rows:
        pid = (r.get("project-id") or "").strip()
        lat, lon = num(r.get("Latitude")), num(r.get("Longitude"))
        if not pid or lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        by[pid].append(r)
    out = []
    for pid, units in by.items():
        mw = defaultdict(float)
        kinds = defaultdict(lambda: defaultdict(float))         # status -> type -> MW
        tagged = []
        for u in units:
            c = num(u.get("capacity")) or 0.0
            st = STATUS.get((u.get("status") or "").strip().lower(), "other")
            mw[st] += c
            t = TYPES.get((u.get("asset-type") or "").strip().lower(), "other")
            kinds[st][t] += c or 0.001
            tagged.append((st, t, c, u))
        first = units[0]
        status = status_of(mw)
        kind = max(kinds[status], key=kinds[status].get)
        main = max((x for x in tagged if x[:2] == (status, kind)), key=lambda x: x[2])[3]
        starts = [int(float(u["start-year"])) for u in units if num(u.get("start-year"))]
        lat, lon = num(first["Latitude"]), num(first["Longitude"])
        p = {"id": pid, "name": (first.get("name") or "").strip() or pid, "country": (first.get("country-area1") or "").strip(),
             "type": kind, "tech": (main.get("tech-type") or "").strip(),
             "fuel": (main.get("fuel") or "").strip(), "status": status,
             "mw": round(mw[status], 1), "mw_operating": round(mw.get("operating", 0.0), 1),
             "units": len(units), "start": min(starts) if starts else None,
             "owner": (main.get("owner") or "").strip()[:120], "accuracy": (first.get("location-accuracy") or "").strip().lower(),
             "wiki": (first.get("url") or "").strip(), "lon": round(lon, 5), "lat": round(lat, 5)}
        for s, v in mw.items():
            if s != status and round(v, 1):
                p["mw_" + s] = round(v, 1)
        out.append(p)
    out.sort(key=lambda p: (-p["mw"], p["id"]))
    return out


def write(ps: list[dict], out: Path, release: str) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "plants.geojsonl", "w", encoding="utf-8", newline="\n") as f:
        for p in ps:
            props = {k: v for k, v in p.items() if k not in ("lon", "lat") and v not in (None, "")}
            mw = p["mw"]
            minzoom = 0 if mw >= 1000 else 2 if mw >= 300 else 4 if mw >= 50 else 6 if mw >= 5 else 8
            f.write(json.dumps({"type": "Feature", "tippecanoe": {"minzoom": minzoom}, "properties": props, "geometry": {"type": "Point", "coordinates": [p["lon"], p["lat"]]}},
                               ensure_ascii=False, separators=(",", ":")) + "\n")
    fields = ["id", "name", "country", "type", "status", "mw", "lon", "lat"]
    search = {"schemaVersion": 1, "fields": fields, "rows": [[p[k] for k in fields] for p in ps]}
    (out / "search-v1.json").write_text(json.dumps(search, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    idx = {"schemaVersion": 1, "release": release, "plants": len(ps), "units": sum(p["units"] for p in ps),
           "by_type": {t: sum(1 for p in ps if p["type"] == t) for t in sorted({p["type"] for p in ps})},
           "by_status": {s: sum(1 for p in ps if p["status"] == s) for s in sorted({p["status"] for p in ps})},
           # running plants whose planned, retired or other parts are larger than what runs
           "operating_minority": sum(1 for p in ps if p["status"] == "operating" and max((v for k, v in p.items() if k.startswith("mw_") and k != "mw_operating"), default=0) > p["mw"]),
           "mw_operating": round(sum(p["mw_operating"] for p in ps)), "source": SOURCE_PAGE, "license": LICENSE,
           "attribution": attribution(release)}
    (out / "index-v1.json").write_text(json.dumps(idx, indent=1) + "\n", encoding="utf-8")
    return idx


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv")
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--release", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    if a.download:
        req = urllib.request.Request(URL.format(r=a.release), headers={"User-Agent": "Nordl energy map builder"})
        with urllib.request.urlopen(req, timeout=120) as r:
            text = r.read().decode("utf-8", "replace")
    else:
        text = Path(a.csv).read_text(encoding="utf-8", errors="replace")
    kept, left, _ = norway_wind.checked(csv.DictReader(io.StringIO(text)))
    print("Left out in Norway:", json.dumps(left, ensure_ascii=False))
    ps = plants(kept)
    if len(ps) < 50_000:
        raise SystemExit(f"Only {len(ps)} plants: refusing a partial release")
    idx = write(ps, Path(a.out), a.release)
    print(json.dumps({k: idx[k] for k in ("release", "plants", "units", "mw_operating", "by_type", "by_status", "operating_minority")}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
