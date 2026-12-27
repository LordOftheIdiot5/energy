"""ENTSO-E as the backup for Energy-Charts in the Europe grid layer: generation by type and demand per country.

Energy-Charts is the main source. Stockwatch already collects load (6.1.A) and generation per type (16.1.B&C)
from ENTSO-E; this module reads that one file and gives each country a row of the same shape
as europe_grid.project_power, so the page works out renewable share and CO2 with the same groups and the same factors
whichever source is used. A country is taken whole from ONE source: never demand from one and generation from the other.
Net import stays empty in these rows; the borders are in "flows" (see LINKS below).

COUNTRIES holds only countries whose hours were compared with Energy-Charts for 20-23 Dec 2026 and agree. Left out:
CH, NL, GR (different figures), IE (no demand), RS, ME, BG, EE (the newest hours arrive incomplete and are corrected
later), LU (no own area). They stay on Energy-Charts with their age shown.
"""
from __future__ import annotations

import json
import math
import statistics
import urllib.request
from datetime import datetime, timedelta, timezone

URL = "https://stocks.nordl.dev/data/entsoe-europe-v1.json"
PROVIDER = "ENTSO-E Transparency Platform"
SOURCE_URL = "https://transparency.entsoe.eu/"
ATTRIBUTION = "Source: ENTSO-E Transparency Platform"
MAX_BYTES = 4_000_000
HOURS = 36            # the source file holds 24; earlier hours are kept from our own last file, since countries start and end hours apart
TAKE_OVER_HOURS = 3   # the backup steps in when its newest hour is this much newer than Energy-Charts'
GIVE_BACK_HOURS = 1   # and steps out once Energy-Charts is no more than this behind: no jumping back and forth
KEEP_HOURS = 72       # the page shows nothing older either

COUNTRIES = {
    "AT": ["AT"], "BA": ["BA"], "BE": ["BE"], "CZ": ["CZ"], "DE": ["DE-LU"], "ES": ["ES"],
    "FI": ["FI"], "FR": ["FR"], "HR": ["HR"], "HU": ["HU"], "IT": ["IT"], "LT": ["LT"], "LV": ["LV"], "MK": ["MK"],
    "NO": ["NO1", "NO2", "NO3", "NO4", "NO5"], "PL": ["PL"], "PT": ["PT"], "RO": ["RO"],
    "SE": ["SE1", "SE2", "SE3", "SE4"], "SI": ["SI"], "SK": ["SK"],
}
AREA_NOTE = {"DE": "Germany and Luxembourg together"}

# Cross-border physical flows (12.1.G). Compared with Energy-Charts for 3,788 border hours, 20-23 Dec 2026: the same to
# within 60 MW in all but 21 of them, also where ENTSO-E gives one direction only (the other one is then zero), apart from
# Belgium-Germany, where Germany includes Luxembourg here. The differences: a lone zero (wrong in 3 of 4: not known),
# Montenegro's borders with Bosnia and Albania (left out), and a few hours in which the flow turned (up to 200 MW).
LINKS = {
    "AL-GR": ["GR>AL"], "AT-CH": ["CH>AT"], "AT-CZ": ["AT>CZ"], "AT-DE": ["DE-LU>AT"], "AT-HU": ["AT>HU"], "AT-IT": ["AT>IT"],
    "AT-SI": ["AT>SI"], "BA-HR": ["BA>HR"], "BA-RS": ["RS>BA"], "BE-DE": ["DE-LU>BE"], "BE-FR": ["FR>BE"], "BE-NL": ["NL>BE"],
    "BG-GR": ["BG>GR"], "BG-MK": ["BG>MK"], "BG-RO": ["RO>BG"], "BG-RS": ["RS>BG"], "CH-DE": ["DE-LU>CH"], "CH-FR": ["FR>CH"],
    "CH-IT": ["CH>IT"], "CZ-DE": ["DE-LU>CZ"], "CZ-PL": ["CZ>PL"], "CZ-SK": ["CZ>SK"], "DE-DK": ["DE-LU>DK1", "DE-LU>DK2"],
    "DE-FR": ["DE-LU>FR"], "DE-NL": ["DE-LU>NL"], "DE-NO": ["DE-LU>NO2"], "DE-PL": ["DE-LU>PL"], "DE-SE": ["DE-LU>SE4"],
    "DK-NL": ["NL>DK1"], "DK-NO": ["NO2>DK1"], "DK-SE": ["DK1>SE3", "DK2>SE4"], "EE-FI": ["EE>FI"], "EE-LV": ["LV>EE"],
    "ES-FR": ["FR>ES"], "ES-PT": ["ES>PT"], "FI-NO": ["FI>NO4"], "FI-SE": ["FI>SE1", "SE3>FI"], "FR-IT": ["FR>IT"],
    "GR-IT": ["IT>GR"], "GR-MK": ["MK>GR"], "HR-HU": ["HU>HR"], "HR-RS": ["RS>HR"], "HR-SI": ["SI>HR"], "HU-RO": ["HU>RO"],
    "HU-RS": ["HU>RS"], "HU-SI": ["HU>SI"], "HU-SK": ["HU>SK"], "IT-ME": ["IT>ME"], "IT-SI": ["IT>SI"], "LT-LV": ["LT>LV"],
    "LT-PL": ["PL>LT"], "LT-SE": ["LT>SE4"], "ME-RS": ["RS>ME"], "MK-RS": ["RS>MK"], "NL-NO": ["NL>NO2"],
    "NO-SE": ["SE3>NO1", "NO3>SE2", "NO4>SE1", "NO4>SE2"], "PL-SE": ["PL>SE4"], "PL-SK": ["PL>SK"], "RO-RS": ["RS>RO"],
}
# Borders that exist but are not in LINKS: with one of these the country's net import is not known. Finland-Russia is closed.
# Spain-Morocco is in neither source: Energy-Charts does not list it either.
UNSEEN = {"BA": ["ME"], "BE": ["GB"], "BG": ["TR"], "DK": ["GB"], "ES": ["MA"], "FR": ["GB"], "GR": ["TR"], "HU": ["UA"], "IT": ["MT"],
          "ME": ["AL", "BA", "XK"], "MK": ["XK"], "NL": ["GB"], "NO": ["GB"], "PL": ["UA"], "RO": ["MD", "UA"],
          "RS": ["XK"], "SK": ["UA"]}
BORDERS = {c: [(x.replace(c, "").strip("-"), x) for x in LINKS if c in x.split("-")]
           for c in sorted({c for x in LINKS for c in x.split("-")} - {"AL"})}
SETTLE = 4   # the newest hours arrive border by border: the hour shown is the one with most borders among the last four
# ENTSO-E production type -> the Nordl group Energy-Charts' series of the same type is in (europe_grid.GROUPS)
GROUP = {
    "B01": "biomass", "B02": "coal", "B03": "gas", "B04": "gas", "B05": "coal", "B06": "oil", "B07": "coal", "B08": "coal",
    "B09": "other", "B10": "hydro", "B11": "hydro", "B12": "hydro", "B13": "other", "B14": "nuclear", "B15": "other",
    "B16": "solar", "B17": "other", "B18": "windOffshore", "B19": "windOnshore", "B20": "other", "B25": "other",
}
STORAGE = {"B10", "B25"}   # reported only while they give power back
SMALL = 0.01               # a type under 1% of the area's generation may be missing; it is then named
DROP = 0.8                 # see _sudden_drop
MAJOR = 0.05               # a type over 5% must be there and not zero (solar and wind may be zero)


def _t(text) -> datetime:
    t = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    if t.utcoffset() is None:
        raise ValueError("timestamp without offset")
    return t.astimezone(timezone.utc)


def _iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def fetch() -> dict:
    """One request. Nothing is retried: the next run is half an hour away."""
    req = urllib.request.Request(URL, headers={"User-Agent": "Nordl Energy research (https://energy.nordl.dev/)"})
    with urllib.request.urlopen(req, timeout=25) as r:
        raw = r.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("response size")
    return json.loads(raw)


def _series(rows, end) -> dict:
    out = {}
    for t, v in rows or []:
        if type(v) not in (int, float) or not math.isfinite(v) or not -1000 <= v <= 300000:
            raise ValueError("value")
        if _t(t) + timedelta(hours=1) <= end:
            out[_iso(_t(t))] = float(v)
    return out


def area_hours(area: dict, end: datetime) -> tuple[dict, set]:
    """{hour: (load, {type: MW}, [small types missing])} for hours that are whole, and the types this area reports."""
    load = _series((area.get("load") or {}).get("hourly"), end)
    types = {p: s for p, x in ((area.get("generation") or {}).get("types") or {}).items()
             if (s := _series(x.get("hourly"), end))}
    if not load or not types or set(types) - set(GROUP):
        return {}, set(types)
    typical = sum(statistics.median(s.values()) for s in types.values())
    size = {p: max(s.values()) / typical if typical > 0 else 1 for p, s in types.items()}
    middle = {p: statistics.median(s.values()) / typical if typical > 0 else 1 for p, s in types.items()}
    half = 0.5 * statistics.median(load.values())
    hours = sorted(set(load) & set().union(*types.values()))
    out = {}
    for n, h in enumerate(hours):
        missing = [p for p in types if h not in types[p]]
        before = _iso(_t(h) - timedelta(hours=1))
        # storage that is silent in the newest hour but ran in the hour before may just not be reported yet
        unsure = [p for p in missing if size[p] >= SMALL and
                  (p not in STORAGE or (n == len(hours) - 1 and types[p].get(before, 0) > SMALL * typical))]
        dead = [p for p in types if p not in STORAGE and GROUP[p] not in ("solar", "windOnshore", "windOffshore")
                and middle[p] > MAJOR and types[p].get(h) == 0]
        if load[h] < half or unsure or dead:
            continue
        out[h] = (load[h], {p: types[p][h] for p in types if h in types[p]},
                  sorted(p for p in missing if p not in STORAGE))
    return out, set(types)


def _sudden_drop(rows: list, fields: list) -> bool:
    """The newest hour's demand, or its generation seen against demand, is far under the four hours before it: more
    likely figures that have not all arrived than a real fall."""
    load = fields.index("loadMw") + 1
    gen = [n + 1 for n, f in enumerate(fields) if f.endswith("Mw") and f not in ("loadMw", "netImportMw")]
    share = [sum(r[i] or 0 for i in gen) / r[load] if r[load] else 0 for r in rows[-5:]]
    demand = [r[load] for r in rows[-5:]]
    return any(x[-1] < DROP * statistics.median(x[:-1]) for x in (share, demand))


def project(doc: dict, code: str, groups: list, fields: list, now: datetime) -> dict | None:
    end = min(now, _t(doc["generated"]))
    parts = [area_hours((doc.get("areas") or {}).get(a) or {}, end) for a in COUNTRIES[code]]
    if any(not hours for hours, _ in parts):
        return None
    reported = {GROUP[p] for _, types in parts for p in types}
    rows, candidates, dropped = [], [], 0
    for h in sorted(set.intersection(*(set(hours) for hours, _ in parts))):
        mix = {g: 0.0 for g in groups if g in reported}
        for hours, _ in parts:
            for p, v in hours[h][1].items():
                mix[GROUP[p]] += v
        load = round(sum(hours[h][0] for hours, _ in parts), 1)
        mix = {g: round(v, 1) for g, v in mix.items()}
        rows.append([h] + [load if f == "loadMw" else mix.get(f[:-2]) if f.endswith("Mw") else None for f in fields])
        candidates.append({"timeUtc": h, "loadMw": load, "netImportMw": None, "renewableShareOfLoadPct": None, "mixMw": mix,
                  "missingSeries": sorted({p for hours, _ in parts for p in hours[h][2]})})
    while len(rows) > 4 and dropped < 2 and _sudden_drop(rows, fields):   # wait up to two hours for the rest
        rows.pop()
        candidates.pop()
        dropped += 1
    if not candidates:
        return None
    latest = candidates[-1]
    out = {"source": "ENTSO-E", "fetchedAt": _iso(_t(doc["generated"])), "intervalMinutes": 60,
           "groupsReported": [g for g in groups if g in reported], "latest": latest, "hourly": rows[-HOURS:]}
    if code in AREA_NOTE:
        out["area"] = AREA_NOTE[code]
    return out


def link_hours(link: dict, end: datetime) -> dict:
    """{hour: MW from the first area to the second}"""
    out, back = (_series((link.get(d) or {}).get("hourly"), end) for d in ("aToB", "bToA"))
    if any(v < 0 for v in [*out.values(), *back.values()]):
        raise ValueError("flow direction")
    # one direction reported: the other is zero, unless the reported one is zero itself
    return {h: out.get(h, 0) - back.get(h, 0) for h in set(out) | set(back)
            if h in out and h in back or out.get(h) or back.get(h)}


def border_hours(doc: dict, code: str, border: str, end: datetime) -> dict:
    """{hour: MW into the country}, only the hours in which every link of the border is known"""
    parts = []
    for name in LINKS[border]:
        a, sign = name.split(">")[0], 1
        if (a.split("-")[0] if a == "DE-LU" else a[:2]) == code:
            sign = -1
        parts.append({h: sign * v for h, v in link_hours((doc.get("flows") or {}).get(name) or {}, end).items()})
    return {h: round(sum(p[h] for p in parts), 1) for h in set.intersection(*(set(p) for p in parts))}


def project_flows(doc: dict, code: str, now: datetime) -> dict | None:
    """A row of the same shape as europe_grid.project_flows: MW, positive = import. A border without a figure is null and
    is named in "missing"; the net import is then null too, never a sum of the borders we happen to have."""
    end = min(now, _t(doc["generated"]))
    borders = [(other, border_hours(doc, code, name, end)) for other, name in BORDERS[code]]
    hours = sorted(set().union(*(set(b) for _, b in borders)))
    if not hours:
        return None
    newest = _t(hours[-1])
    recent = [h for h in hours if newest - _t(h) < timedelta(hours=SETTLE)]
    best = max(recent, key=lambda h: (sum(h in b for _, b in borders), h))
    seen = {other: b[best] for other, b in borders if best in b}
    missing = sorted([other for other, b in borders if best not in b] + UNSEEN.get(code, []))
    return {"source": "ENTSO-E", "fetchedAt": _iso(_t(doc["generated"])), "intervalMinutes": 60,
            **({"area": "Luxembourg counted with Germany"} if code in ("DE", "BE") else {}),
            "neighbours": [{"id": other, "code": other} for other, _ in borders], "missing": missing,
            "latest": {"timeUtc": best, "netImportMw": None if missing else round(sum(seen.values()), 1),
                       "byNeighbourMw": seen},
            "hourly": [[h] + [b.get(h) for _, b in borders] for h in hours if h <= best][-HOURS:]}


def keep_earlier(row: dict, old: dict | None) -> dict:
    """The new row with the old row's hours from before it. Only hours older than everything the source still gives:
    an hour it now leaves out was corrected or found incomplete, and does not come back from our file."""
    if not old or not old.get("hourly") or old.get("area") != row.get("area"):
        return row
    first, limit = row["hourly"][0][0], _t(row["hourly"][-1][0]) - timedelta(hours=HOURS - 1)
    earlier = [r for r in old["hourly"] if r[0] < first and _t(r[0]) >= limit and len(r) == len(row["hourly"][0])]
    return {**row, "hourly": earlier + row["hourly"]}


def choose(main: dict, before: dict | None, doc: dict | None, codes, make, now: datetime) -> dict:
    """The countries that are shown from the backup now. `main`: Energy-Charts' rows; `before`: last run's answer;
    `make(doc, code)`: the backup's row."""
    before, out = before or {}, {}
    for code in codes:
        row = None
        if doc:
            try:
                row = make(doc, code)
            except (KeyError, TypeError, ValueError, AttributeError) as e:
                print(f"  ! grid backup {code}: {type(e).__name__}")
        old = before.get(code)
        if old and (row is None or row["latest"]["timeUtc"] < old["latest"]["timeUtc"]):
            row = old   # an unreadable file, or one that lost an hour, never takes the clock back
        elif row is not None:
            row = keep_earlier(row, old)
        if row is None or now - _t(row["latest"]["timeUtc"]) > timedelta(hours=KEEP_HOURS):
            continue
        first = ((main or {}).get(code) or {}).get("latest")
        behind = (_t(row["latest"]["timeUtc"]) - _t(first["timeUtc"])).total_seconds() / 3600 if first else math.inf
        if behind > GIVE_BACK_HOURS if old else behind >= TAKE_OVER_HOURS:
            out[code] = {**row, "since": old["since"] if old else _iso(now)}
    return out


def readable(doc) -> dict:
    if not isinstance(doc, dict) or doc.get("schemaVersion") != 1 or doc.get("source") != PROVIDER \
            or doc.get("units") != "MW" or not isinstance(doc.get("areas"), dict):
        raise ValueError("backup envelope")
    _t(doc["generated"])
    return doc


def section(main, flows, previous, groups, fields, now, get=fetch) -> dict:
    doc, state = None, "ok"
    try:
        doc = readable(get())
    except Exception as e:   # the backup never stops the main collection
        state = "unavailable"
        print("  ! grid backup file:", type(e).__name__)
    return {"provider": PROVIDER, "sourceUrl": SOURCE_URL, "attribution": ATTRIBUTION, "collectedVia": URL,
            "status": state, "checkedAt": _iso(now),
            "note": ("Countries shown from ENTSO-E while Energy-Charts is more than a few hours behind. The whole country "
                     "comes from ENTSO-E, in the same groups; hours that are not fully reported are left out. 'flows': the "
                     "borders of a country in the same way, MW, positive = import; Luxembourg is counted with Germany; "
                     "'missing' names the borders without a figure, and netImportMw is then null."),
            "countries": choose(main, (previous or {}).get("countries"), doc, COUNTRIES,
                                lambda d, c: project(d, c, groups, fields, now), now),
            "flows": choose(flows, (previous or {}).get("flows"), doc, BORDERS, lambda d, c: project_flows(d, c, now), now)}


def validate(b: dict, groups: list, fields: list, now: datetime) -> bool:
    if b.get("provider") != PROVIDER or b.get("attribution") != ATTRIBUTION or not isinstance(b.get("countries"), dict):
        raise ValueError("grid backup provenance")
    for code, row in b["countries"].items():
        if code not in COUNTRIES or row.get("source") != "ENTSO-E" or row.get("area") != AREA_NOTE.get(code):
            raise ValueError("grid backup country")
        if not set(row["latest"]["mixMw"]) <= set(groups) or _t(row["latest"]["timeUtc"]) > now or not row["hourly"]:
            raise ValueError("grid backup latest")
        _rows(row["hourly"], len(fields))
    for code, row in (b.get("flows") or {}).items():
        names = [n["code"] for n in row["neighbours"]]
        if code not in BORDERS or row.get("source") != "ENTSO-E" or names != [other for other, _ in BORDERS[code]]:
            raise ValueError("grid backup flows")
        latest = row["latest"]
        if not latest["byNeighbourMw"] or not set(latest["byNeighbourMw"]) <= set(names) or _t(latest["timeUtc"]) > now \
                or (latest["netImportMw"] is None) != bool(row["missing"]) or not row["hourly"]:
            raise ValueError("grid backup flows latest")
        _rows(row["hourly"], len(names))
    return True


def _rows(rows: list, width: int):
    last = ""
    for r in rows:
        if len(r) != 1 + width or r[0] <= last or any(
                v is not None and (type(v) not in (int, float) or not math.isfinite(v)) for v in r[1:]):
            raise ValueError("grid backup hourly")
        last = r[0]
