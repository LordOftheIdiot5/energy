"""Build data/geo-views-v1.json for the overview map (overview-v2.js).

Projects Natural Earth 1:110m land and boundary lines (public domain, already in data/) and the Natural Earth
1:110m admin-0 countries file (public domain, v5.1.2, not committed: download
https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson)
with the Equal Earth projection into two slightly tilted SVG views (world, Europe), plus country anchor points
where the map's columns stand. Every Natural Earth country gets a shape (so the map can colour all of them),
a name and its ISO3 code. World anchors: the list below, else Natural Earth's own label point. Europe anchors:
only the list below (the countries the live European feeds cover).

Usage: python scripts/build_geo_views.py . data/geo-views-v1.json path/to/ne_110m_admin_0_countries.geojson"""
import json, math, sys
from pathlib import Path

repo = Path(sys.argv[1]); out = Path(sys.argv[2])
land = json.load(open(repo / "data/atlas-world-land-v512.json", encoding="utf-8"))["polygons"]
countries = json.load(open(sys.argv[3], encoding="utf-8"))["features"] if len(sys.argv) > 3 else []
borders = [f["geometry"] for f in json.load(open(repo / "data/atlas-world-borders-v512.json", encoding="utf-8"))["features"]]

A1, A2, A3, A4, M = 1.340264, -0.081106, 0.000893, 0.003796, math.sqrt(3) / 2
def ee(lon, lat):
    lam, phi = math.radians(lon), math.radians(lat)
    th = math.asin(M * math.sin(phi)); t2 = th * th; t6 = t2 ** 3
    x = lam * math.cos(th) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))
    y = th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
    return x, y

# Country anchors: approximate visual centres (label positions), not borders.
ANCHORS = {
 "NO":(9.5,61.5),"SE":(15.5,62.5),"FI":(26,63),"DK":(9.3,56.1),"GB":(-1.8,52.8),"IE":(-8,53.3),
 "NL":(5.6,52.2),"BE":(4.6,50.6),"DE":(10.4,51.1),"PL":(19.4,52.1),"FR":(2.4,46.6),"ES":(-3.6,40.2),
 "PT":(-8.1,39.6),"IT":(12.6,42.9),"CH":(8.2,46.8),"AT":(14.5,47.6),"CZ":(15.4,49.8),"SK":(19.5,48.7),
 "HU":(19.4,47.2),"RO":(25,45.9),"GR":(22,39.3),"EE":(25.5,58.7),"LV":(24.9,56.9),"LT":(23.9,55.3),
 "SI":(14.8,46.1),"HR":(16.2,45.4),"BG":(25.2,42.7),"RS":(20.8,44.1),
 "LU":(6.1,49.75),"BA":(17.8,44.2),"MK":(21.7,41.6),"ME":(19.3,42.8),
 "US":(-98,39),"CA":(-106,57),"MX":(-102,23.5),"BR":(-52,-10),"AR":(-65,-35),"CL":(-71,-33),
 "CN":(104,35),"IN":(79,22),"JP":(138,36.5),"KR":(127.8,36.4),"AU":(134,-25),"ZA":(24,-29),
 "RU":(60,58),"TR":(35,39),"SA":(45,24),"EG":(30,26.5),"NG":(8,9.5),"ID":(117,-2),"VN":(106,16),"TH":(101,15),"KZ":(67,48)
}

# Bidding-zone label positions (approximate visual centres of each price zone, for map columns only; not zone borders).
ZONES = {"NO1":(11.0,60.3),"NO2":(7.3,58.9),"NO3":(10.6,63.4),"NO4":(17.0,68.6),"NO5":(6.2,61.0),
 "SE1":(20.6,66.9),"SE2":(16.3,63.6),"SE3":(15.4,59.3),"SE4":(14.0,56.3),"DK1":(9.0,56.2),"DK2":(12.0,55.4),
 "FI":(26,63),"DE-LU":(10.4,51.1),"NL":(5.6,52.2),"BE":(4.6,50.6),"FR":(2.4,46.6),"AT":(14.5,47.6),"CH":(8.2,46.8),
 "ES":(-3.6,40.2),"PT":(-8.1,39.6),"PL":(19.4,52.1),"IT-North":(10.2,45.4),"CZ":(15.4,49.8),"SK":(19.5,48.7),"HU":(19.4,47.2),
 "SI":(14.8,46.1),"HR":(16.2,45.4),"RO":(25,45.9),"BG":(25.2,42.7),"GR":(22,39.3),"EE":(25.5,58.7),"LV":(24.9,56.9),"LT":(23.9,55.3),
 "IE-SEM":(-7.8,53.3),"RS":(20.8,44.0),"ME":(19.2,42.8),"MK":(21.7,41.6),"AL":(20.0,41.0),"IT-Centre-North":(11.3,43.6),"IT-Centre-South":(13.4,42.0),
 "IT-South":(16.0,40.9),"IT-Calabria":(16.4,39.0),"IT-Sicily":(14.2,37.5),"IT-Sardinia":(9.0,40.1)}

def build(name, lonlat_ok, tilt, width, all_anchors):
    pts = []
    for poly in land:
        for ring in poly:
            for lon, lat in ring:
                if lonlat_ok(lon, lat): pts.append(ee(lon, lat))
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    s = width / (x1 - x0); h = (y1 - y0) * s * tilt
    def P(lon, lat):
        x, y = ee(lon, lat)
        return (x - x0) * s, (y1 - y) * s * tilt
    def path(rings):
        parts = []
        for ring in rings:
            q = [P(lon, lat) for lon, lat in ring]
            if all(not (-60 <= a <= width + 60 and -60 <= b <= h + 60) for a, b in q): continue
            parts.append("M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in q) + "Z")
        return "".join(parts)
    landd = "".join(path(poly) for poly in land)
    bd = []
    for g in borders:
        lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        for ln in lines:
            q = [P(lon, lat) for lon, lat in ln]
            if all(not (0 <= a <= width and 0 <= b <= h) for a, b in q): continue
            bd.append("M" + "L".join(f"{a:.1f} {b:.1f}" for a, b in q))
    pts_at = dict(ANCHORS)
    shapes, names, iso3 = {}, {}, {}
    for feat in countries:
        pr = feat["properties"]; code = pr.get("ISO_A2_EH")
        if not code or len(code) != 2 or not code.isalpha(): continue
        g = feat["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        d = "".join(path(poly) for poly in polys)
        if not d: continue
        shapes[code] = d; names[code] = pr.get("NAME_EN") or pr.get("NAME"); iso3[code] = pr.get("ISO_A3_EH")
        if all_anchors and code not in pts_at and pr.get("LABEL_X") is not None: pts_at[code] = (pr["LABEL_X"], pr["LABEL_Y"])
    anchors = {k: [round(P(*v)[0], 1), round(P(*v)[1], 1)] for k, v in pts_at.items()
               if 0 <= P(*v)[0] <= width and 0 <= P(*v)[1] <= h}
    zones = {k: [round(P(*v)[0], 1), round(P(*v)[1], 1)] for k, v in ZONES.items()} if not all_anchors else {}
    return {"w": width, "h": round(h, 1), "zones": zones, "land": landd, "borders": "".join(bd), "anchors": anchors, "countries": shapes, "names": names, "iso3": iso3}

world = build("world", lambda lon, lat: lat > -58, 0.78, 1000, True)
europe = build("europe", lambda lon, lat: -12 <= lon <= 33 and 35 <= lat <= 71.5, 0.66, 1000, False)
doc = {"source": "Natural Earth 1:110m land, boundary lines and admin-0 countries v5.1.2 (public domain)",
       "projection": "Equal Earth, vertically compressed for a tilted look", "world": world, "europe": europe}
out.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
print(out.stat().st_size, "bytes; world h", world["h"], "europe h", europe["h"], "anchors", len(world["anchors"]), len(europe["anchors"]))
