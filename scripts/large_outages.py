"""Large power plant and main power line outages in Europe, from the shared Stockwatch ENTSO-E file.

No key and no request to ENTSO-E here: Stockwatch's hourly job collects data/entsoe-outages-v1.json, this turns it
into data/outages-large-v1.json. The owner chose line outages only on 23 Dec 2026, because plant outages are not on
ENTSO-E's open list: open_only() drops them. The plant part below stays tested for the day that changes.
Plant units are matched to our own plant file (Global Energy Monitor, 250 MW or more) only when the match is certain;
otherwise plantRef, lon and lat stay null. A zone that covers two countries (DE-LU, IE-SEM) gives no country unless
the plant itself is matched.

"coverage" says what could be read, so an empty area is never taken for one without outages:
  ok         read in the last collection round
  old        the last request failed; rows from readAt are kept
  not read   no answer yet: nothing is known, whether or not a row is listed
  no source  never requested
"unplaced" counts the units out of service that have no certain match and so no place on a map, closed ones left out.
"""
import json
import math
import re
import unicodedata
from datetime import datetime, timedelta
from pathlib import Path

URL = "https://stocks.nordl.dev/data/entsoe-outages-v1.json"
NAME = "outages-large-v1.json"
PLANTS = "europe-large-plants-v1.json"
FIELDS = ("id", "source", "what", "name", "fuel", "country", "zone", "mwOut", "mwTotal", "kind", "start", "end",
          "updated", "plantRef", "lon", "lat")
SOURCES = {"entsoe-lines", "entsoe-plants"}
KINDS = ("fault", "planned", "closed or long-term")
# Closed units are reported as outages without a real end (2099); a stop this long is not a normal one.
LONG_TERM = timedelta(days=5 * 365.25)
STATUS = ("ok", "old", "not read", "no source")
# European countries the shared collector never asks for. Great Britain, Moldova and Turkey: outside ENTSO-E's list.
NOT_ASKED = ("BY", "CY", "GB", "IS", "MD", "MT", "TR", "UA", "XK")
# ENTSO-E production type -> the fuel group of our plant file. A type without a group is never matched.
GROUP = {"Nuclear": "nuclear", "Gas": "gas", "Coal-derived gas": "gas", "Hard coal": "coal", "Lignite": "coal",
         "Oil": "oil", "Biomass": "biomass", "Solar": "solar", "Hydro pumped storage": "hydro",
         "Hydro run-of-river": "hydro", "Hydro reservoir": "hydro", "Wind offshore": "windOffshore",
         "Wind onshore": "windOnshore"}
# Words that say what a thing is, not which one it is.
GENERIC = set("NUCLEAR POWER PLANT STATION HYDROELECTRIC HYDRO THERMAL PUMPED STORAGE WIND OFFSHORE ONSHORE FARM SOLAR "
              "THE DE DU LA LE CENTRAL CENTRALE KRAFTWERK KERNKRAFTWERK KKW KW HKW PSW TE CCGT GUD".split())


def words(name):
    text = unicodedata.normalize("NFKD", str(name or "").replace("ø", "o").replace("Ø", "O").replace("ł", "l")
                                 .replace("Ł", "L").replace("ß", "ss").replace("æ", "ae").replace("Æ", "AE"))
    text = "".join(c for c in text if not unicodedata.combining(c)).upper()
    return [w for w in re.findall("[A-Z0-9]+", text) if w not in GENERIC]


def countries(zone):
    return {"DE-LU": {"DE", "LU"}, "IE-SEM": {"IE", "GB"}}.get(zone, {re.sub("[0-9]+$", "", zone)})


def index(plants):
    """(country, fuel group, name words) -> plant, keeping only names that point to exactly one plant."""
    found = {}
    for pid, name, country, group, mw, lon, lat, _ in plants["rows"]:
        key = (country, group, " ".join(words(name)))
        if key[2]:
            found.setdefault(key, []).append({"id": pid, "country": country, "mw": mw, "lon": lon, "lat": lat})
    return {k: v[0] for k, v in found.items() if len(v) == 1}


def match(row, plants):
    """The plant whose whole name equals the reported plant or unit name (unit number aside), else None."""
    group = GROUP.get(row.get("fuel"))
    hits = {}
    for name in (row.get("plant"), row.get("unit")):
        w = words(name)
        forms = {" ".join(w)}
        while len(w) > 1 and re.fullmatch("[0-9]{1,2}|[A-Z]|[IVX]+|[A-Z]{1,2}[0-9]{1,2}|G|GR|TG|UNIT|BLOCK|BLOK", w[-1]):
            w = w[:-1]
            forms.add(" ".join(w))
        for form in forms:
            for country in countries(row["zone"]):
                p = plants.get((country, group, form))
                # A unit cannot be larger than its plant: then the same name means something else.
                if p and row["mwTotal"] <= p["mw"] * 1.1:
                    hits[p["id"]] = p
    return next(iter(hits.values())) if len(hits) == 1 else None


def when(v):
    return datetime.fromisoformat(v.replace("Z", "+00:00"))


def state(query):
    """(status, readAt) of one ENTSO-E query as Stockwatch reports it."""
    if query.get("status") != "ok" or not query.get("fetchedAt"):
        return "not read", None
    kept = query.get("carried") and query.get("lastAttempt") != "fresh"
    return "old" if kept else "ok", query["fetchedAt"]


def coverage(queries):
    zones = {q["key"]: state(q) for q in queries if q["what"] == "plant"}
    borders = {}
    for q in queries:
        if q["what"] == "line":
            borders.setdefault(tuple(sorted(q["key"].split(">"))), []).append(state(q))
    known = {z for b in borders for z in b} | set(zones)
    plants = [{"zone": z, "status": s, "readAt": t}
              for z, (s, t) in sorted({**{z: ("no source", None) for z in known | set(NOT_ASKED)}, **zones}.items())]
    lines = []
    for (a, b), found in sorted(borders.items()):
        # Both directions are asked and a message can sit under either: the border is as good as the worse one.
        status = max((s for s, _ in found), key=STATUS.index) if len(found) == 2 else "not read"
        lines.append({"from": a, "to": b, "status": status,
                      "readAt": None if status == "not read" else min(t for _, t in found)})
    return {"plants": plants, "lines": lines,
            "linesNoSource": "Lines inside a country, borders with countries marked no source, and every border not "
                             "listed here are never requested."}


def unplaced(pairs):
    """Units without a place per country; per zone where the zone covers two countries."""
    units = {}
    for reported, row in pairs:
        if row["what"] == "plant" and row["plantRef"] is None and row["kind"] != KINDS[2]:
            key = (row["country"], None if row["country"] else row["zone"])
            units.setdefault(key, set()).add(reported["unitEic"] or reported["unit"] or reported["plant"] or row["id"])
    return [{"country": c, "zone": z, "units": len(u)} for (c, z), u in sorted(units.items(), key=lambda x: x[0][0] or x[0][1])]


def open_only(shared):
    """Only sources with an open licence, as the owner chose on 23 Dec 2026: line outages, no plant outages."""
    ids = {s["id"] for s in shared.get("sources", []) if s.get("openLicence") is True}
    if not ids:
        raise ValueError("No openly licensed outage source")
    return {**shared, "sources": [s for s in shared["sources"] if s["id"] in ids],
            "outages": [r for r in shared["outages"] if r["source"] in ids],
            "queries": [q for q in shared["queries"] if f"entsoe-{q['what']}s" in ids]}


def project(shared, plants):
    if shared.get("schemaVersion") != 1 or shared.get("source") != "ENTSO-E Transparency Platform":
        raise ValueError("Unexpected outage file")
    known, out = index(plants), []
    for r in shared["outages"]:
        row = {k: None for k in FIELDS}
        row.update({k: r[k] for k in ("id", "source", "what", "kind", "start", "end", "updated")})
        if r["what"] == "plant":
            p = match(r, known)
            home = countries(r["zone"])
            row.update(name=r["unit"] or r["plant"] or None, fuel=r["fuel"], zone=r["zone"], mwOut=r["mwOut"],
                       mwTotal=r["mwTotal"], country=p["country"] if p else next(iter(home)) if len(home) == 1 else None)
            if p:
                row.update(plantRef=p["id"], lon=p["lon"], lat=p["lat"])
        else:
            row.update(name="; ".join(a["name"] or a["eic"] for a in r["assets"]) or None, zone=r["from"] + ">" + r["to"])
        if row["end"] and when(row["end"]) - when(row["start"]) > LONG_TERM:
            row["kind"] = "closed or long-term"
        out.append(row)
    keep = ("id", "name", "url", "licence", "credit", "asOf", "openLicence")
    return validate({"schemaVersion": 1, "generatedAt": shared["generated"],
                     "sources": [{k: s[k] for k in keep} for s in shared["sources"]],
                     "coverage": coverage(shared["queries"]), "unplaced": unplaced(zip(shared["outages"], out)),
                     "outages": out})


def validate(d):
    if d.get("schemaVersion") != 1 or when(d["generatedAt"]).tzinfo is None:
        raise ValueError("Outage file shape")
    ids = {s["id"] for s in d["sources"]}
    if not ids or not ids <= SOURCES or any(not s["credit"] or not s["licence"] or
                                            s["url"] != "https://transparency.entsoe.eu/" for s in d["sources"]):
        raise ValueError("Outage source or attribution")
    read = {}
    for r in d["coverage"]["plants"] + d["coverage"]["lines"]:
        if r["status"] not in STATUS or (r["readAt"] is None) != (r["status"] in ("not read", "no source")):
            raise ValueError("Outage coverage")
        read[r.get("zone") or tuple(sorted((r["from"], r["to"])))] = r["status"]
    if any(u["units"] < 1 or not (u["country"] or u["zone"]) for u in d["unplaced"]):
        raise ValueError("Outage unplaced count")
    seen = set()
    for r in d["outages"]:
        if set(r) != set(FIELDS) or r["id"] in seen or r["source"] not in ids or r["source"] != f"entsoe-{r['what']}s":
            raise ValueError("Outage row")
        seen.add(r["id"])
        if (r["zone"] if r["what"] == "plant" else tuple(sorted(r["zone"].split(">")))) not in read:
            raise ValueError("Outage outside the coverage list")
        if r["kind"] not in KINDS or (r["end"] and when(r["start"]) >= when(r["end"])):
            raise ValueError("Outage kind or time")
        for k in ("mwOut", "mwTotal", "lon", "lat"):
            v = r[k]
            if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v)):
                raise ValueError("Outage number")
        if (r["plantRef"] is None) != (r["lon"] is None):
            raise ValueError("Outage place without a matched plant")
    return d


def refresh(folder, get_json):
    """Write a newer file only; the last good one stays if the shared file is missing, old or wrong."""
    path = Path(folder) / NAME
    d = project(open_only(get_json(URL, timeout=25)), json.loads((Path(folder) / PLANTS).read_text(encoding="utf-8")))
    if path.exists() and json.loads(path.read_text(encoding="utf-8")).get("generatedAt", "") >= d["generatedAt"]:
        return
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)
