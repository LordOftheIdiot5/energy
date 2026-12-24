"""The parts of Norway where no grid company is drawn -> data/world-map/outage-areas-no-gaps-v1.json.

The map shows them grey and says why, so that they do not look like places without power cuts. Made only from two files that are
already here: today's counties (outage-areas-no-v1.json) minus the companies' areas (outage-areas-no-companies-v1.json). Thin strips
along borders and coasts, where the two files are simplified in different ways, and pieces under 50 km2 are left out.

  python scripts/outage_gaps_norway.py            build and write the file
  python scripts/outage_gaps_norway.py --check    say if the file no longer fits the two others

Needs shapely 2.1. Run by hand after scripts/outage_areas.py; no workflow runs it.
"""
import json, math, sys
from pathlib import Path

FOLDER = Path(__file__).resolve().parents[1] / "data/world-map"
OUT = FOLDER / "outage-areas-no-gaps-v1.json"
YEAR = 2025
# a point inside each gap whose reason is known (scripts/outage_history_norway_companies.py, NOT_DRAWN and PIECES)
KNOWN = [
    ((8.66, 60.52), "Føie, Hallingdal Kraftnett and Hemsil Nett",
     "these three companies have merged on NVE's map, and their own borders in 2025 are not known. A mountain area between Hol and Aurland, whose company we could not place, is part of this shape"),
    ((11.42, 59.36), "Rakkestad Energi", "on NVE's map this company lies inside Elvia's area, so its own area is not known. The shape is Rakkestad municipality"),
]
UNKNOWN = ("No grid company drawn here", "no company in the figures has this area on NVE's map as we read it, and we do not know why")


def build():
    import shapely
    from shapely.geometry import shape
    read = lambda name: json.loads((FOLDER / name).read_text(encoding="utf-8"))
    counties, companies = read("outage-areas-no-v1.json"), read("outage-areas-no-companies-v1.json")
    whole = lambda items: shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in items])
    today = [f for f in counties["features"] if f["properties"]["from"] <= YEAR and (f["properties"]["to"] or YEAR) >= YEAR]
    gaps = whole(today).difference(whole(companies["features"]))
    gaps = gaps.buffer(-.006).buffer(.006).intersection(gaps)
    found = []
    for p in shapely.get_parts(gaps):
        if p.geom_type != "Polygon" or p.area * 111.3 ** 2 * math.cos(math.radians(p.centroid.y)) < 50:
            continue
        name, why = next(((n, w) for at, n, w in KNOWN if p.contains(shapely.Point(at))), UNKNOWN)
        p = shapely.geometry.polygon.orient(shapely.set_precision(p.simplify(.002), .001))
        rings = [[[round(x, 3), round(y, 3)] for x, y in r.coords] for r in (p.exterior, *p.interiors)]
        found.append((-p.area, dict(type="Feature", properties={"name": name, "why": why, "from": YEAR, "to": YEAR}, geometry=dict(type="Polygon", coordinates=rings))))
    features = [f for _, f in sorted(found, key=lambda x: x[0])]
    for i, f in enumerate(features, 1):
        f["properties"] = {"id": f"NO-gap-{i}", **f["properties"]}
    sources = [s for i, s in enumerate(counties["sources"] + companies["sources"]) if s["credit"] not in [x["credit"] for x in (counties["sources"] + companies["sources"])[:i]]]
    head = json.dumps(dict(type="FeatureCollection", schemaVersion=1, reviewed=companies["reviewed"], changed="Counties minus the companies' areas; simplified, not exact borders.", sources=sources), ensure_ascii=False)
    return head[:-1] + ', "features": [\n' + ",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in features) + "\n]}\n"


if __name__ == "__main__":
    text = build()
    if "--check" in sys.argv:
        sys.exit(0 if OUT.exists() and OUT.read_text(encoding="utf-8") == text else f"{OUT.name} does not fit the other files: run scripts/outage_gaps_norway.py")
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(OUT.name, OUT.stat().st_size, "bytes", [f["properties"]["name"] for f in json.loads(text)["features"]])
