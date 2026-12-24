"""The areas of the grid companies in the United Kingdom, simplified -> data/world-map/uk-grid-areas-v1.json.

Used to show which parts of the country have a live source for power cuts. "source" is the id that scripts/power_outages.py
uses, or null where there is none. Great Britain comes from NESO, Northern Ireland from Natural Earth.

  python scripts/uk_grid_areas.py --cache DIR     download what is missing in DIR, build and write the file

Needs shapely 2.1. Run by hand when the areas change; no workflow runs it.
"""
import argparse, json, math, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/world-map/uk-grid-areas-v1.json"
URLS = {
    "dno.geojson": "https://api.neso.energy/dataset/0e377f16-95e9-4c15-a1fc-49e06a39cfa0/resource/1c6a7dc0-1b6c-443a-bc67-5f7125649434/download/gb-dno-license-areas-20240503-as-geojson.geojson",
    "units.geojson": "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_0_map_units.geojson",
}
COMPANIES = {"UKPN": ("UK Power Networks", "ukpn"), "NPG": ("Northern Powergrid", "npg"), "NGED": ("National Grid Electricity Distribution", "nged"), "SSEN": ("SSEN Distribution", "ssen"),
             "SPEN": ("SP Energy Networks", None), "ENWL": ("SP Electricity North West", None)}
CREDIT = "Grid company areas: Supported by National Energy SO Open Data; Northern Ireland: Natural Earth"


def degrees(e, n):
    """British National Grid (OSGB36) metres to WGS84 degrees: Ordnance Survey's inverse projection and its 7-parameter shift, good to about 5 m."""
    a, b, f0, lat0, lon0, e0, n0 = 6377563.396, 6356256.909, 0.9996012717, math.radians(49), math.radians(-2), 400000, -100000
    e2, m1 = 1 - b * b / (a * a), (a - b) / (a + b)
    lat, arc = lat0, 0
    while True:
        lat += (n - n0 - arc) / (a * f0)
        d, s = lat - lat0, lat + lat0
        arc = b * f0 * ((1 + m1 + 1.25 * m1 ** 2 + 1.25 * m1 ** 3) * d - (3 * m1 + 3 * m1 ** 2 + 21 / 8 * m1 ** 3) * math.sin(d) * math.cos(s)
                        + (15 / 8 * m1 ** 2 + 15 / 8 * m1 ** 3) * math.sin(2 * d) * math.cos(2 * s) - 35 / 24 * m1 ** 3 * math.sin(3 * d) * math.cos(3 * s))
        if abs(n - n0 - arc) < 0.001:
            break
    nu = a * f0 / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    rho = a * f0 * (1 - e2) / (1 - e2 * math.sin(lat) ** 2) ** 1.5
    eta, t, sec, x = nu / rho - 1, math.tan(lat), 1 / math.cos(lat), e - e0
    phi = lat - t / (2 * rho * nu) * x ** 2 + t / (24 * rho * nu ** 3) * (5 + 3 * t ** 2 + eta - 9 * t ** 2 * eta) * x ** 4 - t / (720 * rho * nu ** 5) * (61 + 90 * t ** 2 + 45 * t ** 4) * x ** 6
    lam = lon0 + sec / nu * x - sec / (6 * nu ** 3) * (nu / rho + 2 * t ** 2) * x ** 3 + sec / (120 * nu ** 5) * (5 + 28 * t ** 2 + 24 * t ** 4) * x ** 5
    v = a / math.sqrt(1 - e2 * math.sin(phi) ** 2)
    p = (v * math.cos(phi) * math.cos(lam), v * math.cos(phi) * math.sin(lam), v * (1 - e2) * math.sin(phi))
    tx, ty, tz, scale, rx, ry, rz = 446.448, -125.157, 542.060, 1 - 20.4894e-6, *(math.radians(q / 3600) for q in (0.1502, 0.2470, 0.8421))
    px, py, pz = tx + scale * p[0] - rz * p[1] + ry * p[2], ty + rz * p[0] + scale * p[1] - rx * p[2], tz - ry * p[0] + rx * p[1] + scale * p[2]
    a, e2 = 6378137.0, 0.00669437999014
    r, phi = math.hypot(px, py), math.atan2(pz, math.hypot(px, py) * (1 - e2))
    for _ in range(6):
        phi = math.atan2(pz + e2 * a / math.sqrt(1 - e2 * math.sin(phi) ** 2) * math.sin(phi), r)
    return round(math.degrees(math.atan2(py, px)), 3), round(math.degrees(phi), 3)


def main(argv=None):
    import numpy, shapely
    from shapely.geometry import MultiPolygon, mapping, shape
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, required=True)
    cache = ap.parse_args(argv).cache
    cache.mkdir(parents=True, exist_ok=True)
    for name, url in URLS.items():
        if not (cache / name).exists():
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; open-data-reader/1.0)"}), timeout=60) as r:
                (cache / name).write_bytes(r.read())
    rows = json.loads((cache / "dno.geojson").read_text(encoding="utf-8"))["features"]
    # neighbours are simplified together, so no gaps open between them; islands under 20 km2 are left out
    parts = shapely.coverage_simplify([shapely.make_valid(shape(f["geometry"])) for f in rows], 1500)
    out = []
    for f, s in zip(rows, parts):
        polygons = [p for p in getattr(s, "geoms", [s]) if p.geom_type == "Polygon" and p.area > 20e6]
        s = shapely.transform(MultiPolygon(polygons), lambda xy: numpy.array([degrees(*q) for q in xy]))
        s = shapely.make_valid(s)   # rounding to 0.001 degrees can make a border touch itself
        s = MultiPolygon([p for g in getattr(s, "geoms", [s]) for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon"])
        company, source = COMPANIES[f["properties"]["DNO"]]
        out.append({"type": "Feature", "properties": {"company": company, "source": source, "area": f["properties"]["Area"]}, "geometry": mapping(s)})
    ni = next(f for f in json.loads((cache / "units.geojson").read_text(encoding="utf-8"))["features"] if f["properties"]["GU_A3"] == "NIR")
    s = shapely.set_precision(shape(ni["geometry"]).simplify(0.01), 0.001)
    out.append({"type": "Feature", "properties": {"company": "NIE Networks", "source": None, "area": "Northern Ireland"}, "geometry": mapping(s)})
    doc = {"type": "FeatureCollection", "schemaVersion": 1, "credit": CREDIT, "note": "Simplified to about 1.5 km; small islands left out. Not legal boundaries.",
           "sources": [{"name": "NESO, GIS Boundaries for GB DNO Licence Areas, 3 May 2024", "url": "https://www.neso.energy/data-portal/gis-boundaries-gb-dno-license-areas", "licence": "National Energy SO Open Data Licence v1.0"},
                       {"name": "Natural Earth 1:50m map units v5.1.2", "url": "https://www.naturalearthdata.com/", "licence": "Public domain"}], "features": out}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(OUT.stat().st_size, "bytes", [f["properties"]["area"] for f in out])


if __name__ == "__main__":
    main()
