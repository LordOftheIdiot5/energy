"""Published spare grid capacity, matched to the substations of the Simulated map.

Grid companies publish estimates of how much more use or production a substation can take. This script reads the ones that are open
without a login, matches each figure to a substation in data/world-map/nordic-power-v1.json and writes one small file.

  Norway   WattApp (ElBits, for the grid companies): MW per substation for use and production, reserved and asked-for MW.
  Sweden   Vattenfall Eldistribution's capacity map: MW per substation by type of user. Svenska kraftnät: the national grid per county.
  Denmark  Kapacitetskortet (Energinet and Green Power Denmark, for the grid companies): MW per substation, in steps.
  Finland  Elenia, EPV Alueverkko, Järvi-Suomen Energia and KSS Verkko: MW or a step per substation, each from its own map.

A figure that cannot be tied to one substation with confidence is left out and counted. Nothing is guessed or filled in.

  python scripts/nordic_grid_capacity.py --out data/world-map/nordic-grid-capacity-v1.json [--cache folder] [--report report.md] [--accept source]

--cache keeps what was downloaded, so a second run asks nobody. Python's standard library only.

Made to run unattended (.github/workflows/nordic-grid-refresh.yml). The file at --out is the last good one. A source that does not answer, changed its
fields, or suddenly has far fewer or very different figures is not used: its last good figures stay, with their old dates. --accept takes such a change after
a person has looked at it. The file is only written when a figure changed. Exit code: 0 all sources read, 3 some kept from before, 1 nothing usable.
"""
import argparse
import datetime as dt
import gzip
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
VATTENFALL = "https://www.vattenfalleldistribution.se/kapacitetskarta"     # the page leads to the map of the day; each edition has a new address
ITEM = "https://www.arcgis.com/sharing/rest/content/items/{}/data?f=json"
SVK = "https://services2.arcgis.com/L8WLzcxhwLqd80Jx/arcgis/rest/services/kapacitetsdata_vy/FeatureServer/0"
ENERGINET = "https://services7.arcgis.com/an1TuZOdFp9M3PVx/arcgis/rest/services/Kapacitetskortet_V2/FeatureServer/"
ELENIA = "https://services-eu1.arcgis.com/sNo97Nomxi3o06sY/arcgis/rest/services/"
EPV = "https://kartta-epv.sitowise.com/maps/featureloader.ashx"
JSE = "https://services-eu1.arcgis.com/DXZEuNzDJ7qJAxzi/arcgis/rest/services/Sähköasemat_data_tuotanto_näkymä/FeatureServer/0"
KSS = "https://services-eu1.arcgis.com/hVXfWGSFMT5I3i59/arcgis/rest/services/Sähkoasema/FeatureServer/0"

FINGRID = {"text": "Fingrid said in September 2025 that the main grid in southern Finland will be short of room in the coming years.", "name": "Fingrid, 26 September 2025",
           "url": "https://www.fingrid.fi/en/news/news/2025/fingrid-secures-transmission-capacity-for-growth-in-electricity-consumption-and-new-industrial-investments--restrictions-on-new-energy-storage-facility-connections-continued-in-southern-finland"}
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
               "above": FINGRID},
    "epv": {"name": "EPV Alueverkko, capacity map", "url": "https://www.epa.fi/en/connection-inquiries-and-grid-capacity/", "licence": "None stated; shown with credit",
            "says": "The map gives no date, so the date is the day we read it. Fingrid’s main grid must have room too."},
    "jse": {"name": "Järvi-Suomen Energia, capacity map", "url": "https://experience.arcgis.com/experience/fbb0789bd2164b60a56af5f1cf6531f9", "licence": "None stated; shown with credit",
            "says": "The map works in steps for one main transformer, in MVA. We show them as MW, which can be slightly high.", "above": FINGRID},
    "kss": {"name": "KSS Verkko, capacity map", "url": "https://experience.arcgis.com/experience/ca5982b089524e96a8c81ee8d996f32d", "licence": "None stated; shown with credit",
            "says": "The map gives whole MVA. We show them as MW, which can be slightly high.", "above": FINGRID},
    "svk": {"name": "Svenska kraftnät, capacity map of the national grid", "url": "https://www.svk.se/aktorsportalen/anslut-till-transmissionsnatet/kapacitetskarta-transmissionsnatet/", "licence": "None stated; shown with credit",
            "says": "One figure for the national grid in a whole county, not for a substation."},
}

# ---------------------------------------------------------------------------------------------------------------- reading


def fetch(url, cache, form=None, page=False):
    """The JSON at an address, or the text of a page. form: sent as a form, for the one map that only answers that way."""
    file = cache and Path(cache) / (re.sub(r"[^A-Za-z0-9]+", "_", url)[-150:] + ".json")
    if file and file.exists():
        return json.loads(file.read_text(encoding="utf-8"))
    parts = urllib.parse.urlsplit(url)
    safe = urllib.parse.urlunsplit(parts._replace(path=urllib.parse.quote(urllib.parse.unquote(parts.path))))
    ask = urllib.request.Request(safe, headers={"User-Agent": AGENT}, data=urllib.parse.urlencode(form).encode() if form else None)
    for wait in (5, 20, None):
        try:
            with urllib.request.urlopen(ask, timeout=60) as r:
                raw = r.read()
            break
        except OSError as e:            # no answer, or a fault at their end; a plain "no" is not asked again
            code = getattr(e, "code", 500)
            if wait is None or (code < 500 and code != 429):
                raise
            time.sleep(wait)
    raw = (gzip.decompress(raw) if raw[:2] == bytes([31, 139]) else raw).decode("utf-8-sig")
    doc = raw if page else json.loads(raw)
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


VF_LAYERS = {"use": ("Elkonsumtion hög", "Elkonsumtion_hög__text_"), "wind": ("Vindkraft", "Vindkraft__text_"), "solar": ("Sol", "Sol__text_"), "store": ("Energilager", "Energilager__text_")}


def vattenfall_layers(cache):
    """The layers of the map that Vattenfall's own page shows now: page, then app, then map, then the layers for the regional grid."""
    app = re.search(r"experience/([0-9a-f]{32})", fetch(VATTENFALL, cache, page=True))
    if not app:
        raise RuntimeError("Vattenfall's page no longer links to its map")
    found = {}
    for i in sorted(set(re.findall(r'"itemId": ?"([0-9a-f]{32})"', json.dumps(fetch(ITEM.format(app[1]), cache))))):
        try:
            layers = fetch(ITEM.format(i), cache).get("operationalLayers") or []
        except (OSError, ValueError, RuntimeError, AttributeError):
            continue                    # the app also names pictures and things that are gone
        for y in [z for y in layers for z in (y.get("layers") or [y])]:      # they sit in a group
            kind = next((k for k, (title, _) in VF_LAYERS.items() if y.get("title") == title), None)
            if kind and "regionn" in urllib.parse.unquote(y.get("url") or "").lower():
                found[kind] = y["url"]
    if set(found) != set(VF_LAYERS):
        raise RuntimeError(f"Vattenfall's map lacks layers: {sorted(set(VF_LAYERS) - set(found))}")
    return found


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
    for kind, (_, field) in VF_LAYERS.items():
        for f in layers[kind]:
            # the map being prepared in December 2026 has other field names, and a first year instead of a number of years, which we leave out
            a = f["attributes"]
            v, name = swedish(a.get(field, a.get("quantityDisplay"))), (a.get("Stationsnamn") or a.get("name") or "").strip()
            if not f.get("geometry") or not name:
                continue
            row = at.setdefault(name, {"name": name, "lon": f["geometry"]["x"], "lat": f["geometry"]["y"], "source": "vattenfall",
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


def finnish(words):
    """'65,0 MW' -> [65, 65], 'Yli 50,0 MW' -> [50, null], 'Alle 50,0 MW' -> [0, 50], anything else -> None"""
    m = re.fullmatch(r"\s*(yli|alle)?\s*(\d+(?:[.,]\d+)?)\s*(?:MW)?\s*", str(words or ""), re.I)
    if not m:
        return None
    v, how = float(m[2].replace(",", ".")), (m[1] or "").lower()
    return span(v, more=True) if how == "yli" else span(0, v) if how == "alle" else span(v)


def degrees(east, north):
    """ETRS-TM35FIN metres (EPSG:3067) to longitude and latitude."""
    a, f, k0 = 6378137.0, 1 / 298.257222101, 0.9996
    e2 = f * (2 - f)
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    mu = north / k0 / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256))
    p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu) + 151 * e1 ** 3 / 96 * math.sin(6 * mu)
    ep = e2 / (1 - e2)
    c, t, w = ep * math.cos(p) ** 2, math.tan(p) ** 2, 1 - e2 * math.sin(p) ** 2
    n, r = a / math.sqrt(w), a * (1 - e2) / w ** 1.5
    d = (east - 500000) / (n * k0)
    lat = p - n * math.tan(p) / r * (d ** 2 / 2 - (5 + 3 * t + 10 * c - 4 * c ** 2 - 9 * ep) * d ** 4 / 24 + (61 + 90 * t + 298 * c + 45 * t ** 2 - 252 * ep - 3 * c ** 2) * d ** 6 / 720)
    lon = (d - (1 + 2 * t + c) * d ** 3 / 6 + (5 - 2 * c + 28 * t - 3 * c ** 2 + 8 * ep + 24 * t ** 2) * d ** 5 / 120) / math.cos(p)
    return 27 + math.degrees(lon), math.degrees(lat)


def finland(source, by, rows, date):
    """rows: [(name, lon, lat, {kind: MW})]. A station with several transformers gets, for each kind, the one with most room."""
    at, out = {}, Counter()
    for name, lon, lat, mw in rows:
        row = at.setdefault(name.strip(), {"name": name.strip(), "lon": lon, "lat": lat, "source": source, "by": by, "url": SOURCES[source]["url"], "date": date})
        for kind, v in mw.items():
            if v and (kind not in row or v[0] > row[kind][0]):
                row[kind] = v
    good = []
    for r in at.values():
        if "use" in r or "make" in r:
            good.append(r)
        else:
            out["no usable figure"] += 1
    return good, out


def epv(doc, today):
    rows, out = [], Counter()
    for f in doc["features"]:
        p = {k.removeprefix("tab_0_"): v for k, v in f["properties"].items()}
        if not p["omistaja"].lower().startswith("epv") or p["tila_fi"].lower() != "käytössä":
            out["another owner, a test, or not in use"] += 1
            continue
        if not f["geometry"]:
            out["no place given"] += 1
            continue
        use, make = finnish(p["kulutuskapasiteetti"]), finnish(p["tuotantokapasiteetti"])
        if use == make == [0, 0]:
            out["zero both ways and nothing else filled in, so full or just blank"] += 1
            continue
        rows.append((p["nimi"], *degrees(*f["geometry"]["coordinates"][:2]), {"use": use, "make": make}))
    good, bad = finland("epv", "EPV Alueverkko", rows, today)
    return good, out + bad


# the steps as the company's own map explains them, in MVA
JSE_STEPS = {0: [0, 0], 1: [1, 5], 2: [5, 10], 3: [10, 30], 4: [30, 60], 5: [60, 100], 6: [100, None]}


def jse(points, date):
    pick = (("use", "Luokka_kulutus"), ("make", "Luokka_tuotanto"), ("store", "Luokka_varasto"))
    return finland("jse", "Järvi-Suomen Energia", [(f["attributes"]["Sähköaseman_nimi"], f["geometry"]["x"], f["geometry"]["y"], {k: None if f["attributes"][n] is None else JSE_STEPS[int(f["attributes"][n])] for k, n in pick}) for f in points], date)


def kss(points, date):
    pick = (("use", "Kulutus_MVA"), ("make", "Tuotanto_MVA1"), ("store", "Akusto_MVA"))
    return finland("kss", "KSS Verkko", [(f["attributes"]["NAME"], f["geometry"]["x"], f["geometry"]["y"], {k: None if f["attributes"][n] is None else span(f["attributes"][n]) for k, n in pick}) for f in points], date)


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
SAME = {"lyse": "lnett", "glitre energi": "glitre", "agder": "glitre", "bkk": "bkk", "barents": "barentsnett", "vattenfall": "vattenfall", "kss": "kss", "epv": "epv"}


def plain(name):
    """A station name without case, accents and the words that only say it is a station."""
    name = re.sub(r"(?<!ne)n(?= sähköasema)", "", name, flags=re.I)      # Alakylän sähköasema is the substation of Alakylä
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
    # one figure per substation: a name beats a place, then the company that runs it, then the nearest
    best = {}
    for f in sorted(found, key=lambda f: (f[2] != "name", apart(f[0], stations[f[1]][4]), f[3])):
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


SOURCE_COUNTRY = {"wattapp": "Norway", "vattenfall": "Sweden", "kapacitetskort": "Denmark", "elenia": "Finland", "epv": "Finland", "jse": "Finland", "kss": "Finland"}
MW = ("use", "make", "wind", "solar", "store")


def moved(old, grid):
    """{old substation: the same one in the grid file of today}. The map can shift a substation a little when its outline is redrawn."""
    now = {f"{s[0]},{s[1]}": s for s in grid["stations"]}
    out = {}
    for k in {*old["stations"], *old["countyOf"]}:
        if k in now:
            out[k] = k
            continue
        here = tuple(map(float, k.split(",")))
        d, n = min((km(here, s), n) for n, s in now.items())
        if d <= 0.3:
            out[k] = n
    return out


def build(grid, read, shapes, today, old=None, keep=()):
    """read: {source: (rows, left out)}. keep: sources that take their figures from the last good file, old."""
    stations = grid["stations"]
    home = [country(grid["areas"], s[0], s[1]) for s in stations]
    same = moved(old, grid) if keep else {}
    held = {same[k]: e for k, e in old["stations"].items() if e["source"] in keep and k in same} if keep else {}
    out, coverage = dict(held), {}
    for land in dict.fromkeys(SOURCE_COUNTRY.values()):
        mine = [x for x, place in SOURCE_COUNTRY.items() if place == land]
        fresh = [read[x] for x in mine if x not in keep and x in read]
        rows, left = [r for f in fresh for r in f[0]], sum((f[1] for f in fresh), Counter())
        own = [i for i, h in enumerate(home) if h == land]
        hits, lost = match(rows, [stations[i] for i in own])
        kept = [e for e in held.values() if e["source"] in mine]
        found = Counter(e["match"] for e in kept)
        for r, n, how, _ in hits:
            s = stations[own[n]]
            key = f"{s[0]},{s[1]}"
            if key in held:
                lost["another figure fits that substation better"] += 1
                continue
            e = {k: v for k, v in r.items() if k not in ("lon", "lat")}
            e["match"], e["name"] = how, spoken(r["name"])
            # the national grid company runs this yard, the figure is for the regional company's part
            if any(s[4].lower().startswith(n) for n in NATIONAL):
                e["part"] = s[4].split(";")[0]
            out[key] = e
            found[how] += 1
        coverage[land] = {"stations": len(own), "withFigure": sum(found.values()), "byName": found["name"], "byPlace": found["place"],
                          "published": len(rows) + sum(left.values()) + len(kept), "leftOut": dict((left + lost).most_common())}
        if kept:
            coverage[land]["keptFromBefore"] = sorted({e["source"] for e in kept})
    if "svk" in keep:
        areas, where = old["counties"], {same[k]: n for k, n in old["countyOf"].items() if k in same}
    else:
        areas, where = [c for c, _ in shapes], {}
        for n, (_, rings) in enumerate(shapes):
            for i, s in enumerate(stations):
                if home[i] == "Sweden" and inside(rings, s[0], s[1]):
                    where[f"{s[0]},{s[1]}"] = n
    coverage["Sweden"]["withCounty"] = len(where)
    used = {e["source"] for e in out.values()} | ({"svk"} if areas else set())
    return {"schemaVersion": 1, "generated": today, "note": "Estimates published by the grid companies, not promises. Keys of stations and countyOf are longitude,latitude as in nordic-power-v1.json. MW are [at least, at most]; null is no upper limit given. "
            "A substation that is not here has no figure we could tie to it.", "sources": {k: v for k, v in SOURCES.items() if k in used}, "coverage": coverage, "stations": dict(sorted(out.items())), "counties": areas, "countyOf": where}


# ---------------------------------------------------------------------------------------------------------------- is it still the same kind of file?

LOST, MOST = 0.2, 3000            # share of the figures a source may lose between two runs; more MW than any Nordic substation has to spare


def doubts(old, new):
    """{source: why its new figures cannot be trusted without a person looking}. Compared with the last good file, one kind of figure at a time."""
    def count(doc):
        n, zero = Counter(), Counter()
        for e in doc["stations"].values():
            n[e["source"], "stations"] += 1
            for k in (*MW, "reservedUse", "reservedMake", "askedUse", "askedMake"):
                if k in e:
                    n[e["source"], k] += 1
                    zero[e["source"], k] += e[k] == [0, 0]
        n["svk", "counties"], n["svk", "substations in a county"] = len(doc["counties"]), len(doc["countyOf"])
        return n, zero
    (was, blank), (now, blanks) = count(old), count(new)
    out = {}
    for (source, kind), n in was.items():
        left = now[source, kind]
        if left < n * (1 - LOST) and n - left > 2:
            out.setdefault(source, f"{kind}: {left} left of {n}")
        elif left >= 10 and blanks[source, kind] / left > blank[source, kind] / n + 0.3:
            out.setdefault(source, f"{kind}: {blanks[source, kind]} of {left} are now zero, it was {blank[source, kind]} of {n}")
    for e in new["stations"].values():
        if any(e[k][0] > MOST for k in MW if k in e):
            out.setdefault(e["source"], f"{e['name']}: more than {MOST} MW, so probably another unit")
    return out


def figures(doc):
    """What a reader would notice. The day of the run is not a change, and neither is the day we read a map that gives no date or how many figures could not be tied."""
    return {**doc, "generated": None, "coverage": {k: c["stations"] for k, c in doc["coverage"].items()}, "stations": {k: {**e, "date": None} if e["source"] == "epv" else e for k, e in doc["stations"].items()}}


def told(old, new, kept):
    """The report for the pull request."""
    a, b = old["stations"], new["stations"]
    changed = sum(k in a and [a[k].get(x) for x in MW] != [e.get(x) for x in MW] for k, e in b.items())
    lines = [f"**{len(b):,} substations have a figure** (it was {len(a):,}): {len(b.keys() - a.keys())} new, {len(a.keys() - b.keys())} gone, {changed} with other MW.", "",
             "| Source | Substations before | Now | Newest figure |", "|---|---|---|---|"]
    for s in (*SOURCE_COUNTRY, "svk"):
        x, y = (d["counties"] if s == "svk" else [e for e in d["stations"].values() if e["source"] == s] for d in (old, new))
        lines.append(f"| {SOURCES[s]['name']}{' (counties)' if s == 'svk' else ''} | {len(x)} | {len(y)}{' (**kept from before**)' if s in kept else ''} | {max((e['date'] for e in y), default='none')} |")
    if kept:
        lines += ["", "**Not refreshed.** These keep their last good figures and dates:", *(f"- {SOURCES[s]['name']}: {why}" for s, why in kept.items())]
    return "\n".join(lines) + "\n"


def readers(cache, today):
    """{source: how to read it}, so that one that fails does not stop the others."""
    def vf():
        layers = vattenfall_layers(cache)
        return vattenfall({k: features(u, cache) for k, u in layers.items()}, edited(layers["use"], cache))
    use, make = ELENIA + "Kulutuskapasiteetti_piste/FeatureServer/14", ELENIA + "Tuotantokapasiteetti_piste/FeatureServer/16"
    return {
        "wattapp": lambda: wattapp(fetch(WATTAPP, cache), today),
        "vattenfall": vf,
        "kapacitetskort": lambda: denmark(features(ENERGINET + "1", cache)),
        "elenia": lambda: elenia(features(use, cache), features(make, cache), edited(use, cache)),
        "epv": lambda: epv(fetch(EPV, cache, form={"request": "select", "id": "mf_6_epa_asemat", "maxfeatures": 50000, "skipfeatures": 0, "params": "{}"}), today),
        "jse": lambda: jse(features(JSE, cache), edited(JSE, cache)),
        "kss": lambda: kss(features(KSS, cache), edited(KSS, cache)),
        "svk": lambda: counties(features(SVK, cache, maxAllowableOffset=0.005), edited(SVK, cache)),
    }


def refresh(grid, old, read, today, accept=()):
    """(new file, {source: why its old figures were kept}). read: as from readers()."""
    got, kept = {}, {}
    for source, ask in read.items():
        try:
            got[source] = ask()
            rows = [c for c, _ in got[source]] if source == "svk" else got[source][0]
            if not rows or any(not r["date"] for r in rows):
                raise ValueError("no figures, or figures without a date")
        except Exception as e:          # whatever went wrong over there, the others go on
            kept[source] = f"{type(e).__name__}: {e}"[:300]
    while True:
        doc = build(grid, got, got.get("svk", []), today, old, set(kept))
        new = {s: why for s, why in doubts(old, doc).items() if s not in kept and s not in accept}
        if not new:
            return doc, kept
        kept |= new


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", required=True, help="the last good file, which is replaced when a figure changed")
    p.add_argument("--cache")
    p.add_argument("--report", help="write what changed here, as Markdown")
    p.add_argument("--accept", nargs="*", default=[], choices=[*SOURCE_COUNTRY, "svk"], help="take a large change in these sources")
    a = p.parse_args()
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    old = json.loads(Path(a.out).read_text(encoding="utf-8"))
    read = readers(a.cache, today)
    doc, kept = refresh(json.loads(GRID.read_text(encoding="utf-8")), old, read, today, a.accept)
    report = told(old, doc, kept)
    if a.report:
        Path(a.report).write_text(report, encoding="utf-8")
    print(report)
    if len(kept) == len(read):
        print("No source could be read. The last good file is kept.")
        return 1
    if figures(doc) == figures(old):
        print("No figure changed. The file is left as it is.")
    else:
        with open(a.out, "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")
        print(json.dumps(doc["coverage"], indent=1, ensure_ascii=False))
    return 3 if kept else 0


if __name__ == "__main__":
    raise SystemExit(main())
