"""Planned power projects outside Norway, for the map on near.html -> data/planned-gb-v1.json, planned-us-v1.json
and planned-sea-v1.json. One small file per area, so a visitor loads only what they look at.

  python scripts/planned_other_countries.py gb us          # from the registers already in data/
  python scripts/planned_other_countries.py sea            # reads EMODnet (wind at sea)

Great Britain: DESNZ REPD. United States: EIA-860M, the "Planned" sheet. Sea: EMODnet Human Activities.
Places are the registers' own. A project without a place, or with a status that does not say where it stands, is
left out and counted. A missing size stays missing, never zero. Nothing here says that a project will be built.
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from world_data_centres import fetch

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
FIELDS = ["lon", "lat", "name", "kind", "megawatts", "step", "date"]
STEPS = {"early": "Planned, no permission yet", "applied": "Applied for", "granted": "Permission given",
         "building": "Being built", "built": "Built, not yet in use"}
GB_STEPS = {"Application Submitted": "applied", "Awaiting Construction": "granted", "Under Construction": "building"}
US_STEPS = {"P": "early", "L": "applied", "T": "granted", "U": "building", "V": "building", "TS": "built"}
SEA_STEPS = {"Planned": "early", "Approved": "granted", "Construction": "building"}
SEA_DONE = {"Production", "Dismantled", "Test site"}
SEA = ("https://ows.emodnet-humanactivities.eu/wfs?service=WFS&version=2.0.0&request=GetFeature"
       "&typeNames=emodnet:windfarmspoly&outputFormat=application/json")
SEA_PAGE = "https://emodnet.ec.europa.eu/en/human-activities"
ORDER = list(STEPS)
KINDS = (("batter", "battery"), ("hydrogen", "hydrogen"), ("pumped", "pumped storage"), ("wind offshore", "wind at sea"),
         ("offshore wind", "wind at sea"), ("wind", "wind"), ("solar", "solar"), ("nuclear", "nuclear"), ("geotherm", "geothermal"),
         ("tidal", "tide and waves"), ("wave", "tide and waves"), ("hydro", "water"), ("natural gas", "gas"),
         ("compressed air", "other storage"), ("flywheel", "other storage"), ("liquid air", "other storage"),
         ("biomass", "biomass and waste"), ("waste", "biomass and waste"), ("wood", "biomass and waste"),
         ("landfill", "biomass and waste"), ("digestion", "biomass and waste"), ("sewage", "biomass and waste"),
         ("conversion technologies", "biomass and waste"), ("hot dry rocks", "geothermal"),
         ("petroleum", "oil"), ("coal", "coal"))


def size(v) -> float | None:
    """Megawatts above zero, else missing: the registers write 0 when they do not know."""
    if not isinstance(v, (int, float)) or isinstance(v, bool) or v <= 0:
        return None
    return round(float(v), 1 if v >= 1 else 3) or None


def good(p) -> bool:
    return (isinstance(p, (list, tuple)) and len(p) == 2 and all(isinstance(x, (int, float)) for x in p)
            and -180 <= p[0] <= 180 and -90 <= p[1] <= 90 and tuple(p) != (0, 0))


def kind_of(text: str) -> str:
    return next((kind for word, kind in KINDS if word in text.lower()), "other")


def pack(meta: dict, rows: list[list], left: Counter) -> dict:
    rows.sort(key=lambda r: (r[1], r[0], r[2], r[3], ORDER.index(r[5]), r[6] or "", r[4] or 0))
    return {"schemaVersion": 1, **meta, "steps": STEPS, "count": len(rows),
            "byStep": {s: n for s in ORDER if (n := sum(r[5] == s for r in rows))},
            "withoutSize": sum(r[4] is None for r in rows), "leftOut": dict(sorted(left.items())), "rowFields": FIELDS, "rows": rows}


def gb(doc: dict) -> dict:
    rows, left = [], Counter()
    for r in doc["rows"]:
        step = GB_STEPS.get(r["status_short"])
        if not step:
            left[r["status_short"]] += 1
        elif not good(r["geometry"]):
            left["No usable place"] += 1
        else:
            rows.append([round(r["geometry"][0], 4), round(r["geometry"][1], 4), r["name"].strip(), kind_of(r["technology"]),
                         size(r["reported_mw"]), step, r["updated"]])
    return pack({"area": "Great Britain", "source": doc["source"], "sourceName": "DESNZ, Renewable Energy Planning Database",
                 "release": doc["release"], "published": doc["published"], "license": doc["license"], "attribution": doc["attribution"],
                 "dateMeans": "when the register last changed this project",
                 "note": "Renewable power and storage only; no power lines and not Northern Ireland. A project can have permission "
                         "for years without being built, and the register may not say that it was dropped."}, rows, left)


def us(doc: dict) -> dict:
    """The source has one row per generator. Units of one plant, kind and step become one project; sizes are added."""
    group, left = {}, Counter()
    for r in doc["rows"]:
        if r["inventory"] != "planned":
            continue
        m = re.match(r"\((\w+)\)", r["status"] or "")
        step = US_STEPS.get(m[1]) if m else None
        if not step or not good(r["coordinates"]):
            left["No usable place" if step else "Status not known"] += 1
            continue
        g = group.setdefault((r["plant_id"], kind_of(r["technology"]), step),
                             {"at": r["coordinates"], "name": r["plant"].strip(), "mw": [], "date": []})
        g["mw"].append(size(r["nameplate_mw"]))
        if r["date"]:
            g["date"].append(r["date"])
    rows = [[round(g["at"][0], 4), round(g["at"][1], 4), g["name"], kind, None if None in g["mw"] else round(sum(g["mw"]), 1), step,
             min(g["date"], default=None)] for (_, kind, step), g in group.items()]
    return pack({"area": "United States", "source": doc["source"], "sourceName": "EIA, Preliminary Monthly Electric Generator Inventory",
                 "release": doc["release"], "published": doc["published"], "license": doc["rights"], "attribution": doc["attribution"],
                 "dateMeans": "first month the owner expects to run it, as told to EIA",
                 "note": "Plants of 1 MW or more. Units of one plant, kind and step are added together. No power lines."}, rows, left)


def ring_middle(r: list) -> tuple[float, list[float]]:
    a = x = y = 0.0
    ox, oy = r[0]
    for (x1, y1), (x2, y2) in zip(r, r[1:]):
        c = (x1 - ox) * (y2 - oy) - (x2 - ox) * (y1 - oy)
        a, x, y = a + c, x + (x1 + x2 - 2 * ox) * c, y + (y1 + y2 - 2 * oy) * c
    return abs(a / 2), [ox + x / (3 * a), oy + y / (3 * a)] if a else [ox, oy]


def middle(geometry: dict) -> list[float]:
    """Centre of the largest ring of an area. It marks the area on a map; it is not a turbine."""
    polys = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    return max(ring_middle([p[:2] for p in poly[0]]) for poly in polys)[1]


def sea(doc: dict, now: str) -> dict:
    rows, left = [], Counter()
    for f in doc["features"]:
        p = f["properties"]
        step = SEA_STEPS.get(p["status"])
        if not step and p["status"] not in SEA_DONE:
            raise ValueError("New status at EMODnet: " + str(p["status"]))
        if not step:
            left[p["status"]] += 1
        elif p["country"] in ("United Kingdom", "Norway"):
            left["On the way in British or Norwegian waters: use the national register"] += 1
        elif not f.get("geometry"):
            left["No usable place"] += 1
        else:
            at = middle(f["geometry"])
            rows.append([round(at[0], 3), round(at[1], 3), (p["name"] or "").strip(), "wind at sea", size(p["power_mw"]), step,
                         str(p["updateyear"]) if p["updateyear"] else None, p["country"]])
    d = pack({"area": "Seas around Europe", "source": SEA_PAGE, "sourceName": "EMODnet Human Activities, wind farms", "retrieved": now,
              "license": "https://creativecommons.org/licenses/by/4.0/", "attribution": "EMODnet Human Activities (CC BY 4.0)",
              "dateMeans": "year the source last updated this area; missing when it does not say",
              "note": "The point is the middle of the planned area, worked out by us. 'Planned' can be an early idea."}, rows, left)
    d["rowFields"] = FIELDS + ["country"]
    return d


def write(name: str, d: dict, least: int) -> None:
    if d["count"] < least:
        raise SystemExit(f"{name}: only {d['count']} rows, expected at least {least}. The published file is kept.")
    head = json.dumps({k: v for k, v in d.items() if k != "rows"}, ensure_ascii=False, indent=1)[:-2]
    rows = ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in d["rows"])
    (DATA / name).write_text(head + ',\n "rows": [\n' + rows + "\n]}\n", encoding="utf-8", newline="\n")
    print(name, d["count"], d["byStep"], "left out", d["leftOut"])


def main(which: list[str]) -> None:
    def load(n):
        return json.loads((DATA / n).read_text(encoding="utf-8"))
    if "gb" in which:
        write("planned-gb-v1.json", gb(load("uk-repd-projects-v1.json")), 3000)
    if "us" in which:
        write("planned-us-v1.json", us(load("eia860m-generators-v1.json")), 800)
    if "sea" in which:
        write("planned-sea-v1.json", sea(fetch(SEA), datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")), 100)


if __name__ == "__main__":
    main(sys.argv[1:] or ["gb", "us", "sea"])
