"""Published spare grid capacity, matched to the substations of the Simulated map.

Grid companies publish estimates of how much more use or production a substation can take. This script reads the ones that are open
without a login, matches each figure to a substation in data/world-map/nordic-power-v1.json and writes one small file.

  Norway   WattApp (ElBits, for the grid companies): MW per substation for use and production, reserved and asked-for MW.
  Sweden   Vattenfall Eldistribution's capacity map: MW per substation by type of user. Svenska kraftnät: the national grid per county.
  Denmark  Kapacitetskortet (Energinet and Green Power Denmark, for the grid companies): MW per substation, in steps.
  Finland  Elenia's capacity map: MW per main transformer.

A figure that cannot be tied to one substation with confidence is left out and counted. Nothing is guessed or filled in.

  python scripts/nordic_grid_capacity.py --out data/world-map/nordic-grid-capacity-v1.json [--cache folder]

--cache keeps what was downloaded, so a second run asks nobody. Python's standard library only.
"""
import argparse
import datetime as dt
import json
import math
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GRID = ROOT / "data/world-map/nordic-power-v1.json"
AGENT = "Mozilla/5.0 (compatible; open-data-reader/1.0)"
WATTAPP = "https://api.elbits.no/wattapp/api/v1/wattapp/wattappjson"
VATTENFALL = "https://services-eu1.arcgis.com/dVRL7HtXQT22fiCW/arcgis/rest/services/Kategori_regionnät_260702/FeatureServer/"
SVK = "https://services2.arcgis.com/L8WLzcxhwLqd80Jx/arcgis/rest/services/kapacitetsdata_vy/FeatureServer/0"
ENERGINET = "https://services7.arcgis.com/an1TuZOdFp9M3PVx/arcgis/rest/services/Kapacitetskortet_V2/FeatureServer/"
ELENIA = "https://services-eu1.arcgis.com/sNo97Nomxi3o06sY/arcgis/rest/services/"

SOURCES = {
    "wattapp": {"name": "WattApp (ElBits), for the grid companies", "url": "https://www.wattapp.no/", "licence": "CC BY-NC-SA 4.0",
                "licenceUrl": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
                "says": "The figure is what is left after reservations at this substation. It does not count the grid above."},
    "vattenfall": {"name": "Vattenfall Eldistribution, capacity map", "url": "https://www.vattenfalleldistribution.se/kapacitetskarta", "licence": "None stated; shown with credit",
                   "says": "The map stops at 50 MW for use and storage and at 120 MW for production. It does not count the national grid, and may need new lines or transformers first."},
    "kapacitetskort": {"name": "Kapacitetskortet, Energinet and Green Power Denmark", "url": "https://storymaps.arcgis.com/stories/eb5b387e376f49b8996d5e7c47fbdd37", "licence": "None stated; shown with credit",
                       "says": "The map works in steps, and anything under 20 MW is written as 0. It counts the grid company’s grid and the transformer up to the national grid, not the national grid itself.",
                       "above": {"text": "Energinet said on 30 November 2026 that new data centres and batteries cannot join the national grid until it is extended or other solutions are found.", "kinds": ["datacentre", "battery"], "name": "Energinet, 30 November 2026",
                                 "url": "https://via.ritzau.dk/pressemeddelelse/15320214/ingen-kapacitet-til-fordeling-i-kategori-3-og-4-alle-veje-skal-afsoges-for-at-batterier-kan-tilsluttes-og-datacentre-fa-strom?lang=da"}},
    "elenia": {"name": "Elenia, map of available capacity", "url": "https://www.elenia.fi/en/electricity-consumption-and-production/green-transition/map-of-available-capacity/", "licence": "None stated; shown with credit",
               "says": "The figure is the largest single site Elenia’s map gives for one main transformer. It changes quickly.",
               "above": {"text": "Fingrid said in September 2025 that the main grid in southern Finland will be short of room in the coming years.", "name": "Fingrid, 26 September 2025",
                         "url": "https://www.fingrid.fi/en/news/news/2025/fingrid-secures-transmission-capacity-for-growth-in-electricity-consumption-and-new-industrial-investments--restrictions-on-new-energy-storage-facility-connections-continued-in-southern-finland"}},
    "svk": {"name": "Svenska kraftnät, capacity map of the national grid", "url": "https://www.svk.se/aktorsportalen/anslut-till-transmissionsnatet/kapacitetskarta-transmissionsnatet/", "licence": "None stated; shown with credit",
            "says": "One figure for the national grid in a whole county, not for a substation."},
}

# ---------------------------------------------------------------------------------------------------------------- reading


def fetch(url, cache):
    file = cache and Path(cache) / (re.sub(r"[^A-Za-z0-9]+", "_", url)[-150:] + ".json")
    if file and file.exists():
        return json.loads(file.read_text(encoding="utf-8"))
    parts = urllib.parse.urlsplit(url)
    safe = urllib.parse.urlunsplit(parts._replace(path=urllib.parse.quote(parts.path)))
    with urllib.request.urlopen(urllib.request.Request(safe, headers={"User-Agent": AGENT}), timeout=60) as r:
        doc = json.loads(r.read().decode("utf-8"))
    if isinstance(doc, dict) and doc.get("error"):
        raise RuntimeError(f"{url}: {doc['error']}")
    if file:
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    time.sleep(0.5)
    return doc


def features(layer, cache, **more):
    """Every feature of an ArcGIS layer, in degrees."""
    out = []
    while True:
        ask = {"where": "1=1", "outFields": "*", "outSR": 4326, "f": "json", "resultOffset": len(out), **more}
        doc = fetch(layer + "/query?" + urllib.parse.urlencode(ask), cache)
        out += doc["features"]
        if not doc.get("exceededTransferLimit") or not doc["features"]:
            return out


def edited(layer, cache):
    return day((fetch(layer + "?f=json", cache).get("editingInfo") or {}).get("dataLastEditDate"))


def day(v):
    if isinstance(v, (int, float)):
        return dt.datetime.fromtimestamp(v / 1000, dt.timezone.utc).date().isoformat()
    m = re.match(r"\d{4}-\d{2}-\d{2}", str(v or ""))
    return m.group(0) if m else None


def tidy(v):
    v = round(float(v), 1)
    return int(v) if v == int(v) else v


def span(lo, hi=None, more=False):
    """[at least, at most]; the second is null when the source only says "or more"."""
    return [tidy(lo), None if more else tidy(lo if hi is None else hi)]


# ---------------------------------------------------------------------------------------------------------------- the sources
# Each reader gives (rows, left out). A row: name, lon, lat, source, by, url, date and the MW: use, make, or wind, solar and store apart.

COMPANY = {"ELVIA": "Elvia", "FAGNE": "Fagne", "ARVA": "Arva", "LEDE": "Lede", "TENSIO-TS": "Tensio TS", "TENSIO-TN": "Tensio TN", "GlitreNettOst": "Glitre Nett", "GlitreNettSor": "Glitre Nett",
           "Barentsnett": "Barents Nett"}
# where the link in WattApp is gone (checked 23 December 2026), the company's own front door
DOOR = {"Arva": "https://www.arva.no/", "BKK": "https://www.bkk.no/", "Glitre Nett": "https://www.glitrenett.no/proff", "Tensio TS": "https://www.tensio.no/", "Tensio TN": "https://www.tensio.no/"}


def text(values, language):
    return next((x.get("@value") or "" for x in values or [] if x.get("@language") == language), "").strip()


def queue(words):
    """From how many MW the company says there is a queue in the national grid, or None."""
    m = re.search(r"reservasjonskø.{0,60}?(?:fra|over|på)\s+(\d+)\s*MW", words, re.S)
    return int(m.group(1)) if m else None


def wattapp(doc, today):
    rows, out = [], Counter()
    for f in (f for c in doc for f in c["features"]):
        p, o = f["properties"], f["properties"].get("cim:Feeder") or {}
        by = o.get("wattapp:PowerSystemResource.owner") or ""
        by = COMPANY.get(by, by)
        if f["geometry"]["type"] != "Point":
            out["an area, not a substation"] += 1
            continue
        lon, lat = f["geometry"]["coordinates"][:2]
        if lon < 3:                     # the same service also holds Iceland
            out["outside the four countries"] += 1
            continue
        # the newest figure for a time that has come; plans for later years are not today's room
        now = [(t["nc:CapacityTimePoint.atTime"][:10], c, t) for c in o.get("nc:Feeder.CapacitySchedule", []) for t in c["nc:CapacitySchedule.CapacityTimePoint"]
               if t["nc:CapacityTimePoint.atTime"][:10] <= today and not str(c.get("nc:BaseTimeSeries.kind")).endswith(".schedule")]
        if not now:
            out["only a plan for later"] += 1
            continue
        since, c, t = max(now, key=lambda x: x[0])
        get = lambda k: float(t.get(k) or 0)  # noqa: E731
        made = day(c.get("nc:BaseTimeSeries.generatedAtTime")) or since
        row = {"name": text(o.get("cim:IdentifiedObject.name"), "no"), "lon": lon, "lat": lat, "source": "wattapp", "by": by,
               "url": DOOR.get(by) or p.get("wattapp:moreInfoUrl") or p.get("wattapp:contactUrl") or SOURCES["wattapp"]["url"],
               # two dates are given, valid from and last changed. The older one is shown as the age of the figure
               "date": min(since, made)}
        # maxP is what is left for use after reservations; production is written as a negative number. The other way round is a slip in the source
        use, make = get("nc:CapacityTimePoint.maxP"), -get("nc:CapacityTimePoint.minP")
        if use >= 0 and t.get("nc:CapacityTimePoint.maxP") is not None:
            row["use"] = span(use)
        if make >= 0 and t.get("nc:CapacityTimePoint.minP") is not None:
            row["make"] = span(make)
        for key, v in (("reservedUse", get("nc:CapacityTimePoint.maxAllocatedP")), ("reservedMake", -get("nc:CapacityTimePoint.minAllocatedP")),
                       ("askedUse", get("wattapp:requestedConsumption")), ("askedMake", get("wattapp:requestedProduction"))):
            if v > 0:
                row[key] = tidy(v)
        q = queue(text(o.get("wattapp:IdentifiedObject.shortDescription"), "no"))
        if q:
            row["queue"] = q
        if use == make == 0 and not any(k.startswith(("reserved", "asked")) for k in row):
            out["zero both ways and nothing else filled in, so full or just blank"] += 1
        elif "use" in row or "make" in row:
            rows.append(row)
        else:
            out["no usable figure"] += 1
    return rows, out


VF_LAYERS = {"use": (5, "Elkonsumtion_hög__text_", 50), "wind": (6, "Vindkraft__text_", 120), "solar": (1, "Sol__text_", 120), "store": (2, "Energilager__text_", 50)}


def swedish(words):
    """'18,15' -> (18.15, False), '>50' -> (50, True), anything else -> None"""
    m = re.fullmatch(r"\s*(>|<)?\s*(\d+(?:[.,]\d+)?)\s*", str(words if words is not None else ""))
    if not m:
        return None
    v = float(m.group(2).replace(",", "."))
    return (0.0, v) if m.group(1) == "<" else (v, None) if m.group(1) == ">" else (v, v)


def vattenfall(layers, date):
    """One row per station: the most it gives for each type of user, and for how many MW it gives how many years to wait."""
    at, out = {}, Counter()
    for kind, (_, field, _) in VF_LAYERS.items():
        for f in layers[kind]:
            a, v = f["attributes"], swedish(f["attributes"].get(field))
            if not f.get("geometry"):
                continue
            row = at.setdefault(a["Stationsnamn"].strip(), {"name": a["Stationsnamn"].strip(), "lon": f["geometry"]["x"], "lat": f["geometry"]["y"], "source": "vattenfall",
                                                          "by": "Vattenfall Eldistribution", "url": SOURCES["vattenfall"]["url"], "date": date})
            if v is None:
                continue
            old = row.get(kind)
            if not old or v[0] > old[0]:
                row[kind] = span(v[0], v[1], v[1] is None)
            wait = str(a.get("Antal_år_till_möjlig_anslutning") or "").strip()
            if re.fullmatch(r"\d+-\d+", wait):
                row.setdefault("years", {}).setdefault(kind, []).append([wait, tidy(v[0])])
    rows = []
    for r in at.values():
        for waits in r.get("years", {}).values():
            waits.sort()
        if any(k in r for k in VF_LAYERS):
            rows.append(r)
        else:
            out["no usable figure"] += 1
    return rows, out


def spoken(name):
    """SVARTBYN -> Svartbyn; a name with small letters is left alone."""
    return " ".join(w[:1] + w[1:].lower() if len(w) > 2 else w for w in name.split()) if name.isupper() else name


def step(v, size):
    """The Danish map writes 0 for 0-19 MW, and then the bottom of each step."""
    if v == 0:
        return span(0, 19)
    return span(v, v + size - 1) if v >= 20 and v % size == 0 else span(v)


def denmark(points):
    rows, out = [], Counter()
    for f in points:
        a = f["attributes"]
        get = lambda k: next((v for n, v in a.items() if n.startswith(k)), None)  # noqa: E731
        # the map tells its reader to take the lowest of the two: the local grid alone, and with the transformer up to the national grid
        use = [get("available_capacity_consumption_MW_DSO_station_with_"), get("available_capacity_consumption_MW_DSO_station_without_")]
        make = [get("available_capacity_production_MW_DSO_station_with_"), get("available_capacity_production_MW_DSO_station_without_")]
        row = {"name": (a.get("DSO_station_name") or "").strip(), "lon": f["geometry"]["x"], "lat": f["geometry"]["y"], "source": "kapacitetskort", "by": "the local grid company", "url": SOURCES["kapacitetskort"]["url"], "date": day(a.get("publication_date"))}
        if None not in use:
            row["use"] = step(min(use), 10)
        if None not in make:
            row["make"] = step(min(make), 20)
        if ("use" in row or "make" in row) and row["date"]:
            rows.append(row)
        else:
            out["no usable figure"] += 1
    return rows, out


def elenia(use, make, date):
    at = {}
    for kind, points, field in (("use", use, "Maks_kulutuslaitoksen_koko_MW"), ("make", make, "Maksimi_tuotantolaitoksen_koko_")):
        for f in points:
            a, v = f["attributes"], f["attributes"].get(field)
            row = at.setdefault(a["Sähköasema"].strip(), {"name": a["Sähköasema"].strip(), "lon": f["geometry"]["x"], "lat": f["geometry"]["y"], "source": "elenia", "by": "Elenia", "url": SOURCES["elenia"]["url"], "date": date})
            if v is not None and v >= row.get(kind, [-1])[0]:
                row[kind] = span(v)
    rows = [r for r in at.values() if "use" in r or "make" in r]
    return rows, Counter({"no usable figure": len(at) - len(rows)} if len(at) > len(rows) else {})


STEPS = [(50, 0, 50), (150, 50, 150), (300, 150, 300), (500, 300, 500)]


def bracket(v):
    """Svenska kraftnät shows five steps on its map; the number behind is only a place in the step."""
    return next(([lo, hi] for top, lo, hi in STEPS if v < top), [500, None])


def counties(shapes, date):
    out = []
    for f in shapes:
        a = f["attributes"]
        if a["Indikativt_tillgänglig_kapacitet_uttag_2026"] is None or a["Indikativt_tillgänglig_kapacitet_inmatning_2026"] is None:
            continue                    # Gotland is not on the national grid
        pick = {"use": bracket(a["Indikativt_tillgänglig_kapacitet_uttag_2026"]), "make": bracket(a["Indikativt_tillgänglig_kapacitet_inmatning_2026"]),
                "askedUse": tidy(a["Ansökt_kapacitet_uttag"] or 0), "askedMake": tidy(a["Ansökt_kapacitet_inmatning"] or 0)}
        out.append(({"name": a["lansnamn"].strip(), "source": "svk", "by": "Svenska kraftnät", "date": date, **pick}, f["geometry"]["rings"]))
    return out


# ---------------------------------------------------------------------------------------------------------------- matching

DROP = {"transformatorstasjon", "trafostasjon", "transformatorstation", "transformerstation", "trafo", "stasjon", "station", "sahkoasema", "sekundaerstasjon", "sekundærstasjon", "kraftstasjon", "kraftstation",
        "fordelingsstation", "fordelingsstasjon", "mottagningsstation", "hovedstation", "omformerstasjon", "koblingsstasjon", "kopplingsstation", "ts", "ms", "kv", "sa"}
NATIONAL = ("statnett", "svenska kraftn", "svk", "fingrid", "energinet")
SAME = {"lyse": "lnett", "glitre energi": "glitre", "agder": "glitre", "bkk": "bkk", "barents": "barentsnett", "vattenfall": "vattenfall"}


def plain(name):
    """A station name without case, accents and the words that only say it is a station."""
    s = "".join(c for c in unicodedata.normalize("NFKD", name.lower().replace("ø", "o").replace("æ", "ae").replace("aa", "a").replace("å", "a").replace("ä", "a").replace("ö", "o")) if not unicodedata.combining(c))
    words = [w for w in re.split(r"[^a-z0-9]+", s) if w and w not in DROP and not re.fullmatch(r"\d+", w)]
    return " ".join(words)


def km(a, b):
    p = math.pi / 180
    h = math.sin((b[1] - a[1]) * p / 2) ** 2 + math.cos(a[1] * p) * math.cos(b[1] * p) * math.sin((b[0] - a[0]) * p / 2) ** 2
    return 12742 * math.asin(min(1, math.sqrt(h)))


def firm(name):
    n = (name or "").lower().split(";")[0].strip()
    return next((v for k, v in SAME.items() if n.startswith(k)), re.sub(r"[^a-zæøåäö0-9]", "", n)[:5])


def apart(row, operator):
    """True when the map says somebody else runs the substation. The Danish file does not name its grid company."""
    return bool(operator) and row["source"] != "kapacitetskort" and firm(row["by"]) != firm(operator)


def match(rows, stations):
    """[(row, station index, how, km)] and why the others were left out.
    By name: the same name, near enough. By place: within 300 m of the only substation around, when no name or company speaks against it."""
    cells = {}
    for i, s in enumerate(stations):
        cells.setdefault((int(s[0] * 4), int(s[1] * 8)), []).append(i)
    found, out = [], Counter()
    for r in rows:
        here, cx, cy = (r["lon"], r["lat"]), int(r["lon"] * 4), int(r["lat"] * 8)
        around = sorted((km(here, stations[i]), i) for x in range(cx - 1, cx + 2) for y in range(cy - 1, cy + 2) for i in cells.get((x, y), []))
        mine, rough = plain(r["name"]), r["source"] == "vattenfall"          # Vattenfall moves its dots on purpose, so only the name counts there
        named = [(d, i) for d, i in around if mine and plain(stations[i][3]) == mine and (d <= 1 or (d <= (10 if rough else 3) and not apart(r, stations[i][4])))]
        # several yards of one substation: the one run by this company, or else the nearest
        spots = [x for x in named if km(stations[x[1]], stations[named[0][1]]) > 1] if named else []
        if named and not spots:
            d, i = min(named, key=lambda x: (apart(r, stations[x[1]][4]), x[0]))
            found.append((r, i, "name", d))
            continue
        if spots:
            out["two substations with that name"] += 1
            continue
        near = [(d, i) for d, i in around if d <= 0.3]
        if rough or not near:
            out["no substation of that name near" if rough else "no substation there on our map"] += 1
            continue
        d, i = near[0]
        s = stations[i]
        if len(near) > 1 or any(km(s, stations[j]) <= 0.8 for _, j in around if j != i):
            out["several substations close together"] += 1
        elif s[3] and plain(s[3]) != mine and not (set(plain(s[3]).split()) & set(mine.split())):
            out["another name on our map"] += 1
        elif apart(r, s[4]):
            out["another company on our map"] += 1
        else:
            found.append((r, i, "place", d))
    # one figure per substation: a name beats a place, then the nearest
    best = {}
    for f in sorted(found, key=lambda f: (f[2] != "name", f[3])):
        if f[1] in best:
            out["another figure fits that substation better"] += 1
        else:
            best[f[1]] = f
    return list(best.values()), out


def inside(rings, x, y):
    on = False
    for r in rings:
        for (ax, ay), (bx, by) in zip(r, r[1:] + r[:1]):
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                on = not on
    return on


def country(areas, x, y):
    for a in areas:
        if any(inside([r], x, y) for r in a["rings"]):
            return a["country"]
    return min((min(km((x, y), p) for r in a["rings"] for p in r), a["country"]) for a in areas)[1]


SOURCE_COUNTRY = {"wattapp": "Norway", "vattenfall": "Sweden", "kapacitetskort": "Denmark", "elenia": "Finland"}


def build(grid, read, shapes, today):
    """read: {source: (rows, left out)}"""
    stations = grid["stations"]
    home = [country(grid["areas"], s[0], s[1]) for s in stations]
    out, coverage = {}, {}
    for source, (rows, left) in read.items():
        land = SOURCE_COUNTRY[source]
        own = [i for i, h in enumerate(home) if h == land]
        hits, lost = match(rows, [stations[i] for i in own])
        for r, n, how, d in hits:
            s = stations[own[n]]
            e = {k: v for k, v in r.items() if k not in ("lon", "lat")}
            e["match"], e["name"] = how, spoken(r["name"])
            # the national grid company runs this yard, the figure is for the regional company's part
            if any(s[4].lower().startswith(n) for n in NATIONAL):
                e["part"] = s[4].split(";")[0]
            out[f"{s[0]},{s[1]}"] = e
        coverage[land] = {"stations": len(own), "withFigure": len(hits), "byName": sum(h[2] == "name" for h in hits), "byPlace": sum(h[2] == "place" for h in hits),
                          "published": len(rows) + sum(left.values()), "leftOut": dict((left + lost).most_common())}
    areas, where = [], {}
    for n, (c, rings) in enumerate(shapes):
        areas.append(c)
        for i, s in enumerate(stations):
            if home[i] == "Sweden" and inside(rings, s[0], s[1]):
                where[f"{s[0]},{s[1]}"] = n
    coverage["Sweden"]["withCounty"] = len(where)
    used = {e["source"] for e in out.values()} | ({"svk"} if areas else set())
    return {"schemaVersion": 1, "generated": today, "note": "Estimates published by the grid companies, not promises. Keys of stations and countyOf are longitude,latitude as in nordic-power-v1.json. MW are [at least, at most]; null is no upper limit given. "
            "A substation that is not here has no figure we could tie to it.", "sources": {k: v for k, v in SOURCES.items() if k in used}, "coverage": coverage, "stations": dict(sorted(out.items())), "counties": areas, "countyOf": where}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", required=True)
    p.add_argument("--cache")
    a = p.parse_args()
    today = dt.date.today().isoformat()
    grid = json.loads(GRID.read_text(encoding="utf-8"))
    vf = {k: features(VATTENFALL + str(n), a.cache) for k, (n, _, _) in VF_LAYERS.items()}
    use, make = ELENIA + "Kulutuskapasiteetti_piste/FeatureServer/14", ELENIA + "Tuotantokapasiteetti_piste/FeatureServer/16"
    read = {
        "wattapp": wattapp(fetch(WATTAPP, a.cache), today),
        "vattenfall": vattenfall(vf, edited(VATTENFALL + "5", a.cache)),
        "kapacitetskort": denmark(features(ENERGINET + "1", a.cache)),
        "elenia": elenia(features(use, a.cache), features(make, a.cache), edited(use, a.cache)),
    }
    doc = build(grid, read, counties(features(SVK, a.cache, maxAllowableOffset=0.005), edited(SVK, a.cache)), today)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(json.dumps(doc["coverage"], indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
