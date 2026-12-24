"""Real power plants, substations and lines for more of Europe, one small file per country, for "Show what's here" on the Simulated map (world-map-real.js).

The same sources and rules as the Nordic file (scripts/nordic_power.py): substations and lines of 45 kV and more from OpenStreetMap through
Overture Maps (ODbL), operating plants of 20 MW and more from Global Energy Monitor (CC BY 4.0). Direct-current links, railway supply and
industrial substations are left out. What the Nordic file already has near the border is not repeated.
How much of a country's installed power its plants cover is worked out against Ember's yearly figures (CC BY 4.0), so that the page can say what is missing.

  real-<country>-v1.json    stations, lines and plants, in the form of the Nordic file; a plant has a sixth value: 1 its place is only roughly known, 2 it stands at sea (3 both)
  real-countries-v1.json    which countries there are, simplified outlines, file sizes and the shares. The four Nordic countries are in it too, with their own file

A line or substation belongs to the country it stands in (a line: its middle), at sea to the nearest one.

Usage: python scripts/europe_real.py --work folder [--out data/world-map] [--report report.md] [--accept]
       The published files stay if a source fails or if a country suddenly has much less (--accept takes it anyway). Needs duckdb and shapely.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import json
import sys
from collections import Counter
from math import cos, hypot, radians
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gem_power_plants as gem  # noqa: E402
import nordic_power as nordic  # noqa: E402
from world_grid_extract import ATTRIBUTION  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
COUNTRIES = {"EST": ("EE", "Estonia"), "LVA": ("LV", "Latvia"), "LTU": ("LT", "Lithuania"), "POL": ("PL", "Poland"), "DEU": ("DE", "Germany")}
NORDIC = {"NOR": ("NO", "Norway"), "SWE": ("SE", "Sweden"), "FIN": ("FI", "Finland"), "DNK": ("DK", "Denmark")}
BOX = (3, 47, 29, 60.5)
AT_SEA = 0.6                               # degrees from land that still count as a country's sea
ORDINARY = {330, 380, 400, 420}            # above 230 kV, only these are ordinary alternating current in these countries; 250, 300, 320, 450 and 525 kV are direct-current links
RAILWAY = ("DB Energie",)                  # their 110 kV grid is railway supply, whether or not the frequency is mapped
BORDERS = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson"
EMBER = "https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_yearly_global.csv"
LEAST = {"stations": 100, "lines": 500, "plants": 8}


def ordinary(kv: list[int], operator: str | None) -> bool:
    return bool(kv) and (kv[0] <= 230 or kv[0] in ORDINARY) and not (operator or "").startswith(RAILWAY)


def circuits_at_the_top(r: dict) -> dict:
    """Masts often carry several voltages, and the map gives one number for all of them. Only where it lists a voltage for every circuit
    do we know how many run at the highest one, which is the voltage the line is shown with. Otherwise one: the least there can be."""
    every = [v for part in (r["voltage"] or "").split(";") for v in nordic.voltages(part)]
    if len(set(every)) < 2:
        return r
    return {**r, "circuits": str(every.count(max(every))) if len(every) == nordic.circuits(r["circuits"], r["cables"]) else "1", "cables": None}


def installed(rows, codes) -> dict:
    """{ISO3: (year, {source: MW})}: Ember's newest year with installed power for each country, without its sums."""
    found = {}
    for r in rows:
        if r["ISO 3 code"] in codes and r["Is aggregated source"] == "False" and r["Capacity (GW)"]:
            year = int(r["Year"])
            if year > found.get(r["ISO 3 code"], (0,))[0]:
                found[r["ISO 3 code"]] = (year, {})
            if year == found[r["ISO 3 code"]][0]:
                found[r["ISO 3 code"]][1][r["Electricity source"]] = float(r["Capacity (GW)"]) * 1000
    return found


def share(plants: list, known: tuple) -> dict:
    """How much of the installed power is in our plants, in whole percent. Only solar and wind are told apart: the sources sort fuels differently."""
    year, mw = known
    ours = Counter()
    for p in plants:
        ours["wind" if p[2] == "offshore" else p[2]] += p[3]
    part = lambda a, b: min(100, round(100 * a / b)) if b else None  # noqa: E731
    return {"year": year, "all": part(sum(ours.values()), sum(mw.values())), "solar": part(ours["solar"], mw.get("Solar")), "wind": part(ours["wind"], mw.get("Wind"))}


def compact(d: dict) -> bytes:
    return (json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def same(old: dict, new: dict) -> bool:
    return {**old, "generated": None} == {**json.loads(json.dumps(new)), "generated": None}


class Land:
    """Which country a point is in, or at sea nearest to."""

    def __init__(self, features):
        from shapely import STRtree
        from shapely.geometry import shape
        self.whole = {f["properties"]["ADM0_A3"]: shape(f["geometry"]).buffer(0) for f in features}
        self.names, self.parts = [], []
        for code, g in self.whole.items():
            for p in getattr(g, "geoms", [g]):
                self.names.append(code)
                self.parts.append(p)
        self.tree = STRtree(self.parts)

    def at(self, x: float, y: float) -> tuple[str | None, bool]:
        from shapely.geometry import Point
        p = Point(x, y)
        hit = self.tree.query(p, predicate="intersects")
        if len(hit):
            return self.names[hit[0]], False
        i = self.tree.query_nearest(p, max_distance=AT_SEA, all_matches=False)
        return (self.names[i[0]], True) if len(i) else (None, True)

    def rings(self, code: str) -> list:
        """Outer rings to about a kilometre, coarser for the Nordic coasts, without small islands: only to tell which country a view is over."""
        parts = sorted(getattr(self.whole[code], "geoms", [self.whole[code]]), key=lambda p: -p.area)
        return [[[round(x, 2), round(y, 2)] for x, y in p.simplify(0.06 if code in NORDIC else 0.02).exterior.coords] for i, p in enumerate(parts) if i == 0 or p.area > 0.02]


def grid_of(found: list[dict], land: Land, nordic_file: dict) -> dict:
    """{ISO3: (stations, lines)} in the form of the Nordic file."""
    there = {tuple(s[:2]) for s in nordic_file["stations"]}, {(x[0], *x[3:]) for x in nordic_file["lines"]}
    usable = [circuits_at_the_top(r) for r in found if ordinary(nordic.voltages(r["voltage"]), r["operator"])]
    stations, lines = nordic.grid(usable, lambda x, y: True)
    out = {c: ([], []) for c in COUNTRIES}
    for s in stations:
        code = land.at(s[0], s[1])[0]
        if code in out and tuple(s[:2]) not in there[0]:
            out[code][0].append(s)
    for x in lines:
        lon, lat, points = x[3], x[4], [(x[3], x[4])]
        for a, b in zip(x[5::2], x[6::2]):
            lon, lat = lon + a, lat + b
            points.append((lon, lat))
        n = len(points)
        a, b = points[(n - 1) // 2], points[n // 2]
        code = land.at((a[0] + b[0]) / 2e4, (a[1] + b[1]) / 2e4)[0]
        if code in out and (x[0], *x[3:]) not in there[1]:
            out[code][1].append(x)
    return out


def lengths(lines: list) -> str:
    """Route and circuit km per voltage, for the report: to hold against the grid companies' own figures."""
    route, circuit = Counter(), Counter()
    for x in lines:
        lat, km = x[4], 0.0
        for a, b in zip(x[5::2], x[6::2]):
            km += hypot(a * cos(radians((lat + b / 2) / 1e4)), b) * 0.0111195
            lat += b
        k = 380 if x[0] >= 380 else 330 if x[0] >= 330 else 220 if x[0] >= 220 else 110 if x[0] >= 100 else 45
        route[k] += km
        circuit[k] += km * x[2]
    return ", ".join(f"{k} kV {route[k]:,.0f} ({circuit[k]:,.0f})" for k in sorted(route, reverse=True))


def plants_of(plants: list[dict], land: Land) -> dict:
    names = {name: c for c, (_, name) in COUNTRIES.items()}
    out = {c: [] for c in COUNTRIES}
    for p in plants:
        c = names.get(p["country"])
        if c and p["status"] == "operating" and p["mw_operating"] >= nordic.MIN_MW:
            out[c].append([p["lon"], p["lat"], p["type"], p["mw_operating"], p["name"], (0 if p["accuracy"] == "exact" else 1) + (2 if land.at(p["lon"], p["lat"])[1] else 0)])
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True, help="downloads are kept here, and used again if they are there")
    ap.add_argument("--out", default=str(ROOT / "data/world-map"))
    ap.add_argument("--report", help="write what changed here, as Markdown")
    ap.add_argument("--accept", action="store_true", help="take files that are much smaller than the last ones")
    a = ap.parse_args(argv)
    work, out = Path(a.work), Path(a.out)
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    release, gem_release = json.load(nordic.ask(nordic.OVERTURE))["latest"], nordic.newest_plants(now)
    raw = work / f"europe-{release}.parquet"
    if not raw.exists():
        part = raw.with_suffix(".part")
        nordic.pull(release, part, BOX)
        part.replace(raw)
    land = Land(json.loads(nordic.save(BORDERS, work / "borders-10m.geojson").read_text(encoding="utf-8"))["features"])
    nordic_file = json.loads((ROOT / "data/world-map/nordic-power-v1.json").read_text(encoding="utf-8"))
    with open(nordic.save(gem.URL.format(r=gem_release), work / f"plants-{gem_release}.csv"), encoding="utf-8", errors="replace", newline="") as f:
        plants = plants_of(gem.plants(csv.DictReader(f)), land)
    with open(nordic.save(EMBER, work / "ember.csv"), encoding="utf-8-sig", newline="") as f:
        known = installed(csv.DictReader(f), COUNTRIES)
    grids = grid_of(nordic.rows(raw), land, nordic_file)
    stamp, files, rows, less = now.strftime("%Y-%m-%dT%H:%M:%SZ"), {}, [], []
    index = {"schemaVersion": 1, "generated": stamp, "sources": {"outlines": "Natural Earth, public domain, simplified", "installed": "Ember, Yearly Electricity Data, CC BY 4.0"},
             "note": "share: the part of the installed power that our plants cover, in percent, worked out by us from Ember's figures for that year. kb: the size of the file as sent.",
             "countries": [{"code": two, "name": name, "nordic": True, "rings": land.rings(c)} for c, (two, name) in NORDIC.items()]}
    for c, (two, name) in COUNTRIES.items():
        stations, lines = grids[c]
        d = {"schemaVersion": 1, "generated": stamp, "country": two, "name": name,
             "sources": {"grid": f"{ATTRIBUTION} ({release})", "gridLicense": nordic_file["sources"]["gridLicense"], "plants": gem.attribution(gem_release), "plantsLicense": gem.LICENSE},
             "stationFields": nordic_file["stationFields"], "plantFields": ["lon", "lat", "type", "mw", "name", "1 place roughly known, 2 at sea"], "lineFormat": nordic_file["lineFormat"],
             "stations": stations, "lines": lines, "plants": plants[c]}
        short = [f"{k} {len(d[k])}" for k, n in LEAST.items() if len(d[k]) < n]
        if short or c not in known:
            raise SystemExit(f"Too little for {name}: {', '.join(short) or 'no installed power'}. The published files are kept.")
        target = out / f"real-{two.lower()}-v1.json"
        old = json.loads(target.read_text(encoding="utf-8")) if target.exists() else None
        if old:
            less += [f"{name}: {x}" for x in nordic.shrunk(old, d)]
            if same(old, d):
                d = old
        files[target] = compact(d)
        index["countries"].append({"code": two, "name": name, "file": target.name, "kb": round(len(gzip.compress(files[target], 9, mtime=0)) / 1024), "share": share(d["plants"], known[c]), "rings": land.rings(c)})
        rows.append("| " + " | ".join([name, *(f"{len(old[k]) if old else 0:,} → {len(d[k]):,}" for k in nordic.COUNTED), lengths(lines)]) + " |")
    if less and not a.accept:
        raise SystemExit(f"Much smaller than the last files ({'; '.join(less)}). The published files are kept.")
    if a.report:
        Path(a.report).write_text("\n".join(["| Country | Substations | Lines | Plants | Km of route (of circuits) |", "|---|---|---|---|---|", *rows, "", f"From: {ATTRIBUTION} ({release}); {gem.attribution(gem_release)}."]) + "\n", encoding="utf-8")
    target = out / "real-countries-v1.json"
    if target.exists() and same(old := json.loads(target.read_text(encoding="utf-8")), index):
        index = old
    files[target] = compact(index)
    for path, text in files.items():      # written together, so that a stop half-way leaves no mixture
        path.write_bytes(text)
        print(path.name, len(text), "bytes")
    print("\n".join(rows))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
