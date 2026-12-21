"""Oil flow and buffers: country crude, refinery and stock balances plus US weekly reserves.

Two official, free sources:
- JODI Oil World Database (monthly, ~118 countries). Crude production, refinery intake, imports,
  exports and closing stocks; refined product output, demand and product stocks.
  https://www.jodidata.org/oil/ - free to use with attribution.
- EIA Open Data API v2, Weekly Petroleum Status Report (US): Strategic Petroleum Reserve, commercial
  crude and product stocks, refinery runs and utilisation, crude imports and exports. Public domain.

Missing values stay null, never zero. JODI's own quality code is kept on every reading. Days of cover is
a Nordl calculation, shown only when stocks and demand come from the same month and country.
"""
import csv
import io
import json
import math
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

UA = "Nordl Energy (+https://energy.nordl.dev/)"
JODI_BASE = "https://www.jodidata.org/_resources/files/downloads/oil-data/annual-csv"
JODI_PAGE = "https://www.jodidata.org/oil/database/data-downloads.aspx"
EIA_API = "https://api.eia.gov/v2"
MONTHS_KEPT = 24
WEEKS_KEPT = 104

# (file, product, flow, unit) -> metric id
JODI_METRICS = {
    ("primary", "CRUDEOIL", "INDPROD", "KBD"): "crude_production_kbd",
    ("primary", "CRUDEOIL", "REFINOBS", "KBD"): "refinery_intake_kbd",
    ("primary", "CRUDEOIL", "TOTIMPSB", "KBD"): "crude_imports_kbd",
    ("primary", "CRUDEOIL", "TOTEXPSB", "KBD"): "crude_exports_kbd",
    ("primary", "CRUDEOIL", "CLOSTLV", "KBBL"): "crude_stocks_kbbl",
    ("secondary", "TOTPRODS", "REFGROUT", "KBD"): "refinery_output_kbd",
    ("secondary", "TOTPRODS", "TOTDEMO", "KBD"): "product_demand_kbd",
    ("secondary", "TOTPRODS", "CLOSTLV", "KBBL"): "product_stocks_kbbl",
}
METRIC_LABELS = {
    "crude_production_kbd": "Crude oil production (thousand barrels/day)",
    "refinery_intake_kbd": "Crude oil refinery intake (thousand barrels/day)",
    "crude_imports_kbd": "Crude oil imports (thousand barrels/day)",
    "crude_exports_kbd": "Crude oil exports (thousand barrels/day)",
    "crude_stocks_kbbl": "Crude oil closing stocks (thousand barrels)",
    "refinery_output_kbd": "Refinery gross output, all products (thousand barrels/day)",
    "product_demand_kbd": "Demand for oil products (thousand barrels/day)",
    "product_stocks_kbbl": "Oil product closing stocks (thousand barrels)",
}
QUALITY = {"1": "comparable", "2": "use with caution", "3": "not assessed"}

# EIA weekly series: id -> (API route, label, unit)
EIA_SERIES = {
    "WCSSTUS1": ("petroleum/stoc/wstk", "Strategic Petroleum Reserve crude stocks", "thousand barrels"),
    "WCESTUS1": ("petroleum/stoc/wstk", "Commercial crude stocks (excluding SPR)", "thousand barrels"),
    "WGTSTUS1": ("petroleum/stoc/wstk", "Total motor gasoline stocks", "thousand barrels"),
    "WDISTUS1": ("petroleum/stoc/wstk", "Distillate fuel oil stocks", "thousand barrels"),
    "WPULEUS3": ("petroleum/pnp/wiup", "Refinery utilisation (operable capacity)", "percent"),
    "WCRRIUS2": ("petroleum/pnp/wiup", "Refiner net input of crude oil", "thousand barrels/day"),
    "WCRIMUS2": ("petroleum/move/wkly", "Crude oil imports", "thousand barrels/day"),
    "WCREXUS2": ("petroleum/move/wkly", "Crude oil exports", "thousand barrels/day"),
}


class SourceError(Exception):
    pass


def http_get(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except Exception as e:  # never echo the URL: the EIA one carries the key
        raise SourceError(f"{type(e).__name__}: {getattr(e, 'code', '')}".strip()) from None


def jodi_urls(year, current_year):
    out = []
    for kind in ("primary", "secondary"):
        name = f"{kind}year{year}.csv" if year == current_year else f"{year}.csv"
        out.append((kind, f"{JODI_BASE}/{kind}/{name}"))
    return out


def number(raw):
    """JODI value -> (value, flag). '-' = not available, 'x' = confidential."""
    s = (raw or "").strip()
    if s in ("", "-"):
        return None, "missing"
    if s.lower() == "x":
        return None, "confidential"
    try:
        v = float(s)
    except ValueError:
        return None, "invalid"
    if not math.isfinite(v):
        return None, "invalid"
    return v, None


def parse_jodi(kind, text, store):
    """store[(area, metric, period)] = {"v": value|None, "q": quality code, "f": flag}"""
    reader = csv.DictReader(io.StringIO(text))
    need = {"REF_AREA", "TIME_PERIOD", "ENERGY_PRODUCT", "FLOW_BREAKDOWN", "UNIT_MEASURE", "OBS_VALUE", "ASSESSMENT_CODE"}
    if not reader.fieldnames or not need.issubset(reader.fieldnames):
        raise SourceError(f"JODI {kind}: unexpected columns")
    kept = 0
    for row in reader:
        metric = JODI_METRICS.get((kind, row["ENERGY_PRODUCT"], row["FLOW_BREAKDOWN"], row["UNIT_MEASURE"]))
        if not metric:
            continue
        period = row["TIME_PERIOD"].strip()
        area = row["REF_AREA"].strip().upper()
        if len(period) != 7 or period[4] != "-" or not area:
            continue
        value, flag = number(row["OBS_VALUE"])
        if value is not None and value < 0 and metric.endswith("_kbbl"):
            value, flag = None, "invalid"
        cell = {"v": round(value, 1) if value is not None else None, "q": row["ASSESSMENT_CODE"].strip() or None}
        if flag:
            cell["f"] = flag
        store[(area, metric, period)] = cell
        kept += 1
    return kept


def build_countries(store):
    areas = sorted({a for a, _, _ in store})
    periods = sorted({p for _, _, p in store})
    keep = periods[-MONTHS_KEPT:]
    countries = []
    for area in areas:
        series = {}
        latest = {}
        for metric in METRIC_LABELS:
            cells = [(p, store.get((area, metric, p))) for p in keep]
            values = [[p, c["v"], c.get("q")] for p, c in cells if c is not None]
            if not any(v[1] is not None for v in values):
                continue
            series[metric] = values
            last = next((v for v in reversed(values) if v[1] is not None), None)
            if last:
                latest[metric] = {"period": last[0], "value": last[1], "quality": last[2]}
        if not latest:
            continue
        cover = days_of_cover(series)
        countries.append({"area": area, "latest": latest, "series": series, "days_of_cover": cover})
    return countries, keep


def days_of_cover(series):
    """(crude + product stocks) / product demand, same month only. Nordl calculation."""
    crude = {p: v for p, v, _ in series.get("crude_stocks_kbbl", []) if v is not None}
    prods = {p: v for p, v, _ in series.get("product_stocks_kbbl", []) if v is not None}
    demand = {p: v for p, v, _ in series.get("product_demand_kbd", []) if v is not None and v > 0}
    months = sorted(set(crude) & set(prods) & set(demand))
    if not months:
        return None
    p = months[-1]
    return {"period": p, "days": round((crude[p] + prods[p]) / demand[p], 1)}


def collect_jodi(fetch=http_get, now=None):
    now = now or datetime.now(timezone.utc)
    store = {}
    files = []
    for year in (now.year - 1, now.year):
        for kind, url in jodi_urls(year, now.year):
            try:
                text = fetch(url).decode("utf-8-sig")
            except SourceError as e:
                if year == now.year:  # early January: the new year's file may not exist yet
                    files.append({"kind": kind, "year": year, "status": f"unavailable ({e})"})
                    continue
                raise
            files.append({"kind": kind, "year": year, "status": "ok", "rows": parse_jodi(kind, text, store)})
    if not store:
        raise SourceError("JODI: no rows parsed")
    countries, months = build_countries(store)
    return {
        "source": "JODI Oil World Database",
        "sourceUrl": JODI_PAGE,
        "attribution": "Source: JODI Oil World Database (jodidata.org), adapted by Nordl",
        "quality_codes": QUALITY,
        "metrics": METRIC_LABELS,
        "months": months,
        "files": files,
        "countries": countries,
    }


# EIA daily spot prices: id -> (API route, label, unit)
EIA_DAILY = {
    "RBRTE": ("petroleum/pri/spt", "Brent crude spot price", "US dollars per barrel"),
    "RWTC": ("petroleum/pri/spt", "WTI crude spot price (Cushing)", "US dollars per barrel"),
}
DAILY_KEPT = 400


def eia_url(route, series, key, start, frequency="weekly", length=None):
    length = length or WEEKS_KEPT
    q = [("api_key", key), ("frequency", frequency), ("data[0]", "value"), ("facets[series][]", series),
         ("start", start), ("sort[0][column]", "period"), ("sort[0][direction]", "desc"), ("length", str(length))]
    return f"{EIA_API}/{route}/data/?{urllib.parse.urlencode(q)}"


def parse_eia(series, payload, kept=None):
    kept = kept or WEEKS_KEPT
    data = (payload.get("response") or {}).get("data")
    if not isinstance(data, list):
        raise SourceError(f"EIA {series}: no data list")
    rows = {}
    for d in data:
        if d.get("series") not in (None, series):
            continue
        period = str(d.get("period") or "")
        try:
            value = float(d.get("value"))
        except (TypeError, ValueError):
            continue
        if len(period) == 10 and math.isfinite(value):
            rows[period] = round(value, 2)
    return [[p, rows[p]] for p in sorted(rows)][-kept:]


def collect_eia(key, fetch=http_get, now=None):
    now = now or datetime.now(timezone.utc)
    start = f"{now.year - 3}-01-01"
    out, errors = {}, {}
    for sid, (route, label, unit) in EIA_SERIES.items():
        try:
            payload = json.loads(fetch(eia_url(route, sid, key, start)).decode("utf-8"))
            points = parse_eia(sid, payload)
            if not points:
                raise SourceError("no points")
            out[sid] = {"label": label, "unit": unit, "points": points}
        except (SourceError, ValueError) as e:
            errors[sid] = str(e)[:120]
    return {
        "source": "U.S. Energy Information Administration, Weekly Petroleum Status Report",
        "sourceUrl": "https://www.eia.gov/petroleum/supply/weekly/",
        "attribution": "Source: U.S. Energy Information Administration (public domain)",
        "series": out,
        "errors": errors,
    }


PORTWATCH = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services"
PORTWATCH_PAGE = "https://portwatch.imf.org/"
DAYS_KEPT = 400
# PortWatch chokepoint names, in display order
CHOKEPOINTS = ["Strait of Hormuz", "Bab el-Mandeb Strait", "Suez Canal", "Cape of Good Hope", "Malacca Strait",
               "Bosporus Strait", "Oresund Strait", "Gibraltar Strait", "Panama Canal", "Taiwan Strait"]
# PortWatch port id -> (group, short note). Ids checked against the Daily_Ports_Data layer on 2026-12-21.
PORTS = {
    "port1091": ("Inside the Gulf", "Saudi Arabia's main Gulf crude terminal"),
    "port526": ("Inside the Gulf", "Saudi Gulf crude terminal"),
    "port743": ("Inside the Gulf", "Kuwait's main crude terminal"),
    "port2479": ("Inside the Gulf", "Iraq's southern crude terminal"),
    "port2164": ("Inside the Gulf", "Iran's main crude terminal"),
    "port570": ("Bypass outlet", "Red Sea end of Saudi Arabia's East-West pipeline"),
    "port362": ("Bypass outlet", "Gulf of Oman end of the UAE's Habshan-Fujairah pipeline"),
    "port2486": ("Bypass outlet", "Iran's Gulf of Oman terminal"),
    "port2129": ("Red Sea to Mediterranean", "Mediterranean end of Egypt's SUMED pipeline"),
}


def arcgis_url(layer, where, fields, offset=0, count=1000, order="date"):
    q = [("where", where), ("outFields", ",".join(fields)), ("orderByFields", order),
         ("resultOffset", str(offset)), ("resultRecordCount", str(count)), ("f", "json")]
    return f"{PORTWATCH}/{layer}/FeatureServer/0/query?{urllib.parse.urlencode(q)}"


def arcgis_rows(layer, where, fields, fetch, order="date"):
    rows, offset = [], 0
    while True:
        payload = json.loads(fetch(arcgis_url(layer, where, fields, offset, order=order)).decode("utf-8"))
        if "error" in payload or not isinstance(payload.get("features"), list):
            raise SourceError(f"PortWatch {layer}: bad response")
        rows += [f.get("attributes") or {} for f in payload["features"]]
        if not payload.get("exceededTransferLimit") or not payload["features"]:
            return rows
        offset += len(payload["features"])
        if offset > 20000:
            raise SourceError(f"PortWatch {layer}: too many rows")


def count(v):
    return v if isinstance(v, int) and v >= 0 else (int(v) if isinstance(v, float) and math.isfinite(v) and v >= 0 else None)


def portwatch_positions(fetch=http_get):
    """Published latitude/longitude of the chokepoints and ports we track, from PortWatch's own databases.

    Optional: if a lookup fails, the entries simply carry no position (nothing is placed by hand)."""
    out = {}
    names = ",".join("'" + n.replace("'", "''") + "'" for n in CHOKEPOINTS)
    ids = ",".join(f"'{p}'" for p in PORTS)
    for layer, where, key in (("PortWatch_chokepoints_database", f"portname IN ({names})", "portname"),
                              ("PortWatch_ports_database", f"portid IN ({ids})", "portid")):
        try:
            for r in arcgis_rows(layer, where, ["portid", "portname", "lat", "lon"], fetch, order="portid"):
                lat, lon = r.get("lat"), r.get("lon")
                if isinstance(lat, (int, float)) and isinstance(lon, (int, float)) and -90 <= lat <= 90 and -180 <= lon <= 180 and r.get(key):
                    out[r[key]] = [round(lat, 4), round(lon, 4)]
        except (SourceError, ValueError, KeyError, TypeError, OSError):
            continue
    return out


def collect_portwatch(fetch=http_get, now=None):
    now = now or datetime.now(timezone.utc)
    since = (now.date().fromordinal(now.date().toordinal() - DAYS_KEPT)).isoformat()
    names = ",".join("'" + n.replace("'", "''") + "'" for n in CHOKEPOINTS)
    rows = arcgis_rows("Daily_Chokepoints_Data", f"portname IN ({names}) AND date >= DATE '{since}'",
                       ["date", "portname", "n_tanker", "capacity_tanker", "n_total"], fetch)
    chokepoints = {n: [] for n in CHOKEPOINTS}
    for r in rows:
        name, day = r.get("portname"), str(r.get("date") or "")[:10]
        if name in chokepoints and len(day) == 10:
            chokepoints[name].append([day, count(r.get("n_tanker")), count(r.get("capacity_tanker")), count(r.get("n_total"))])
    ids = ",".join(f"'{p}'" for p in PORTS)
    rows = arcgis_rows("Daily_Ports_Data", f"portid IN ({ids}) AND date >= DATE '{since}'",
                       ["date", "portid", "portname", "country", "portcalls_tanker", "export_tanker"], fetch)
    ports = {}
    for r in rows:
        pid, day = r.get("portid"), str(r.get("date") or "")[:10]
        if pid not in PORTS or len(day) != 10:
            continue
        group, note = PORTS[pid]
        p = ports.setdefault(pid, {"name": r.get("portname"), "country": r.get("country"), "group": group, "note": note, "days": []})
        p["days"].append([day, count(r.get("portcalls_tanker")), count(r.get("export_tanker"))])
    for block in list(chokepoints.values()) + [p["days"] for p in ports.values()]:
        block.sort(key=lambda x: x[0])
    chokepoints = [{"name": n, "days": d} for n, d in chokepoints.items() if d]
    if not chokepoints:
        raise SourceError("PortWatch: no chokepoint rows")
    where = portwatch_positions(fetch)
    for c in chokepoints:
        if c["name"] in where:
            c["position"] = where[c["name"]]
    for k, p in ports.items():
        if k in where:
            p["position"] = where[k]
    latest = max(c["days"][-1][0] for c in chokepoints)
    return {
        "source": "IMF PortWatch",
        "sourceUrl": PORTWATCH_PAGE,
        "attribution": "Source: IMF PortWatch (portwatch.imf.org), estimates from AIS ship positions, adapted by Nordl",
        "latest": latest,
        "chokepoint_fields": ["date", "tanker transits", "tanker capacity (deadweight tonnes)", "all transits"],
        "port_fields": ["date", "tanker port calls", "estimated tanker exports (metric tonnes)"],
        "chokepoints": chokepoints,
        "ports": [dict(p, id=k) for k, p in ports.items()],
    }


def collect_prices(key, fetch=http_get, now=None):
    now = now or datetime.now(timezone.utc)
    start = f"{now.year - 2}-01-01"
    out, errors = {}, {}
    for sid, (route, label, unit) in EIA_DAILY.items():
        try:
            payload = json.loads(fetch(eia_url(route, sid, key, start, "daily", DAILY_KEPT)).decode("utf-8"))
            points = parse_eia(sid, payload, DAILY_KEPT)
            if not points:
                raise SourceError("no points")
            out[sid] = {"label": label, "unit": unit, "points": points}
        except (SourceError, ValueError) as e:
            errors[sid] = str(e)[:120]
    return {
        "source": "U.S. Energy Information Administration, spot prices",
        "sourceUrl": "https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm",
        "attribution": "Source: U.S. Energy Information Administration (public domain); EIA republishes these prices from Thomson Reuters",
        "series": out,
        "errors": errors,
    }


def merge_previous(new, previous, key):
    """Keep earlier good series when a run fails for one of them."""
    if not previous:
        return new
    old = previous.get(key) or {}
    if key in ("us_weekly", "prices"):
        for sid, block in (old.get("series") or {}).items():
            if sid not in new["series"]:
                block = dict(block, retained=True)
                new["series"][sid] = block
    return new


def document(jodi, us_weekly, now=None, portwatch=None, prices=None):
    now = now or datetime.now(timezone.utc)
    return {
        "schemaVersion": 1,
        "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "notice": "Official statistics with their own reporting lags. JODI is monthly and countries report "
                  "1-3 months late; EIA is weekly. Missing values are null, never zero. Days of cover is a Nordl "
                  "calculation: crude plus product stocks divided by product demand in the same month.",
        "jodi": jodi,
        "us_weekly": us_weekly,
        "portwatch": portwatch,
        "prices": prices,
    }


def validate(doc):
    assert doc.get("schemaVersion") == 1
    j = doc.get("jodi")
    if j is not None:
        assert isinstance(j.get("countries"), list) and j["countries"], "no countries"
        seen = set()
        for c in j["countries"]:
            assert c["area"] not in seen
            seen.add(c["area"])
            for m, pts in c["series"].items():
                assert m in METRIC_LABELS
                for p, v, _q in pts:
                    assert v is None or (isinstance(v, (int, float)) and math.isfinite(v))
    pr = doc.get("prices")
    if pr is not None:
        for sid, block in pr.get("series", {}).items():
            assert sid in EIA_DAILY
            assert all(len(p) == 2 and len(p[0]) == 10 for p in block["points"])
    pw = doc.get("portwatch")
    if pw is not None:
        for c in pw["chokepoints"]:
            assert c["name"] in CHOKEPOINTS
            assert all(len(d) == 4 and len(d[0]) == 10 for d in c["days"])
        for p in pw["ports"]:
            assert p["id"] in PORTS
            assert all(len(d) == 3 and len(d[0]) == 10 for d in p["days"])
        for e in pw["chokepoints"] + pw["ports"]:
            pos = e.get("position")
            assert pos is None or (len(pos) == 2 and -90 <= pos[0] <= 90 and -180 <= pos[1] <= 180)
    u = doc.get("us_weekly")
    if u is not None:
        for sid, block in u.get("series", {}).items():
            assert sid in EIA_SERIES
            assert all(len(p) == 2 for p in block["points"])
    return doc


def _avg(rows, idx, end, days):
    from datetime import date, timedelta
    e = date.fromisoformat(end)
    start = (e - timedelta(days=days - 1)).isoformat()
    vals = [r[idx] for r in rows if start <= r[0] <= end and r[idx] is not None]
    return round(sum(vals) / len(vals), 1) if len(vals) >= max(1, int(days * 0.7)) else None


def _year_before(day):
    from datetime import date
    d = date.fromisoformat(day)
    try:
        return d.replace(year=d.year - 1).isoformat()
    except ValueError:
        return d.replace(year=d.year - 1, day=28).isoformat()


def _at(points, day):
    v = None
    for p, x in points:
        if p > day:
            break
        if x is not None:
            v = [p, x]
    return v


def summary(doc):
    """Small feed for dashboard widgets and other Nordl sites (a few KB, same sources and caveats)."""
    out = {"schemaVersion": 1, "generated": doc.get("generated"), "page": "https://energy.nordl.dev/oil.html",
           "notice": "Official statistics and AIS-based estimates, each with its own lag. Not live readings, not a forecast.",
           "prices": {}, "us": {}, "chokepoints": [], "ports": [], "bypass": None, "countries": {},
           "credit": "EIA (public domain), IMF PortWatch (AIS-based estimates; positions from PortWatch), JODI Oil World Database"}
    for sid, key in (("RBRTE", "brent"), ("RWTC", "wti")):
        b = ((doc.get("prices") or {}).get("series") or {}).get(sid)
        if b and b["points"]:
            last = b["points"][-1]
            yr = _at(b["points"], _year_before(last[0]))
            out["prices"][key] = {"date": last[0], "usdPerBarrel": last[1], "yearEarlier": yr[1] if yr else None,
                                  "source": "EIA"}
    for sid, key in (("WCSSTUS1", "spr_kbbl"), ("WCESTUS1", "commercial_crude_kbbl"), ("WPULEUS3", "refinery_utilisation_pct")):
        b = ((doc.get("us_weekly") or {}).get("series") or {}).get(sid)
        if b and b["points"]:
            last = b["points"][-1]
            prev = b["points"][-5] if len(b["points"]) > 4 else None
            out["us"][key] = {"week": last[0], "value": last[1], "fourWeeksEarlier": prev[1] if prev else None, "source": "EIA"}
    pw = doc.get("portwatch")
    if pw:
        for c in pw["chokepoints"]:
            end = c["days"][-1][0]
            out["chokepoints"].append({"name": c["name"], "date": end, "tankersPerDay7d": _avg(c["days"], 1, end, 7),
                                       "yearEarlier7d": _avg(c["days"], 1, _year_before(end), 7), "position": c.get("position")})
        out["ports"] = []
        for p in pw["ports"]:
            if not p["days"]:
                continue
            end = p["days"][-1][0]
            out["ports"].append({"id": p.get("id"), "name": p.get("name"), "group": p.get("group"), "note": p.get("note"), "date": end,
                                 "exportsTonnesPerDay7d": _avg(p["days"], 2, end, 7),
                                 "yearEarlier7d": _avg(p["days"], 2, _year_before(end), 7), "position": p.get("position")})
        outlets = [p for p in pw["ports"] if p["group"] == "Bypass outlet"]
        if outlets:
            end = max(p["days"][-1][0] for p in outlets if p["days"])
            parts = {p["name"]: _avg(p["days"], 2, end, 7) for p in outlets}
            out["bypass"] = {"date": end, "exportsTonnesPerDay7d": parts, "source": "IMF PortWatch"}
    j = doc.get("jodi")
    if j:
        newest = j["months"][-1]
        y, m = int(newest[:4]), int(newest[5:]) - 6  # same six-month rule as the page's ranking
        if m < 1:
            y, m = y - 1, m + 12
        cutoff = f"{y}-{m:02d}"

        def top(metric, n=10):
            rows = [(c["area"], c["latest"][metric]) for c in j["countries"] if metric in c["latest"]]
            rows = [r for r in rows if r[1]["period"] >= cutoff]
            rows.sort(key=lambda r: -r[1]["value"])
            return [{"area": a, "value": v["value"], "period": v["period"], "quality": v["quality"]} for a, v in rows[:n]]
        out["countries"] = {"refinery_intake_kbd": top("refinery_intake_kbd"), "crude_production_kbd": top("crude_production_kbd"),
                            "crude_imports_kbd": top("crude_imports_kbd"),
                            "days_of_cover": sorted(({"area": c["area"], "days": c["days_of_cover"]["days"], "period": c["days_of_cover"]["period"]}
                                                     for c in j["countries"] if c.get("days_of_cover") and c["days_of_cover"]["period"] >= cutoff), key=lambda x: -x["days"])[:15]}
    return out


def stage(data_dir, out):
    src = Path(data_dir) / "oil-flow-v1.json"
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    if not src.exists():
        out.write_text(json.dumps({"schemaVersion": 1, "status": "awaiting_first_publication"}), encoding="utf-8")
        return
    doc = json.loads(src.read_text(encoding="utf-8"))
    if doc.get("status") != "awaiting_first_publication":
        validate(doc)
    out.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    side = out.parent / "oil-summary-v1.json"
    if doc.get("status") == "awaiting_first_publication":
        side.write_text(json.dumps({"schemaVersion": 1, "status": "awaiting_first_publication"}), encoding="utf-8")
    else:
        side.write_text(json.dumps(summary(doc), separators=(",", ":")), encoding="utf-8")


def main(argv):
    path = Path(argv[1] if len(argv) > 1 else "data/oil-flow-v1.json")
    previous = None
    if path.exists():
        try:
            previous = json.loads(path.read_text(encoding="utf-8"))
        except ValueError:
            previous = None
    jodi = collect_jodi()
    key = os.environ.get("EIA_API_KEY", "").strip()
    if key:
        us = merge_previous(collect_eia(key), previous, "us_weekly")
        prices = merge_previous(collect_prices(key), previous, "prices")
    else:
        us = (previous or {}).get("us_weekly")
        prices = (previous or {}).get("prices")
        print("EIA_API_KEY not set; US weekly block kept from the previous file")
    try:
        pw = collect_portwatch()
    except SourceError as e:
        print(f"PortWatch failed ({e}); keeping the previous block")
        pw = (previous or {}).get("portwatch")
    doc = validate(document(jodi, us, portwatch=pw, prices=prices))
    path.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    countries = len(jodi["countries"])
    weekly = len((us or {}).get("series", {}))
    errs = len((us or {}).get("errors", {}))
    print(f"jodi countries={countries} months={jodi['months'][0]}..{jodi['months'][-1]} eia series={weekly} eia errors={errs} portwatch latest={(pw or {}).get('latest')}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
