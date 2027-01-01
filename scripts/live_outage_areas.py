"""The areas behind "Power outages now" in Norway and Finland: data/world-map/no-live-outage-areas-v1.json and fi-live-outage-area-v1.json.

  python scripts/live_outage_areas.py        (needs shapely; run by hand, only when a company is added or the areas change)

Norway is drawn from the grid areas we already have (outage-areas-no-companies-v1.json and its gaps), Finland from the country outlines. Nothing is downloaded.
"""
import json
from pathlib import Path

import shapely
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

MAP = Path(__file__).resolve().parents[1] / "data/world-map"
COMPANIES = [("tensio", "Tensio", "Most of Trøndelag", ("TENSIO TN AS", "TENSIO TS AS")), ("elvia", "Elvia", "Oslo, Akershus, Østfold and much of Innlandet", ("ELVIA AS",)),
             ("arva", "Arva", "Much of Troms, and Salten in Nordland", ("ARVA AS",)), ("linja", "Linja", "Much of Sunnmøre and Nordfjord", ("LINJA AS",))]


def read(name):
    return json.loads((MAP / name).read_text(encoding="utf-8"))


def write(name, doc):
    (MAP / name).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")


def flat(geometry, smallest=0.006):
    parts = [p for p in getattr(geometry, "geoms", [geometry]) if p.geom_type == "Polygon" and p.area >= smallest] or [max(geometry.geoms, key=lambda p: p.area)]
    parts = [shapely.Polygon(p.exterior, [h for h in p.interiors if shapely.Polygon(h).area >= smallest]) for p in parts]
    ring = lambda c: [[round(x, 3), round(y, 3)] for x, y in c]
    return {"type": "MultiPolygon", "coordinates": [[ring(r) for r in mapping(p)["coordinates"]] for p in parts]}


def main():
    areas = {f["properties"]["name"]: shape(f["geometry"]).buffer(0) for f in read("outage-areas-no-companies-v1.json")["features"]}
    gaps = [shape(f["geometry"]).buffer(0) for f in read("outage-areas-no-gaps-v1.json")["features"]]
    ours = [unary_union([areas.pop(n) for n in names]) for *_, names in COMPANIES]
    rest = unary_union([*areas.values(), *gaps]).difference(unary_union(ours))
    shapes = [g.simplify(0.015) for g in [*ours, rest]]
    props = [{"company": name, "source": ident, "area": area} for ident, name, area, _ in COMPANIES] + [{"company": "Other grid companies in Norway", "source": None, "area": "The rest of Norway", "why": "No source yet"}]
    write("no-live-outage-areas-v1.json", {"type": "FeatureCollection", "schemaVersion": 1,
          "credit": "Norwegian grid areas: contains data under the Norwegian licence for open government data (NLOD) distributed by NVE; © Kartverket; made with Natural Earth",
          "note": "Made by scripts/live_outage_areas.py from outage-areas-no-companies-v1.json and outage-areas-no-gaps-v1.json: the companies we read, and every other company as one area. Simplified; small islands left out.",
          "features": [{"type": "Feature", "properties": p, "geometry": flat(g)} for p, g in zip(props, shapes)]})
    finland = next(f for f in read("europe-countries-v1.json")["features"] if f["properties"]["code"] == "FI")
    write("fi-live-outage-area-v1.json", {"type": "FeatureCollection", "schemaVersion": 1, "credit": "Outline of Finland: Natural Earth (public domain)", "note": "From europe-countries-v1.json. Simplified; small islands left out.",
          "features": [{"type": "Feature", "properties": {"company": "Finland’s grid companies", "source": "finland", "area": "All of Finland, for the companies that answer"}, "geometry": finland["geometry"]}]})


if __name__ == "__main__":
    main()
