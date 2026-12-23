"""Large power plant and main power line outages in Europe, from the shared Stockwatch ENTSO-E file.

No key and no request to ENTSO-E here: Stockwatch's hourly job collects data/entsoe-outages-v1.json, this turns it
into data/outages-large-v1.json. Plant units are matched to our own plant file (Global Energy Monitor, 250 MW or
more) only when the match is certain; otherwise plantRef, lon and lat stay null. A zone that covers two countries
(DE-LU, IE-SEM) gives no country unless the plant itself is matched.
"""
import json
import math
import re
import unicodedata
from datetime import datetime
from pathlib import Path

URL = "https://stocks.nordl.dev/data/entsoe-outages-v1.json"
NAME = "outages-large-v1.json"
PLANTS = "europe-large-plants-v1.json"
FIELDS = ("id", "source", "what", "name", "fuel", "country", "zone", "mwOut", "mwTotal", "kind", "start", "end",
          "updated", "plantRef", "lon", "lat")
SOURCES = {"entsoe-lines", "entsoe-plants"}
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
        out.append(row)
    keep = ("id", "name", "url", "licence", "credit", "asOf", "openLicence")
    return validate({"schemaVersion": 1, "generatedAt": shared["generated"],
                     "sources": [{k: s[k] for k in keep} for s in shared["sources"]], "outages": out})


def validate(d):
    def when(v):
        return datetime.fromisoformat(v.replace("Z", "+00:00"))
    if d.get("schemaVersion") != 1 or when(d["generatedAt"]).tzinfo is None:
        raise ValueError("Outage file shape")
    ids = {s["id"] for s in d["sources"]}
    if not ids or not ids <= SOURCES or any(not s["credit"] or not s["licence"] or
                                            s["url"] != "https://transparency.entsoe.eu/" for s in d["sources"]):
        raise ValueError("Outage source or attribution")
    seen = set()
    for r in d["outages"]:
        if set(r) != set(FIELDS) or r["id"] in seen or r["source"] not in ids or r["source"] != f"entsoe-{r['what']}s":
            raise ValueError("Outage row")
        seen.add(r["id"])
        if r["kind"] not in ("fault", "planned") or (r["end"] and when(r["start"]) >= when(r["end"])):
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
    d = project(get_json(URL, timeout=25), json.loads((Path(folder) / PLANTS).read_text(encoding="utf-8")))
    if path.exists() and json.loads(path.read_text(encoding="utf-8")).get("generatedAt", "") >= d["generatedAt"]:
        return
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    tmp.replace(path)
