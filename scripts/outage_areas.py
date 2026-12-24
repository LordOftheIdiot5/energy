"""Simplified outlines for the areas in data/outage-history-v1.json -> data/world-map/outage-areas-*-v1.json.

GeoJSON in longitude and latitude, one file per country, to be loaded only when the outage layer is on. The property "id" is the
same code as "geo" in the history file. Neighbours are simplified together, so no gaps open between them.

  python scripts/outage_areas.py --cache DIR     download what is missing in DIR, build and write the files

Needs shapely 2.1. Run by hand when borders change; no workflow runs it.
"""
import argparse, io, json, math, struct, zipfile
from pathlib import Path
import outage_history as history

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "data/world-map"
REVIEWED = "2026-12-24"
KARTVERKET = "https://nedlasting.geonorge.no/geonorge/Basisdata/{0}/GeoJSON/Basisdata_0000_Norge_25833_{0}_GeoJSON.zip"
URLS = {
    "se.zip": "https://www.scb.se/contentassets/3443fea3fa6640f7a57ea15d9a372d33/shape_svenska_260225.zip",
    "us.zip": "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_20m.zip",
    "no2019.zip": KARTVERKET.format("Fylker2019"), "no2020.zip": KARTVERKET.format("Fylker2020"), "no2024.zip": KARTVERKET.format("Fylker"),
    "ne.zip": "https://naciscdn.org/naturalearth/10m/physical/ne_10m_land.zip",
    "no-companies.json": "https://kart.nve.no/enterprise/rest/services/Nettomraader/MapServer/3/query?where=1%3D1&outFields=navn,omrade_id&outSR=25833&geometryPrecision=0&f=geojson",
    "rakkestad.json": "https://ws.geonorge.no/kommuneinfo/v1/kommuner/3120/omrade?utkoordsys=25833",
}
SCB = dict(name="Statistics Sweden (SCB), digital boundaries of municipalities", url="https://www.scb.se/hitta-statistik/regional-statistik-och-kartor/regionala-indelningar/digitala-granser/",
           licence="CC0 1.0", credit="Source: Statistics Sweden (SCB)")
CENSUS = dict(name="U.S. Census Bureau, cartographic boundary file 2024, states, 1:20,000,000", url="https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html",
              licence="Public domain (work of the US government)", credit="Source: U.S. Census Bureau")
COUNTIES = dict(name="Kartverket, Administrative enheter fylker (2019, 2020 and the current edition)", url="https://kartkatalog.geonorge.no/metadata/administrative-enheter-fylker/6093c8a8-fa80-11e6-bc64-92361f002671",
                licence="CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)", credit="© Kartverket")
CONCESSIONS = dict(name="NVE, Nettområder: områdekonsesjoner, as published 24 December 2026", url="https://kartkatalog.geonorge.no/metadata/nettomraader/890fe9ea-5111-459b-aebd-450480c7713a",
                   licence="NLOD 1.0 (http://data.norge.no/nlod/no/1.0)", credit="Contains data under the Norwegian licence for open government data (NLOD) distributed by NVE")
MUNICIPALITY = dict(name="Kartverket, the border of Rakkestad municipality, cut out of Elvia's area", url="https://ws.geonorge.no/kommuneinfo/v1/",
                    licence="CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)", credit="© Kartverket")
LAND = dict(name="Natural Earth 1:10m land, used to cut the counties at the coast", url="https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-land/",
            licence="Public domain", credit="Made with Natural Earth")


def lonlat(x, y, meridian):
    """SWEREF99 TM and ETRS89 / UTM (GRS80, scale 0.9996) back to degrees; Krueger's series, good to millimetres here."""
    f = 1 / 298.257222101
    n = f / (2 - f)
    a = 6378137 / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    xi, eta = y / (.9996 * a), (x - 500000) / (.9996 * a)
    for k, b in enumerate((n / 2 - 2 * n**2 / 3 + 37 * n**3 / 96, n**2 / 48 + n**3 / 15, 17 * n**3 / 480), 1):
        u, v = 2 * k * y / (.9996 * a), 2 * k * (x - 500000) / (.9996 * a)
        xi -= b * math.sin(u) * math.cosh(v)
        eta -= b * math.cos(u) * math.sinh(v)
    c = math.asin(math.sin(xi) / math.cosh(eta))
    lat = c + math.sin(2 * c) * (2 * n - 2 * n**2 / 3 - 2 * n**3) + math.sin(4 * c) * (7 * n**2 / 3 - 8 * n**3 / 5) + math.sin(6 * c) * 56 * n**3 / 15
    return meridian + math.degrees(math.atan2(math.sinh(eta), math.cos(xi))), math.degrees(lat)


def shapes(data):
    """Rings of every record in an ESRI polygon shapefile."""
    at, out = 100, []
    while at < len(data):
        size = struct.unpack(">i", data[at + 4:at + 8])[0] * 2
        body = data[at + 8:at + 8 + size]
        at += 8 + size
        if struct.unpack("<i", body[:4])[0] != 5:
            raise ValueError("Shapefile: not a polygon")
        parts, points = struct.unpack("<2i", body[36:44])
        starts = [*struct.unpack(f"<{parts}i", body[44:44 + 4 * parts]), points]
        flat = struct.unpack(f"<{2 * points}d", body[44 + 4 * parts:44 + 4 * parts + 16 * points])
        out.append([list(zip(flat[2 * a:2 * b:2], flat[2 * a + 1:2 * b:2])) for a, b in zip(starts, starts[1:])])
    return out


def table(data, coding):
    """Records of a dBASE file as text."""
    count, head, length = struct.unpack("<IHH", data[4:12])
    fields, at, out = [], 32, []
    while data[at] != 13:
        fields.append((data[at:at + 11].split(b"\0")[0].decode(), data[at + 16]))
        at += 32
    for i in range(count):
        at, r = head + i * length + 1, {}
        for name, width in fields:
            r[name] = data[at:at + width].decode(coding).strip()
            at += width
        out.append(r)
    return out


def shapefile(source, coding="utf-8"):
    with zipfile.ZipFile(source) as z:
        find = lambda end: z.read(next(n for n in z.namelist() if n.lower().endswith(end)))
        return list(zip(table(find(".dbf"), coding), shapes(find(".shp"))))


def polygon(rings):
    """Rings to one shape: clockwise rings are land, the others are holes (the shapefile rule)."""
    from shapely import Polygon, unary_union
    area = lambda r: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:]))
    land = unary_union([Polygon(r) for r in rings if area(r) < 0])
    holes = [Polygon(r) for r in rings if area(r) > 0]
    return land.difference(unary_union(holes)) if holes else land


def simplify(items, tolerance):
    import shapely
    bad = shapely.coverage_invalid_edges(items)
    if any(not b.is_empty for b in bad):
        print("  note: borders that do not match exactly in the source:", sum(not b.is_empty for b in bad), "areas")
    return list(shapely.coverage_simplify(items, tolerance))


def degrees(shape, meridian):
    import numpy, shapely
    return shapely.transform(shape, lambda p: numpy.array([lonlat(x, y, meridian) for x, y in p]))


def feature(ident, name, shape, smallest=0, **more):
    """One GeoJSON feature: 3 decimals (about 100 m), outer rings counter-clockwise, tiny islands left out."""
    import shapely
    parts = [p for p in shapely.get_parts(shape) if p.geom_type == "Polygon"]
    big = max(p.area for p in parts)
    rings = []
    for p in sorted(parts, key=lambda p: -p.area):
        if p.area < min(smallest, big):
            continue
        p, out = shapely.geometry.polygon.orient(p), []
        for r in (p.exterior, *p.interiors):
            points = []
            for x, y in r.coords:
                q = [round(x, 3), round(y, 3)]
                if not points or q != points[-1]:
                    points.append(q)
            if len(points) > 3:
                out.append(points)
            elif r is p.exterior:
                break
        if out:
            rings.append(out)
    return dict(type="Feature", properties=dict(id=ident, name=name, **more), geometry=dict(type="MultiPolygon", coordinates=rings))


def sweden(cache):
    with zipfile.ZipFile(cache / "se.zip") as z:
        records = shapefile(io.BytesIO(z.read("Kommun_Sweref99TM.zip")), "latin-1")
    items = simplify([polygon(r) for _, r in records], 300)
    return [feature("SE-" + a["KnKod"], a["KnNamn"], degrees(s, 15)) for (a, _), s in zip(records, items)], [SCB]


def america(cache):
    records = [(a, r) for a, r in shapefile(cache / "us.zip") if a["STUSPS"] in history.STATES]
    return [feature("US-" + a["STUSPS"], a["NAME"], polygon(r)) for a, r in records], [CENSUS]


def coast(cache):
    import shapely
    return shapely.unary_union([polygon(r).intersection(shapely.box(3, 57, 33, 72)) for _, r in shapefile(cache / "ne.zip")])


def companies(cache):
    """Today's areas of the Norwegian grid companies, for the companies in the figures of 2025 whose area is known to be the same."""
    import shapely
    c, pieces = history.companies, {}
    for f in json.loads((cache / "no-companies.json").read_text(encoding="utf-8"))["features"]:
        pieces.setdefault(f["properties"]["navn"].strip(), []).append((f["properties"]["omrade_id"], shapely.geometry.shape(f["geometry"]).buffer(0)))
    names = [r[1] for r in c.rows() if r[0] == c.MAP_YEAR and r[1] and r[1] not in c.NOT_DRAWN]
    areas = []
    for name in names:
        found = pieces.get("GLITRE NETT AS" if name in c.PIECES else c.RENAMED.get(name, name), [])
        found = [s for number, s in found if name not in c.PIECES or number in c.PIECES[name]]
        if not found or len(found) != len(c.PIECES.get(name, found)):
            raise ValueError(f"NVE's map: no area for {name}")
        areas.append(shapely.union_all(found))
    town = shapely.geometry.shape(json.loads((cache / "rakkestad.json").read_text(encoding="utf-8"))["omrade"])
    areas[names.index("ELVIA AS")] = areas[names.index("ELVIA AS")].difference(town)
    land = coast(cache)
    return [feature(history.company(n), n, shapely.set_precision(degrees(s, 15).intersection(land), .001), .0002, **{"from": c.MAP_YEAR, "to": c.MAP_YEAR})
            for n, s in zip(names, simplify(areas, 400))], [CONCESSIONS, MUNICIPALITY, LAND]


def norway(cache):
    import shapely
    land = coast(cache)
    out = []
    for first, last in ((2019, 2019), (2020, 2023), (2024, None)):
        with zipfile.ZipFile(cache / f"no{first}.zip") as z:
            d = json.loads(z.read(z.namelist()[0]))
        found = d["features"] if "features" in d else next(v for k, v in d.items() if k.endswith(".fylke"))["features"]
        areas = {}
        for f in found:
            if f["properties"].get("objtype") == "Fylke":
                areas.setdefault(f["properties"]["fylkesnummer"], []).append(shapely.geometry.shape(f["geometry"]))
        codes = sorted(areas)
        names = {code: name for year, code, name, *_ in history.norway.rows() if year == first}
        for code, s in zip(codes, simplify([shapely.union_all(areas[c]) for c in codes], 400)):
            cut = degrees(s, 15).intersection(land)
            out.append(feature(f"NO-{first}-{code}", names[code], cut, .0002, code="NO-" + code, **{"from": first, "to": last}))
    return out, [COUNTIES, LAND]


BUILD = {"se": sweden, "us": america, "no": norway, "no-companies": companies}


def write(country, features, sources):
    head = json.dumps(dict(type="FeatureCollection", schemaVersion=1, reviewed=REVIEWED, changed="Simplified for an overview map; not exact borders.", sources=sources), ensure_ascii=False)
    lines = ",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in sorted(features, key=lambda f: f["properties"]["id"]))
    path = FOLDER / f"outage-areas-{country}-v1.json"
    path.write_text(head[:-1] + ', "features": [\n' + lines + "\n]}\n", encoding="utf-8", newline="\n")
    return path


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--cache", type=Path, required=True)
    args.add_argument("--only", choices=sorted(BUILD))
    a = args.parse_args()
    a.cache.mkdir(parents=True, exist_ok=True)
    for name, url in URLS.items():
        if not (a.cache / name).exists():
            history.fetch(a.cache, name, url)
    for country, build in BUILD.items():
        if a.only in (None, country):
            path = write(country, *build(a.cache))
            print(path.name, path.stat().st_size, "bytes")
