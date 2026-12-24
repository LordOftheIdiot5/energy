"""Simplified outlines of the European countries -> data/world-map/europe-countries-v1.json.

Used to show for which countries large outages can be read. Northern Ireland is a feature of its own, because the
electricity market of the island of Ireland is one zone. Overseas parts are left out.

  python scripts/europe_country_areas.py --source ne_50m_admin_0_map_units.geojson

Source file: https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_50m_admin_0_map_units.geojson
Needs shapely 2.1. Run by hand when borders change; no workflow runs it.
"""
import argparse
import json
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "data/world-map/europe-countries-v1.json"
CODES = dict(ALB="AL", AUT="AT", BEL="BE", BGR="BG", BIH="BA", BLR="BY", CHE="CH", CYP="CY", CYN="CY", CZE="CZ", DEU="DE", DNK="DK", ESP="ES", EST="EE", FIN="FI", FRA="FR", GBR="GB",
             GRC="GR", HRV="HR", HUN="HU", IRL="IE", ISL="IS", ITA="IT", KOS="XK", LTU="LT", LUX="LU", LVA="LV", MDA="MD", MKD="MK", MLT="MT", MNE="ME", NLD="NL", NOR="NO", POL="PL",
             PRT="PT", ROU="RO", SRB="RS", SVK="SK", SVN="SI", SWE="SE", TUR="TR", UKR="UA")
NAMES = dict(RS="Serbia", GB="Great Britain", NIR="Northern Ireland", CZ="Czechia", CY="Cyprus", BA="Bosnia and Herzegovina", MK="North Macedonia", TR="Türkiye")


def main():
    import shapely
    from shapely.geometry import MultiPolygon, Point, box, mapping, shape
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", type=Path, required=True)
    parts, names = {}, {}
    for f in json.loads(ap.parse_args().source.read_text(encoding="utf-8"))["features"]:
        p = f["properties"]
        code = "NIR" if p["GU_A3"] == "NIR" else CODES.get(p["ADM0_A3"])
        if code:
            parts.setdefault(code, []).append(shapely.make_valid(shape(f["geometry"])))
            names[code] = NAMES.get(code, p["ADMIN"])
        elif p["ADM0_A3"] == "RUS":  # the source draws who holds the land; Ukraine and Cyprus are shown with their internationally recognised borders
            g = shape(f["geometry"])
            parts.setdefault("UA", []).extend(shapely.make_valid(x) for x in getattr(g, "geoms", [g]) if x.contains(Point(34.2, 45.2)))
    missing = set(CODES.values()) - set(parts)
    if missing:
        raise SystemExit(f"No outline for {sorted(missing)}")
    order = sorted(parts)
    window = box(-25, 34, 45, 71.5)
    shapes = shapely.coverage_simplify([shapely.union_all(parts[c]).intersection(window) for c in order], 0.06)
    features = []
    for code, s in zip(order, shapes):
        s = shapely.make_valid(shapely.set_precision(s, 0.01))
        polygons = [p for g in getattr(s, "geoms", [s]) for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon"]
        big = max(p.area for p in polygons)
        polygons = [p for p in polygons if p.area > min(0.02, big)] or [max(polygons, key=lambda p: p.area)]
        features.append({"type": "Feature", "properties": {"code": code, "name": names[code]}, "geometry": mapping(MultiPolygon(polygons))})
    doc = {"type": "FeatureCollection", "schemaVersion": 1, "credit": "Country outlines: Natural Earth", "licence": "Public domain",
           "source": "Natural Earth 1:50m map units v5.1.2", "note": "Simplified; small islands left out. Ukraine with Crimea and Cyprus with its north, as internationally recognised.", "features": features}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(OUT.stat().st_size, "bytes", len(features), [f"{f['properties']['code']} {f['properties']['name']}" for f in features])


if __name__ == "__main__":
    main()
