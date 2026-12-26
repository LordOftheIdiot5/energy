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
import plant_doubts  # noqa: E402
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


# our kinds of plant -> Ember's. Oil, oil shale and gas are one group: the sources sort them differently
KINDS = {"solar": ("Solar",), "wind": ("Wind",), "hydro": ("Hydro",), "bioenergy": ("Bioenergy",), "nuclear": ("Nuclear",), "coal": ("Coal",), "gas": ("Gas", "Other fossil")}
# large plants that run today and that Global Energy Monitor does not have, or calls unfinished (looked up on 26 December 2026): said on the page until one of them is in the file
GONE = {
    "EST": (("Eesti power", "Balti power", "Auvere"), "The oil shale power plants near Narva (Eesti, Balti and Auvere) are missing: our source does not have them."),
    "DEU": (("He Dreiht", "Borkum Riffgrund 3"), "The new wind farms at sea He Dreiht and Borkum Riffgrund 3 are missing: our source still has them as being built."),
}


def share(plants: list, known: tuple, pumped=frozenset()) -> dict:
    """How much of the installed power is in our plants, in whole percent, and each kind of which a large part is missing, the largest gap first: [kind, percent we have].
    pumped: names of pumped storage plants, left out because Ember leaves them out. What we have of a kind counts up to Ember's figure, so that too much of one never hides a gap in another."""
    year, mw = known
    ours, whole = Counter(), sum(mw.values())
    for p in plants:
        if p[4] not in pumped:
            ours["wind" if p[2] == "offshore" else p[2]] += p[3]
    there = {k: sum(mw.get(s, 0) for s in names) for k, names in KINDS.items()}
    have = {k: min(ours[k], v) for k, v in there.items()}
    gaps = sorted(((there[k] - have[k], k) for k in KINDS if there[k] and have[k] / there[k] < .85 and there[k] - have[k] >= whole / 100), reverse=True)
    return {"year": year, "all": round(100 * sum(have.values()) / whole) if whole else None, "missing": [[k, round(100 * have[k] / there[k])] for _, k in gaps]}


def gone(c: str, plants: list) -> str:
    names, words = GONE.get(c, ((), ""))
    return "" if any(n.lower() in p[4].lower() for n in names for p in plants) else words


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
    """{ISO3: (stations, lines, lines on shared masts)} in the form of the Nordic file."""
    there = {tuple(s[:2]) for s in nordic_file["stations"]}, {(x[0], *x[3:]) for x in nordic_file["lines"]}
    usable = [r for r in found if ordinary(nordic.voltages(r["voltage"]), r["operator"])]
    stations, lines, shared = nordic.grid(usable, lambda x, y: True)
    masts = {i: rest for i, *rest in shared}
    out = {c: ([], [], []) for c in COUNTRIES}
    for s in stations:
        code = land.at(s[0], s[1])[0]
        if code in out and tuple(s[:2]) not in there[0]:
            out[code][0].append(s)
    for i, x in enumerate(lines):
        lon, lat, points = x[3], x[4], [(x[3], x[4])]
        for a, b in zip(x[5::2], x[6::2]):
            lon, lat = lon + a, lat + b
            points.append((lon, lat))
        n = len(points)
        a, b = points[(n - 1) // 2], points[n // 2]
        code = land.at((a[0] + b[0]) / 2e4, (a[1] + b[1]) / 2e4)[0]
        if code in out and (x[0], *x[3:]) not in there[1]:
            if i in masts:      # the number of the line in this country's own list
                out[code][2].append([len(out[code][1]), *masts[i]])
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
        listed = gem.plants(csv.DictReader(f))
        plants, pumped = plants_of(listed, land), {p["name"] for p in listed if p["tech"] == "pumped storage"}
    with open(nordic.save(EMBER, work / "ember.csv"), encoding="utf-8-sig", newline="") as f:
        known = installed(csv.DictReader(f), COUNTRIES)
    grids = grid_of(nordic.rows(raw), land, nordic_file)
    stamp, files, rows, less = now.strftime("%Y-%m-%dT%H:%M:%SZ"), {}, [], []
    index = {"schemaVersion": 1, "generated": stamp, "sources": {"outlines": "Natural Earth, public domain, simplified", "installed": "Ember, Yearly Electricity Data, CC BY 4.0"},
             "note": "share: the part of the installed power that our plants cover, in percent, worked out by us from Ember's figures for that year, without pumped storage. missing: each kind of which a large part is not here, with the percent we have. gone: large plants that our source does not have. kb: the size of the file as sent.",
             "countries": [{"code": two, "name": name, "nordic": True, "rings": land.rings(c)} for c, (two, name) in NORDIC.items()]}
    for c, (two, name) in COUNTRIES.items():
        stations, lines, shared = grids[c]
        d = {"schemaVersion": 1, "generated": stamp, "country": two, "name": name,
             "sources": {"grid": f"{ATTRIBUTION} ({release})", "gridLicense": nordic_file["sources"]["gridLicense"], "plants": gem.attribution(gem_release), "plantsLicense": gem.LICENSE},
             "stationFields": nordic_file["stationFields"], "plantFields": ["lon", "lat", "type", "mw", "name", "1 place roughly known, 2 at sea"], "lineFormat": nordic_file["lineFormat"], "sharedFormat": nordic_file["sharedFormat"],
             "stations": stations, "lines": lines, "shared": shared, "plants": plants[c], "plantNotes": plant_doubts.said(plants[c])}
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
        index["countries"].append({"code": two, "name": name, "file": target.name, "kb": round(len(gzip.compress(files[target], 9, mtime=0)) / 1024), "share": share(d["plants"], known[c], pumped), **({"gone": words} if (words := gone(c, d["plants"])) else {}), "rings": land.rings(c)})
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
