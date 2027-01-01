"""Power cuts happening now, as the grid companies publish them: the United Kingdom, four companies in Norway, and Finland. Also the planned cuts of E-REDES in Portugal.

  python scripts/power_outages.py --out data/outages-live-v1.json [--save folder] [--from folder]

Python's standard library only; one small request per company. --save keeps the raw answers, --from reads them instead of asking (for tests).

The rules:
  - A source that does not answer, changes its fields or stops updating has no outages in the file, and its status says so. Its area is then "we don't know".
    Areas in notRead are "we don't know" as well. Only where a source is "ok" may a map say that no outage is published.
  - The whole file is worth nothing after goodUntil. A page that finds it older than that shows "we don't know" everywhere.
  - customers is null when the company gives no number. A zero for an outage that is still going on means "not counted yet", so it becomes null.
  - A source can be switched off alone: set "on" to False in SOURCES. Its area is then listed in notRead.
  - No full postcodes and no exact spots: the place is a postcode district or a county, and the point is rounded to about 1 km. With fewer than five customers it is rounded
    to about 10 km, because a few homes could point to people.
  - Norway has its own part of the file, "norway", because Tensio's cuts are kept by municipality only. We never ask Tensio's service for the point, the area, the
    event number or the names of its users. Fewer than five customers is written as "few", without the number. Planned cuts that have not begun are listed too.
    Elvia, Arva and Linja stand in "norwayMore", one entry each with its own status, by the same rules. Not read: Glitre Nett and Fagne, whose robots.txt tells
    automatic readers to stay away, and Lnett, whose file has exact lines and no municipality.
  - Finland has its own part, "finland": the customers without power in each municipality, from the grid companies' common map. Companies that did not answer the map are named,
    because their areas are not known. Fewer than five customers is written as "few" here too, and no total is given that the hidden numbers could be worked out from.
  - Portugal has its own part, "portugal": planned cuts only, by municipality. E-REDES publishes no list of the cuts happening now, so nothing may be said about those.
    The feed also has full postcodes and parishes; we never ask for them.
"""
import argparse
import csv
import datetime as dt
import io
import json
import re
import time
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

AGENT = "Mozilla/5.0 (compatible; open-data-reader/1.0)"
UTC, UK, PACIFIC = dt.timezone.utc, ZoneInfo("Europe/London"), ZoneInfo("America/Los_Angeles")
STALE = dt.timedelta(hours=3)          # the companies renew every 5 to 10 minutes; older than this and the feed has stopped
GOOD = dt.timedelta(hours=1)           # the file is made every 15 minutes
FEW = 5
ODS = "https://{}.opendatasoft.com/api/explore/v2.1/catalog/datasets/{}"
NGED = "https://connecteddata.nationalgrid.co.uk/dataset/d6672e1e-c684-4cea-bb78-c7e5248b62a2/resource/292f788f-4339-455b-8cc0-153e14509d4d/download/power_outage_ext.csv"
SSEN = "https://external.distribution.prd.ssen.co.uk/opendataportal-prd/v4/api/getallfaults"
CALOES = "https://services.arcgis.com/BLN4oKB0N1YSgvY8/arcgis/rest/services/Power_Outages_(View)/FeatureServer/0"
TENSIO = "https://kart.tensio.no/enterprise/rest/services/Hosted/Stromstans{}/FeatureServer/{}/query?where=1%3D1&outFields=num_ab,num_ab_regained,starttime,timelimit,municipal_txt,reason_txt,type_txt&returnGeometry=false&f=json"
CC = "CC BY 4.0"
BOX = {"GB": (-9, 49, 3, 61.5), "US": (-125, 32, -114, 42.1)}         # a point outside is a mistake; for the US it is California

SOURCES = {
    "ukpn": {"name": "UK Power Networks", "area": "London, the East and the South East of England", "url": "https://ukpowernetworks.opendatasoft.com/explore/dataset/ukpn-live-faults/",
             "licence": CC, "credit": "UK Power Networks, Live Faults, CC BY 4.0",
             "ask": {"about": ODS.format("ukpowernetworks", "ukpn-live-faults"), "rows": ODS.format("ukpowernetworks", "ukpn-live-faults") + "/exports/json"}},
    "npg": {"name": "Northern Powergrid", "area": "The North East of England, Yorkshire and northern Lincolnshire", "url": "https://northernpowergrid.opendatasoft.com/explore/dataset/live-power-cuts-data/",
            "licence": "Northern Powergrid Open Data Licence v1.0", "credit": "Supported by Northern Powergrid Open Data",
            "ask": {"about": ODS.format("northernpowergrid", "live-power-cuts-data"), "rows": ODS.format("northernpowergrid", "live-power-cuts-data") + "/exports/json"}},
    "nged": {"name": "National Grid Electricity Distribution", "area": "The Midlands, South Wales and the South West of England", "url": "https://connecteddata.nationalgrid.co.uk/dataset/live-power-cuts",
             "licence": "NGED Open Data Licence", "credit": "Supported by NGED Open Data", "ask": {"rows": NGED}},
    "ssen": {"name": "SSEN Distribution", "area": "Central southern England and the north of Scotland", "url": "https://data-api.ssen.co.uk/dataset/realtime_outage_dataset",
             "licence": CC, "credit": "SSEN Distribution, Real Time Outage Dataset, CC BY 4.0", "ask": {"rows": SSEN}},
    # off: the owner chose "UK only for now" (23 December 2026), because the feed states no permission to reuse it
    "caloes": {"name": "California Governor's Office of Emergency Services", "country": "US", "area": "The parts of California served by PG&E, SCE, SDG&E and SMUD", "on": False, "why": "Not used: the feed states no permission to reuse it.",
               "url": "https://gis.data.ca.gov/datasets/439afad071eb4754903906aff1946719_0", "licence": "None stated. Marked 'Public Use', and written for the office's own staff and partners",
               "credit": "Cal OES, Statewide Power Outages (Public View)", "ask": {"about": CALOES + "?f=json", "rows": CALOES + "/query?where=1%3D1&outFields=*&outSR=4326&f=json"}},
}
NOT_READ = [
    {"name": "SP Energy Networks", "country": "GB", "area": "Central and southern Scotland, Merseyside, Cheshire and North Wales", "why": "The rows are only given to people with an account."},
    {"name": "SP Electricity North West", "country": "GB", "area": "The North West of England", "why": "The rows are only given to people with an account."},
    {"name": "NIE Networks", "country": "GB", "area": "Northern Ireland", "why": "The rows are only given to people with an account."},
    {"name": "The rest of the United States", "country": "US", "area": "Everywhere else in the United States", "why": "No live open source here."},
]


# Norway. The owner chose "Yes, with credit" on 27 December 2026. The four small lists are what Tensio's own outage page reads: now and planned, for its two companies.
NORWAY = {"id": "tensio", "name": "Tensio", "area": "Most of Trøndelag", "url": "https://www.tensio.no/no/kunde/strombruddskart", "credit": "Source: Tensio", "licence": "We found no licence text",
          "ask": {f"{company.lower()}-{name}": TENSIO.format(company, layer) for company in ("TS", "TN") for name, layer in (("now", 0), ("planned", 2))}}
# Three more in Norway, and Finland. The owner chose "Norway and Finland", with credit, on 1 January 2027. Each list is what the company's own outage map reads.
VOLUE = "/query?where=1%3D1&outFields={}&returnGeometry=false&f=json"
ARVA, LINJA = "https://arcgis.tromskraft.no/arcgis/rest/services/ADMS_Ekstern/{}/MapServer/0", "https://map.linja.no/public/rest/services/Ekstern/{}/MapServer/0"
ELVIA = "https://services-eu1.arcgis.com/AcdYbPzrkOfBOQDL/arcgis/rest/services/avbrudd2_offentlig_visning/FeatureServer/0"
NO_TEXT = "We found no licence text"
NORWAY_MORE = [
    {"id": "elvia", "name": "Elvia", "area": "Oslo, Akershus, Østfold and much of Innlandet", "url": "https://www.elvia.no/strombrudd", "credit": "Source: Elvia", "licence": NO_TEXT,
     "ask": {"all": ELVIA + VOLUE.format("kommune,antallkunder,avbruddstype,statusavbrudd,utkoblingstart,utkoblingslutt,geoevent_receivedtime")}},
    {"id": "arva", "name": "Arva", "area": "Much of Troms, and Salten in Nordland", "url": "https://tromskraftnett.maps.arcgis.com/apps/dashboards/ae2f8bca1516412580d76b3939401e46", "credit": "Source: Arva", "licence": NO_TEXT,
     "ask": {name: ARVA.format(service) + VOLUE.format("STARTTIME,TIMELIMIT,MUNICIPAL_TXT,TYPE_TXT,STATE_TXT,NUM_AB") for name, service in (("now", "StromstansPublic"), ("planned", "PlanlagtUtkoblingPublic"))}},
    {"id": "linja", "name": "Linja", "area": "Much of Sunnmøre and Nordfjord", "url": "https://www.linja.no/straumbrot", "credit": "Source: Linja", "licence": NO_TEXT,
     "ask": {name: LINJA.format(service) + VOLUE.format("STARTTIME,MUNICIPAL_TXT,TYPE_TXT,STATE_TXT,NUM_AB") for name, service in (("now", "Stromstans"), ("planned", "PlanlagtUtkobling"))}}]
# Finland is off since 1 January 2027: its server refuses our collector (HTTP 403), and the owner chose to stop asking. Nobody is asked while this is False, and the file
# then has no "finland". Turn it on again only when Energiateollisuus has said yes.
FINLAND_ON = False
FINLAND = {"id": "finland", "name": "Sähkökatkokartta", "area": "Finland", "url": "https://sahkokatkokartta.fi/", "licence": NO_TEXT, "credit": "Source: Energiateollisuus, Sähkökatkokartta",
           "ask": {"summary": "https://sqtb-api.azureedge.net/outagemap/tailored/summary/"}}
# Portugal. The owner chose "Yes, with credit" on 29 December 2026. One list, renewed once a day: planned cuts only. E-REDES's clock is the one in Portugal.
PORTUGAL = {"id": "e-redes", "name": "E-REDES", "area": "Mainland Portugal", "url": "https://e-redes.opendatasoft.com/explore/dataset/network-scheduling-work/", "licence": CC,
            "credit": "E-REDES – Electricity Distribution, E-REDES Open Data Portal, CC BY 4.0",
            "ask": {"planned": ODS.format("e-redes", "network-scheduling-work") + "/exports/json?select=municipality,startdatetime,enddatetime,updatedatetime,interrupcao_programada"}}
LISBON, OLD_LIST = ZoneInfo("Europe/Lisbon"), dt.timedelta(days=3)
CAUSES = {"kabelarbeid": "work on a cable", "klemmefeil": "a faulty connection", "lav spenning": "low voltage", "ombygging": "rebuilding", "reparasjon": "repair", "skadet kabelskap": "a damaged cable box",
          "varmgang": "overheating", "annen årsak": "another cause", "ut- og innkobling for installa": "work on a customer's installation"}


# ---------------------------------------------------------------------------------------------------------------- small helpers

def when(text, zone=UTC):
    """A time in the feed as UTC, 'YYYY-MM-DDTHH:MM:SSZ', or None. zone: what the clock is when the text does not say."""
    if not text:
        return None
    t = dt.datetime.fromisoformat(str(text).strip().replace("Z", "+00:00"))
    return (t if t.tzinfo else t.replace(tzinfo=zone)).astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def districts(postcodes):
    """['TN17 3AB', 'TN18 4'] -> 'TN17, TN18'. The part before the space; without a space, a full postcode always ends in digit, letter, letter."""
    found = set()
    for p in postcodes:
        p = str(p or "").strip().upper()
        m = re.fullmatch("([A-Z]{1,2}[0-9][0-9A-Z]?)(?: +[0-9].*|[0-9][A-Z]{2})?", p)
        if m:
            found.add(m[1])
    found = sorted(found, key=lambda d: (re.match("[A-Z]+", d)[0], int(re.search("[0-9]+", d)[0]), d))
    return ", ".join(found[:4]) + (f" and {len(found) - 4} more" if len(found) > 4 else "")


def number(*values):
    """The first count above zero, else None: zero for an outage that is still going on means nobody has counted yet."""
    return next((int(v) for v in values if v not in (None, "") and int(v) > 0), None)


def outage(source, ident, planned, postcodes, lon, lat, customers, start, end):
    """postcodes: a list of them, or the name of the place as text."""
    few = customers is not None and customers < FEW
    spot = None if lon in (None, "") or lat in (None, "") else [round(float(v), 1 if few else 2) for v in (lon, lat)]
    west, south, east, north = BOX[SOURCES[source].get("country", "GB")]
    if spot and not (west <= spot[0] <= east and south <= spot[1] <= north):
        raise ValueError(f"{ident} is not where it should be: {spot}")
    return {"id": f"{source}:{ident}", "source": source, "kind": "planned" if planned else "fault", "place": postcodes if isinstance(postcodes, str) else districts(postcodes), "lon": spot and spot[0], "lat": spot and spot[1],
            "precision": "region" if few else "point" if isinstance(postcodes, str) else "postcode district", "customers": customers, "start": start, "expectedEnd": end}


# ---------------------------------------------------------------------------------------------------------------- one reader per company
# Each gets the raw answers and gives (time of the data, [outages]).

def ukpn(raw):
    rows = json.loads(raw["rows"])
    # "Multiple" rows only group cuts that are also listed by themselves. Some of those have no point of their own, so they borrow the group's.
    group = {}
    for r in rows:
        if r["powercuttype"] == "Multiple" and r["geopoint"]:
            for i in ((r["unplannedincidents"] or "") + ";" + (r["plannedincidents"] or "")).split(";"):
                group.setdefault(i, r["geopoint"])
    out = []
    for r in rows:
        if r["powercuttype"] in ("Restored", "Multiple"):
            continue
        if r["powercuttype"] not in ("Unplanned", "Planned"):
            raise ValueError(f"unknown kind {r['powercuttype']}")
        planned, spot = r["powercuttype"] == "Planned", r["geopoint"] or group.get(r["incidentreference"]) or {}
        out.append(outage("ukpn", r["incidentreference"], planned, (r["postcodesaffected"] or "").split(";"), spot.get("lon"), spot.get("lat"),
                          number(r["noplannedcustomers"] if planned else None, r["nocustomeraffected"]), when(r["planneddate"] if planned and r["planneddate"] else r["receiveddate"], UK), when(r["estimatedrestorationdate"], UK)))
    return when(json.loads(raw["about"])["metas"]["default"]["data_processed"]), out


def npg(raw):
    """One row per postcode. A cut counts while at least one of its postcodes is still affected."""
    cuts = {}
    for r in json.loads(raw["rows"]):
        cuts.setdefault(r["reference"], []).append(r)
    out = []
    for ident, rows in cuts.items():
        off = [r for r in rows if r["isaffected"]]
        if not off:
            continue
        r, spots = off[0], [x for x in off if x["lat"] and x["lng"]]
        mid = [sum(float(x[k]) for x in spots) / len(spots) if spots else None for k in ("lng", "lat")]
        codes = [p for x in off for p in re.findall("[A-Z0-9]+ +[0-9][A-Z]{2}", str(x["postcode"]))]
        out.append(outage("npg", ident, "planned" in r["natureofoutage"].lower(), codes, *mid, number(r["totalconfirmedpowercut"], r["totalpredictedpowercut"]), when(r["loggedtime"]), when(r["estimatedtimetillresolution"])))
    return when(json.loads(raw["about"])["metas"]["default"]["data_processed"]), out


def nged(raw):
    """The times do not say which clock they use; read as the clock in the United Kingdom."""
    rows = list(csv.DictReader(io.StringIO(raw["rows"].lstrip("\ufeff"))))
    if not rows:
        raise ValueError("no rows, so the time of the data is not known")
    out = []
    for r in rows:
        off, back = number(r["Confirmed Off"], r["Predicted Off"]), number(r["Restored"])
        if off is None and back:
            continue                    # everybody has power again
        out.append(outage("nged", r["Incident ID"], r["Planned"].lower() == "true", r["Postcodes"].split(","), r["Location Longitude"], r["Location Latitude"], off, when(r["Start Time"], UK), when(r["ETR"], UK)))
    return when(max(r["Upload Date"] for r in rows), UK), out


def ssen(raw):
    doc = json.loads(raw["rows"])
    out = []
    for r in doc["faults"]:
        if r["jobStatus"] == "FI":      # finished
            continue
        spot = r["location"] or {}
        out.append(outage("ssen", r["reference"], r["type"] == "PSI", r["affectedAreas"], spot.get("longitude"), spot.get("latitude"), number(r["customerCount"]), when(r["loggedAtUtc"]), when(r["estimatedRestorationTimeUtc"])))
    return when(doc["timestampUtc"]), out


def caloes(raw):
    """Cal OES copies the companies' own maps. The county layer is not used: a zero there can also mean that no company is covered."""
    doc = json.loads(raw["rows"])
    if doc.get("exceededTransferLimit"):
        raise ValueError("more outages than one answer holds")
    as_of, out = stamp(json.loads(raw["about"])["editingInfo"]["dataLastEditDate"]), []
    # a fault cannot start after the data was made; if one seems to, SCE has changed its clock and its times are left out until someone has looked
    sure = all(clock("SCE", f["attributes"]["StartDate"]) <= as_of for f in doc["features"] if f["attributes"]["UtilityCompany"] == "SCE" and f["attributes"]["OutageType"] == "Not Planned" and f["attributes"]["StartDate"])
    for f in doc["features"]:
        a, spot = f["attributes"], f.get("geometry") or {}
        if a["OutageStatus"] != "Active":
            continue
        if a["OutageType"] not in ("Planned", "Not Planned"):
            raise ValueError(f"unknown kind {a['OutageType']}")
        start, end = (clock(a["UtilityCompany"], a[k]) if sure or a["UtilityCompany"] != "SCE" else None for k in ("StartDate", "EstimatedRestoreDate"))
        number_of = a["IncidentId"].removeprefix(a["UtilityCompany"]).strip()
        out.append(outage("caloes", f"{a['UtilityCompany']}-{number_of}", a["OutageType"] == "Planned", (a["County"] or "").title() + " County", spot.get("x"), spot.get("y"), number(a["ImpactedCustomers"]), start, end))
    return as_of, out


def stamp(ms):
    return dt.datetime.fromtimestamp(ms / 1000, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def clock(company, ms):
    """PG&E's times are real UTC. SCE's are the clock in California written as if it were UTC. The others have not been seen, so their times are left out."""
    if ms is None or company not in ("PGE", "SCE"):
        return None
    return stamp(ms) if company == "PGE" else when(stamp(ms)[:-1], PACIFIC)


def tensio(raw, now):
    """(cuts now, planned cuts), by municipality only. num_ab is the customers still without power, num_ab_regained those who have it back; the times are UTC.
    A cause we do not know the word for is left out: it is free text, and could say where somebody lives."""
    out = {"now": [], "planned": []}
    for name, text in raw.items():
        doc, future = json.loads(text), name.endswith("planned")
        if "error" in doc or not isinstance(doc.get("features"), list) or doc.get("exceededTransferLimit"):
            raise ValueError(f"{name}: not a full list")
        for f in doc["features"]:
            a = f["attributes"]
            if a["type_txt"] not in ("Driftsforstyrrelse", "Utkobling"):
                raise ValueError("unknown kind")
            count, start, end = number(a["num_ab"]), a["starttime"] and stamp(a["starttime"]), a["timelimit"] and stamp(a["timelimit"])
            if not start:
                raise ValueError("a cut without a start")
            if not future and count is None and number(a["num_ab_regained"]):
                continue                # everybody has power again
            few = count is not None and count < FEW
            out["planned" if start > now else "now"].append({"kind": "fault" if a["type_txt"] == "Driftsforstyrrelse" else "planned", "municipality": municipality(a["municipal_txt"]), "customers": None if few else count, "few": few,
                                                             "start": start, "expectedEnd": end or None, "cause": CAUSES.get(str(a["reason_txt"] or "").strip().lower())})
    return in_order(out, now)


def in_order(out, now):
    order = lambda o: (o["start"], o["municipality"] or "", o["kind"], o["customers"] or 0, o["expectedEnd"] or "", o["cause"] or "")
    return sorted(out["now"], key=order), sorted((o for o in out["planned"] if not o["expectedEnd"] or o["expectedEnd"] > now), key=order)


def features(name, text):
    doc = json.loads(text)
    if "error" in doc or not isinstance(doc.get("features"), list) or doc.get("exceededTransferLimit"):
        raise ValueError(f"{name}: not a full list")
    return [f["attributes"] for f in doc["features"]]


def volue(raw, now):
    """Arva and Linja: as tensio(), from the same kind of system, but without a cause. Linja gives no end."""
    out = {"now": [], "planned": []}
    for name in ("now", "planned"):
        for a in features(name, raw[name]):
            if a["TYPE_TXT"] not in ("Driftsforstyrrelse", "Utkobling") or a["STATE_TXT"] not in ("Pågående", "Godkjent"):
                raise ValueError("unknown kind or state")
            if not a["STARTTIME"]:
                raise ValueError("a cut without a start")
            o = cut(a["TYPE_TXT"] == "Utkobling", a["MUNICIPAL_TXT"], number(a["NUM_AB"]), stamp(a["STARTTIME"]), a.get("TIMELIMIT") and stamp(a["TIMELIMIT"]))
            if name == "planned" and o["start"] <= now and (not o["expectedEnd"] or o["expectedEnd"] <= now or any((x["municipality"], x["start"]) == (o["municipality"], o["start"]) for x in out["now"])):
                continue                # should have begun: it is in the list of cuts now already, or is over, or nothing says when it ends
            out["planned" if o["start"] > now else "now"].append(o)
    return in_order(out, now)


def elvia(raw, now):
    """One row per substation. Rows with the same municipality, kind and times are one power cut, and their customers are added together."""
    cuts, rows = {}, features("all", raw["all"])
    if rows and dt.datetime.fromisoformat(now.replace("Z", "+00:00")) - dt.datetime.fromtimestamp(max(a["geoevent_receivedtime"] for a in rows) / 1000, UTC) > STALE:
        raise ValueError("the list has stopped")
    for a in rows:
        if a["avbruddstype"] not in ("Planned", "Unplanned") or a["statusavbrudd"] not in ("deenergized", "energized", "partiallyenergized", None, ""):
            raise ValueError("unknown kind or state")
        if not a["utkoblingstart"]:
            raise ValueError("a cut without a start")
        start, end = stamp(a["utkoblingstart"]), a["utkoblingslutt"] and stamp(a["utkoblingslutt"])
        if a["statusavbrudd"] == "energized" and start <= now:
            continue                    # the power is back
        cuts.setdefault((a["avbruddstype"] == "Planned", a["kommune"], start, end or None), []).append(number(a["antallkunder"]))
    out = {"now": [], "planned": []}
    for (planned, where, start, end), counts in cuts.items():
        out["planned" if start > now else "now"].append(cut(planned, where, None if None in counts else sum(counts), start, end))
    return in_order(out, now)


def cut(planned, where, count, start, end):
    few = count is not None and count < FEW
    return {"kind": "planned" if planned else "fault", "municipality": municipality(where), "customers": None if few else count, "few": few, "start": start, "expectedEnd": end or None, "cause": None}


def finland(raw, now):
    """(when the map was renewed, the municipalities with customers without power, the grid companies that did not answer the map)."""
    doc = json.loads(raw["summary"])
    as_of, companies = stamp(doc["timestamp"]), doc["companies"]
    if dt.datetime.fromisoformat(now.replace("Z", "+00:00")) - dt.datetime.fromisoformat(as_of.replace("Z", "+00:00")) > STALE:
        raise ValueError("the map has stopped")
    if len(companies) < 50 or not isinstance(doc["areas"], list):
        raise ValueError("not a full list")
    silent = [c for c in companies if c["working"] is not True]
    if sum(c["customers"] for c in silent) * 2 > sum(c["customers"] for c in companies):
        raise ValueError("most of the companies did not answer")
    areas = []
    for a in doc["areas"]:
        total, fault = int(a["total"]), int(a["fault"])
        if not 0 <= fault <= total:
            raise ValueError("more faults than cuts")
        if total:
            areas.append({"municipality": place(a["name"]), "customers": None if total < FEW else total, "few": total < FEW, "kind": "fault" if fault == total else "planned" if not fault else "both"})
    return as_of, sorted(areas, key=lambda a: (-(a["customers"] or 0), a["municipality"] or "")), sorted(company(c["name"]) for c in silent)


def company(text):
    return " ".join("".join(c for c in str(text) if c.isalnum() or c in " -&.,").split())[:60]


def municipality(text):
    """'INDRE FOSEN' -> 'Indre Fosen'. Only a name: letters, spaces and hyphens."""
    text = " ".join(str(text or "").split())
    if not text or not all(c.isalpha() or c in " -" for c in text) or len(text) > 40:
        return None
    return " ".join(w if w == "og" else w[:1].upper() + w[1:] for w in text.lower().split(" "))


def eredes(raw, now):
    """(the day the list was made, planned cuts by municipality). Many rows are the same cut in several streets, so they become one. A list that is empty or old says nothing."""
    rows = json.loads(raw["planned"])
    if not isinstance(rows, list) or not rows:
        raise ValueError("no list")
    made, seen = max(r["updatedatetime"] for r in rows)[:10], dt.datetime.fromisoformat(now.replace("Z", "+00:00"))
    if seen - dt.datetime.fromisoformat(made).replace(tzinfo=LISBON) > OLD_LIST:
        raise ValueError("the list is old")
    cuts = set()
    for r in rows:
        if r["interrupcao_programada"] != 1:
            raise ValueError("unknown kind")
        start, end = when(r["startdatetime"], LISBON), when(r["enddatetime"], LISBON)
        if not start or not end or end <= start:
            raise ValueError("a planned cut without a start or an end")
        if end > now:
            cuts.add((start[:17] + "00Z", place(r["municipality"]) or "", end[:17] + "00Z"))
    return made, [{"municipality": m or None, "start": s, "expectedEnd": e} for s, m, e in sorted(cuts)]


def place(text):
    """A municipality as E-REDES writes it. Only a name: letters, spaces, hyphens and apostrophes."""
    text = " ".join(str(text or "").split())
    return text if text and len(text) <= 40 and all(c.isalpha() or c in " -'" for c in text) else None


READ = {"ukpn": ukpn, "npg": npg, "nged": nged, "ssen": ssen, "caloes": caloes}


# ---------------------------------------------------------------------------------------------------------------- the file

def fetch(url):
    for wait in (5, None):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=30) as r:
                return r.read().decode("utf-8")
        except OSError as e:
            if wait is None or 400 <= getattr(e, "code", 500) < 500:
                raise
            time.sleep(wait)


def collect(answers, now):
    """answers(source id) -> {name: text}. Returns the file."""
    sources, outages, seen, off = [], [], now.strftime("%Y-%m-%dT%H:%M:%SZ"), []
    for ident, s in SOURCES.items():
        if not s.get("on", True):
            off.append({"name": s["name"], "country": s.get("country", "GB"), "area": s["area"], "why": s.get("why", "Switched off.")})
            continue
        status, as_of, found = "ok", None, []
        try:
            as_of, found = READ[ident](answers(ident))
            age = now - dt.datetime.fromisoformat(as_of.replace("Z", "+00:00"))
            if age > STALE:
                status, found = "stopped", []
            if len({o["id"] for o in found}) != len(found) or any(not o["start"] for o in found if s.get("country", "GB") == "GB"):
                raise ValueError("the same outage twice, or one without a start")
        except Exception as e:          # one company's fault must not cost the others their outages
            print(f"{s['name']}: {type(e).__name__}: {e}"[:300])
            status, found = "failed", []
        sources.append({"id": ident, "name": s["name"], "country": s.get("country", "GB"), "area": s["area"], "url": s["url"], "licence": s["licence"], "credit": s["credit"], "status": status, "asOf": as_of})
        outages += [o for o in found if not (o["kind"] == "planned" and o["start"] and o["start"] > seen)]       # announced, but not off yet
    return {"schemaVersion": 1, "generatedAt": seen, "goodUntil": (now + GOOD).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "note": "Outages the grid companies publish. An area whose source is not ok, or that is in notRead, is not known; it does not mean that there are no outages. Nothing here is true after goodUntil.",
            "sources": sources, "norway": norway(answers, seen), "norwayMore": [more(n, answers, seen) for n in NORWAY_MORE], **({"finland": finland_part(answers, seen)} if FINLAND_ON else {}), "portugal": portugal(answers, seen), "notRead": NOT_READ + off, "outages": sorted(outages, key=lambda o: o["id"])}


def norway(answers, seen):
    part = {k: NORWAY[k] for k in ("id", "name", "area", "url", "licence", "credit")}
    try:
        now, planned = tensio(answers("tensio"), seen)
        return {**part, "status": "ok", "readAt": seen, "now": now, "planned": planned}
    except Exception as e:              # as above; no row is ever printed
        print(f"Tensio: {type(e).__name__}" + (f" {e.code}" if hasattr(e, "code") else ""))
        return {**part, "status": "failed", "readAt": None, "now": [], "planned": []}


def more(n, answers, seen):
    part = {k: n[k] for k in ("id", "name", "area", "url", "licence", "credit")}
    try:
        now, planned = (elvia if n["id"] == "elvia" else volue)(answers(n["id"]), seen)
        return {**part, "status": "ok", "readAt": seen, "now": now, "planned": planned}
    except Exception as e:              # as above
        print(f"{n['name']}: {type(e).__name__}" + (f" {e.code}" if hasattr(e, "code") else ""))
        return {**part, "status": "failed", "readAt": None, "now": [], "planned": []}


def finland_part(answers, seen):
    part = {k: FINLAND[k] for k in ("id", "name", "area", "url", "licence", "credit")}
    try:
        as_of, areas, silent = finland(answers("finland"), seen)
        return {**part, "status": "ok", "readAt": seen, "asOf": as_of, "areas": areas, "notAnswering": silent}
    except Exception as e:              # as above
        print(f"Finland: {type(e).__name__}" + (f" {e.code}" if hasattr(e, "code") else ""))
        return {**part, "status": "failed", "readAt": None, "asOf": None, "areas": [], "notAnswering": []}


def portugal(answers, seen):
    part = {k: PORTUGAL[k] for k in ("id", "name", "area", "url", "licence", "credit")}
    try:
        made, planned = eredes(answers("e-redes"), seen)
        return {**part, "status": "ok", "readAt": seen, "asOf": made, "planned": planned}
    except Exception as e:              # as above
        print(f"E-REDES: {type(e).__name__}" + (f" {e.code}" if hasattr(e, "code") else ""))
        return {**part, "status": "failed", "readAt": None, "asOf": None, "planned": []}


FULL = re.compile("[A-Z]{1,2}[0-9][0-9A-Z]? *[0-9][A-Z]{2}")
TIME = re.compile("20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")


def validate(doc):
    """Stops the build of the site when the file breaks the agreed format or the privacy rules."""
    def need(ok, what):
        if not ok:
            raise ValueError(f"Outages: {what}")
    need(doc["schemaVersion"] == 1 and TIME.fullmatch(doc["generatedAt"]) and TIME.fullmatch(doc["goodUntil"]), "header")
    made, until = (dt.datetime.fromisoformat(doc[k].replace("Z", "+00:00")) for k in ("generatedAt", "goodUntil"))
    need(made < until <= made + GOOD, "goodUntil is what makes an old file worthless, so it is never more than an hour away")
    others = doc.get("norwayMore", [])  # older files have no Norway, or only Tensio
    need([x["id"] for x in others] == [x["id"] for x in NORWAY_MORE][:len(others)], "the companies in Norway")
    for n in [x for x in [doc.get("norway"), *others] if x is not None]:
        need(set(n) == {"id", "name", "area", "url", "licence", "credit", "status", "readAt", "now", "planned"} and n["status"] in ("ok", "failed") and n["credit"] == "Source: " + n["name"], "Norway")
        need(bool(TIME.fullmatch(n["readAt"])) if n["status"] == "ok" else n["readAt"] is None and not n["now"] and not n["planned"], "Norway: nothing may be said without a reading")
        for o in n["now"] + n["planned"]:
            need(set(o) == {"kind", "municipality", "customers", "few", "start", "expectedEnd", "cause"}, "Norway: by municipality only, and nothing else")
            need(o["kind"] in ("fault", "planned") and (o["cause"] is None or o["cause"] in CAUSES.values()) and o["municipality"] == municipality(o["municipality"]), "Norway: kind, cause or municipality")
            need(o["customers"] is None if o["few"] else o["customers"] is None or o["customers"] >= FEW, "Norway: fewer than five is never a number")
            need(TIME.fullmatch(o["start"]) and (o["expectedEnd"] is None or TIME.fullmatch(o["expectedEnd"])), "Norway: times")
    f = doc.get("finland")
    if f is not None:                   # off, or an older file
        need(set(f) == {"id", "name", "area", "url", "licence", "credit", "status", "readAt", "asOf", "areas", "notAnswering"} and f["status"] in ("ok", "failed") and f["credit"] == FINLAND["credit"], "Finland")
        need(bool(TIME.fullmatch(f["readAt"]) and TIME.fullmatch(f["asOf"])) if f["status"] == "ok" else f["readAt"] is None and f["asOf"] is None and not f["areas"], "Finland: nothing may be said without a reading")
        for o in f["areas"]:
            need(set(o) == {"municipality", "customers", "few", "kind"} and o["municipality"] == place(o["municipality"]) and o["kind"] in ("fault", "planned", "both"), "Finland: by municipality only, and nothing else")
            need(o["customers"] is None if o["few"] else isinstance(o["customers"], int) and o["customers"] >= FEW, "Finland: fewer than five is never a number")
    p = doc.get("portugal")
    if p is not None:                   # older files have no Portugal
        need(set(p) == {"id", "name", "area", "url", "licence", "credit", "status", "readAt", "asOf", "planned"} and p["status"] in ("ok", "failed") and p["credit"] == PORTUGAL["credit"], "Portugal")
        need(bool(TIME.fullmatch(p["readAt"]) and re.fullmatch("20[0-9]{2}-[0-9]{2}-[0-9]{2}", p["asOf"])) if p["status"] == "ok" else p["readAt"] is None and p["asOf"] is None and not p["planned"], "Portugal: nothing may be said without a reading")
        for o in p["planned"]:
            need(set(o) == {"municipality", "start", "expectedEnd"} and o["municipality"] == place(o["municipality"]), "Portugal: by municipality only, and nothing else")
            need(TIME.fullmatch(o["start"]) and TIME.fullmatch(o["expectedEnd"]) and o["start"] < o["expectedEnd"], "Portugal: times")
    status = {s["id"]: s["status"] for s in doc["sources"]}
    need(len(status) == len(doc["sources"]) and set(status.values()) <= {"ok", "failed", "stopped"}, "sources")
    need(all(s["name"] and s["area"] and s["credit"] and s["licence"] and s["url"].startswith("https://") for s in doc["sources"]), "a source without a credit")
    need(len({o["id"] for o in doc["outages"]}) == len(doc["outages"]), "the same id twice")
    for o in doc["outages"]:
        need(status.get(o["source"]) == "ok", f"{o['id']} from a source that is not ok")
        need(o["kind"] in ("fault", "planned") and o["precision"] in ("point", "postcode district", "region"), f"{o['id']}: kind or precision")
        need(o["customers"] is None or o["customers"] > 0, f"{o['id']}: zero customers")
        need((o["start"] is None or TIME.fullmatch(o["start"])) and (o["expectedEnd"] is None or TIME.fullmatch(o["expectedEnd"])), f"{o['id']}: times")
        need(not FULL.search(o["place"]), f"{o['id']}: a full postcode")
        need((o["lon"] is None) == (o["lat"] is None), f"{o['id']}: half a place")
        need(o["lon"] is None or all(round(o[k], 1 if (o["customers"] or FEW) < FEW else 2) == o[k] for k in ("lon", "lat")), f"{o['id']}: too exact a place")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", required=True)
    p.add_argument("--save", help="keep the raw answers in this folder")
    p.add_argument("--from", dest="saved", help="read the raw answers from this folder instead of asking")
    a = p.parse_args()

    def answers(ident):
        got = {}
        for name, url in {"tensio": NORWAY, "e-redes": PORTUGAL, "finland": FINLAND, **{n["id"]: n for n in NORWAY_MORE}, **SOURCES}[ident]["ask"].items():
            file = f"{ident}-{name}.txt"
            got[name] = (Path(a.saved) / file).read_text(encoding="utf-8") if a.saved else fetch(url)
            if a.save:
                Path(a.save).mkdir(parents=True, exist_ok=True)
                (Path(a.save) / file).write_text(got[name], encoding="utf-8", newline="")
        return got

    doc = collect(answers, dt.datetime.now(UTC))
    validate(doc)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    for s in doc["sources"]:
        mine = [o for o in doc["outages"] if o["source"] == s["id"]]
        print(f"{s['name']}: {s['status']}, data from {s['asOf']}, {len(mine)} outages, {sum(o['customers'] or 0 for o in mine)} customers counted, {sum(o['customers'] is None for o in mine)} without a number")
    for n in [doc["norway"], *doc["norwayMore"]]:
        print(f"{n['name']}: {n['status']}, {len(n['now'])} cuts now, {len(n['planned'])} planned")
    if "finland" in doc:
        print(f"Finland: {doc['finland']['status']}, data from {doc['finland']['asOf']}, {len(doc['finland']['areas'])} municipalities, {len(doc['finland']['notAnswering'])} companies did not answer")
    print(f"E-REDES: {doc['portugal']['status']}, list from {doc['portugal']['asOf']}, {len(doc['portugal']['planned'])} planned")
    # the file is right even when a source failed: it says so. Only when nothing could be read does the run count as failed
    return 0 if any(s["status"] == "ok" for s in doc["sources"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
