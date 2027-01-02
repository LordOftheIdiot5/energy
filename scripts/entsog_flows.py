"""Daily European gas flows from the ENTSOG Transparency Platform (no key).

Reads ENTSOG's aggregated physical flows (one request, the last 31 gas days) and writes
data/entsog-gas-flows-v1.json: per country and gas day, gas entering from production, LNG terminals and
storage, and gas leaving to storage, final consumers and distribution, plus imports and exports per
neighbouring balancing zone. Units GWh per gas day (06:00-06:00 CET), from ENTSOG's kWh/d.

Terms: ENTSOG TP Privacy & T&C of Use (LAG0689-26, Rev. 3, 10 November 2026), Art. 5. Download, storage
and good-faith re-use are allowed; any quote must give the source and the download date as
"ENTSOG TP [DD-MM-YYYY] https://transparency.entsog.eu/", and must not suggest ENTSOG sponsors or endorses
the use. The owner approved this source on 21 Dec 2026 after reading those terms.
Art. 5.3: ENTSOG may ask, at least yearly, for statistics on how the data circulates; answer from the Pages and
Nordl One request logs. Art. 6(b): the data is not to be used to advertise or for commercial solicitation.

Flows are mostly provisional when first published and are revised; every run replaces the whole window.
A missing value is null, never zero: if any reported point in a group has no value for a day, that group's
total for the day is null. Rows ENTSOG reports for a connection this file does not map are counted under
otherEntry/otherExit so nothing disappears silently. ENTSOG data changes daily, so the collector runs at
most every REFRESH_HOURS inside the existing fetch.py run (no schedule of its own).
"""
from __future__ import annotations

import argparse
import json
import math
import os
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

NAME = "entsog-gas-flows-v1.json"
SOURCE_URL = "https://transparency.entsog.eu/"
API = "https://transparency.entsog.eu/api/v1/aggregatedData"
TERMS_URL = ("https://www.entsog.eu/sites/default/files/2026-11/"
             "LAG0689-26_ENTSOG%20TP%20Privacy%20%20TC%20of%20Use_final.pdf")
TERMS_VERSION = "ENTSOG TP Privacy & T&C of Use, LAG0689-26, Rev. 3, 10 November 2026"
NOTICE = ("Daily physical gas flows as reported by transmission system operators to ENTSOG; mostly provisional "
          "and revised by ENTSOG. Nordl is not sponsored or endorsed by ENTSOG.")
DAYS = 31
REFRESH_HOURS = 6
# Hourly flows (same terms and projection) for the last HOURS hours, refreshed every HOURLY_REFRESH_HOURS. The newest
# finished hours are reported point by point: an hour counts for a country only when at least 95% of the points it
# usually reports in that gas day are present, so a half-reported hour (whose missing points ENTSOG shows as 0) stays
# blank. The set of points changes between gas days (Germany: 71 on 20 Dec, 67 on 21 Dec), so the reference is per gas
# day: the most common hourly count, once at least MIN_SETTLED hours share it, else the previous gas day's reference.
HOURLY_NAME = "entsog-gas-flows-hourly-v1.json"
HOURS = 48
HOURLY_REFRESH_HOURS = 1
COMPLETE_SHARE = 0.95
MIN_SETTLED = 3
# Daily flows: the newest gas days can lack a whole operator (Great Britain showed 29 GWh for 21 December until a day later,
# then 2,540). `incomplete` lists, per gas day, the fields in which an operator that reports on at least USUAL_SHARE of the
# days is missing. For gas use, a zero from an operator with over MATTERS of the country's use counts as missing too.
USUAL_SHARE = 0.8
MATTERS = 0.05
MIN_WINDOW = 10
USE = ("finalConsumers", "distribution")


def incomplete_days(parts: dict, days: list) -> dict:
    """parts: field -> reporter -> {day: value}. Returns {day: [fields with a usual reporter missing]}."""
    out: dict[str, list[str]] = {}
    if len(days) < MIN_WINDOW:
        return out
    middle = lambda per: median(per.get(d) or 0 for d in days)
    whole = sum(middle(per) for f in USE for per in parts.get(f, {}).values())
    for field in FIELDS:
        for per in parts.get(field, {}).values():
            strict = field in USE and middle(per) > MATTERS * whole
            there = {d for d in days if per.get(d) is not None and (per[d] > 0 or not strict)}
            if len(there) >= USUAL_SHARE * len(days):
                for d in days:
                    if d not in there and field not in out.setdefault(d, []):
                        out[d].append(field)
    return {d: out[d] for d in sorted(out) if out[d]}


def _last_sunday(year: int, month: int) -> datetime:
    d = datetime(year, month + 1, 1, tzinfo=timezone.utc) - timedelta(days=1)
    return d - timedelta(days=(d.weekday() + 1) % 7)


def gas_day_of_hour(hour: str) -> str:
    """Gas day (06:00 Brussels time, labelled by its start date) of a UTC hour such as '2026-12-21T05:00:00Z'.
    EU summer time runs from 01:00 UTC on the last Sunday of March to 01:00 UTC on the last Sunday of October."""
    t = datetime.fromisoformat(hour.replace("Z", "+00:00"))
    summer = (_last_sunday(t.year, 3) + timedelta(hours=1) <= t < _last_sunday(t.year, 10) + timedelta(hours=1))
    return (t + timedelta(hours=2 if summer else 1) - timedelta(hours=6)).date().isoformat()


def hour_references(points: dict) -> dict:
    """UTC hour -> number of points that make the hour complete (see the note above COMPLETE_SHARE)."""
    by_day: dict[str, list[str]] = {}
    for hour in sorted(points):
        by_day.setdefault(gas_day_of_hour(hour), []).append(hour)
    refs, previous = {}, None
    for day in sorted(by_day):
        counts = [points[h] for h in by_day[day]]
        mode = max(set(counts), key=lambda n: (counts.count(n), n))
        reference = mode if counts.count(mode) >= MIN_SETTLED or previous is None else previous
        for h in by_day[day]:
            refs[h] = reference
        previous = reference
    return refs
USER_AGENT = "nordl-energy (+https://energy.nordl.dev/)"
# (adjacent system, direction) -> field. Transmission to a neighbouring zone is handled separately.
CATEGORIES = {
    ("Production", "entry"): "production",
    ("LNG Terminals", "entry"): "lng",
    ("Storage", "entry"): "storageWithdrawal",
    ("Storage", "exit"): "storageInjection",
    ("Final Consumers", "exit"): "finalConsumers",
    ("Distribution", "exit"): "distribution",
}
FIELDS = ["production", "lng", "storageWithdrawal", "imports", "otherEntry",
          "storageInjection", "finalConsumers", "distribution", "exports", "otherExit"]


def iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def fetch(url: str, timeout: int = 180) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def request_url(now: datetime, period: str = "day") -> str:
    end = now.date() + timedelta(days=1)
    start = end - (timedelta(days=DAYS) if period == "day" else timedelta(hours=HOURS) + timedelta(days=1))
    return (f"{API}?from={start.isoformat()}&to={end.isoformat()}&periodType={period}&timezone=UCT"
            "&indicator=Physical%20Flow&limit=-1")


def gas_day(row: dict) -> str:
    day = str(row.get("periodFrom") or "")[:10]
    datetime.strptime(day, "%Y-%m-%d")
    return day


def hour_utc(row: dict) -> str:
    t = datetime.fromisoformat(str(row.get("periodFrom")))
    if t.tzinfo is None or t.minute or t.second:
        raise ValueError("ENTSOG hour")
    return iso(t)


PERIODS = {
    "day": {"name": NAME, "unit": "kWh/d", "out": "GWh/d", "key": gas_day, "label": "gasDay", "list": "days",
            "latest": "latestGasDay", "refresh": REFRESH_HOURS},
    "hour": {"name": HOURLY_NAME, "unit": "kWh/h", "out": "GWh/h", "key": hour_utc, "label": "hourUtc",
             "list": "hours", "latest": "latestHour", "refresh": HOURLY_REFRESH_HOURS},
}


def neighbour(adjacent: str) -> str | None:
    """'TransmissionDE-THE-----' -> 'DE-THE'; plain 'Transmission' -> 'unspecified'; a combined key such as
    'IE---------|TransmissionUK-NI' -> 'IE+UK-NI'; anything that is not transmission -> None."""
    parts = adjacent.split("|")
    if not any(p.startswith("Transmission") for p in parts):
        return None
    names = [p[len("Transmission"):] if p.startswith("Transmission") else p for p in parts]
    return "+".join(n.strip("-") for n in names if n.strip("-")) or "unspecified"


def same_country(key: str, cc: str) -> bool:
    """A zone of the same country (UK-IUK, PL-YAMAL, DE-THE): transit inside one country, not a border flow."""
    return key != "unspecified" and all(part[:2] == cc for part in key.split("+"))


def gwh(kwh) -> float | None:
    if kwh is None:
        return None
    if isinstance(kwh, bool) or not isinstance(kwh, (int, float)) or not math.isfinite(kwh):
        raise ValueError("ENTSOG value not a number")
    return kwh / 1e6


def add(cell: dict, key: str, value: float | None) -> None:
    # None poisons the sum for that day: a reported point without a value means the total is unknown.
    if key in cell and cell[key] is None:
        return
    cell[key] = None if value is None else cell.get(key, 0.0) + value


def project(rows: list, now: datetime, period: str = "day") -> dict:
    spec = PERIODS[period]
    if not isinstance(rows, list) or not rows:
        raise ValueError("ENTSOG returned no rows")
    days: set[str] = set()
    countries: dict[str, dict] = {}
    oldest = iso(now - timedelta(hours=HOURS)) if period == "hour" else ""
    for r in rows:
        if r.get("indicator") != "Physical Flow" or r.get("periodType") != period or r.get("unit") != spec["unit"]:
            continue
        cc, direction = r.get("countryKey"), r.get("directionKey")
        if not isinstance(cc, str) or len(cc) != 2 or direction not in ("entry", "exit"):
            continue
        day, adjacent = spec["key"](r), str(r.get("adjacentSystemsKey") or "")
        try:
            ends = datetime.fromisoformat(str(r.get("periodTo")))
        except ValueError:
            continue
        if ends.tzinfo is None or ends > now:
            continue  # the period is still running: its early reports are partial, not a total
        if day < oldest:
            continue
        days.add(day)
        c = countries.setdefault(cc, {"name": r.get("countryLabel") or cc, "zones": set(), "cells": {},
                                      "neighbours": {}, "status": {}, "updated": "", "points": {}, "parts": {}})
        c["points"][day] = c["points"].get(day, 0) + 1
        own = str(r.get("bzKey") or "").strip("-")
        c["zones"].add(own)
        value = gwh(r.get("value"))
        cell = c["cells"].setdefault(day, {})
        reporter = (r.get("operatorKey"), own, adjacent)
        n = neighbour(adjacent)
        if n is not None:
            if n == own or same_country(n, cc):
                continue  # between zones or operators of the same country: not a border flow
            field = "imports" if direction == "entry" else "exports"
            add(cell, field, value)
            add(c["neighbours"].setdefault(n, {}).setdefault(day, {}), field, value)
        else:
            field = CATEGORIES.get((adjacent, direction), "otherEntry" if direction == "entry" else "otherExit")
            add(cell, field, value)
        add(c["parts"].setdefault(field, {}).setdefault(reporter, {}), day, value)
        status = c["status"].setdefault(day, set())
        status.add("confirmed" if str(r.get("flowStatus", "")).lower() == "confirmed" else "provisional")
        c["updated"] = max(c["updated"], str(r.get("lastUpdateDateTime") or ""))
    order = sorted(days)
    if not order:
        raise ValueError("ENTSOG returned no physical flows")
    rnd = lambda v: None if v is None else round(v, 3)
    out = {}
    for cc in sorted(countries):
        c = countries[cc]
        rows_out = []
        # An hour counts as reported when at least COMPLETE_SHARE of its gas day's reference count is present.
        # Half-reported recent hours (Germany 61 of 67, then 23, then 4) stay blank rather than showing a sum with
        # points missing.
        refs = hour_references(c["points"]) if period == "hour" else {}
        partial = lambda h: period == "hour" and c["points"].get(h, 0) < COMPLETE_SHARE * refs.get(h, 0)
        for day in order:
            cell = c["cells"].get(day)
            if partial(day):
                cell = None  # too few points have reported this hour yet
            if cell is None:
                rows_out.append([day] + [None] * len(FIELDS) + [None])
                continue
            # A field no point reported for that day is absent, not zero: it stays null.
            rows_out.append([day] + [rnd(cell.get(f)) for f in FIELDS]
                            + ["confirmed" if c["status"][day] == {"confirmed"} else "provisional"])
        neighbours = {}
        for key in sorted(c["neighbours"]):
            per = c["neighbours"][key]
            neighbours[key] = [[day, rnd(per[day].get("imports")), rnd(per[day].get("exports"))]
                               for day in order if day in per
                               and not partial(day)]
        reported = [r[0] for r in rows_out if any(v is not None for v in r[1:-1])]
        out[cc] = {"name": c["name"], "balancingZones": sorted(z for z in c["zones"] if z),
                   spec["latest"]: reported[-1] if reported else None,
                   "sourceUpdatedAt": c["updated"] or None, "rows": rows_out, "neighbours": neighbours}
        if period == "day":
            out[cc]["incomplete"] = incomplete_days(c["parts"], order)
    return {spec["list"]: order, "countries": out}


def document(projected: dict, now: datetime, url: str, period: str = "day") -> dict:
    spec = PERIODS[period]
    timing = ({"gasDay": "06:00-06:00 CET/CEST, labelled by its start date"} if period == "day" else
              {"hour": "UTC hour start; only hours every point of the country has reported"})
    return {
        "schemaVersion": 1,
        "provider": "ENTSOG Transparency Platform",
        "sourceUrl": SOURCE_URL,
        "apiUrl": url,
        "termsUrl": TERMS_URL,
        "termsVersion": TERMS_VERSION,
        "attribution": f"ENTSOG TP [{now.strftime('%d-%m-%Y')}] {SOURCE_URL}",
        "notice": NOTICE.replace("Daily", "Hourly") if period == "hour" else NOTICE,
        "indicator": "Physical Flow",
        "unit": spec["out"],
        **timing,
        "collectedAt": iso(now),
        "rowFields": [spec["label"]] + FIELDS + ["status"],
        "neighbourFields": [spec["label"], "imports", "exports"],
        **projected,
    }


def validate(d: dict, period: str = "day") -> dict:
    spec = PERIODS[period]
    if d.get("schemaVersion") != 1 or d.get("provider") != "ENTSOG Transparency Platform":
        raise ValueError("entsog provenance")
    if d.get("sourceUrl") != SOURCE_URL or d.get("termsUrl") != TERMS_URL or d.get("unit") != spec["out"]:
        raise ValueError("entsog provenance")
    if not str(d.get("attribution", "")).startswith("ENTSOG TP [") or not str(d["attribution"]).endswith(SOURCE_URL):
        raise ValueError("entsog attribution")
    collected = datetime.fromisoformat(str(d["collectedAt"]).replace("Z", "+00:00"))
    if d["attribution"] != f"ENTSOG TP [{collected.strftime('%d-%m-%Y')}] {SOURCE_URL}":
        raise ValueError("entsog attribution date")
    if d.get("rowFields") != [spec["label"]] + FIELDS + ["status"]:
        raise ValueError("entsog fields")
    days = d.get(spec["list"])
    if not isinstance(days, list) or not days or days != sorted(set(days)):
        raise ValueError("entsog days")
    for cc, c in (d.get("countries") or {}).items():
        if len(cc) != 2 or [r[0] for r in c["rows"]] != days:
            raise ValueError("entsog country rows")
        for r in c["rows"]:
            if len(r) != len(FIELDS) + 2 or r[-1] not in ("confirmed", "provisional", None):
                raise ValueError("entsog row width")
            for v in r[1:-1]:
                if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v)):
                    raise ValueError("entsog value")
        for day, fields in c.get("incomplete", {}).items():      # files collected before 24 December 2026 do not have it
            if day not in days or not fields or not set(fields) <= set(FIELDS):
                raise ValueError("entsog incomplete day")
        for rows in c["neighbours"].values():
            for r in rows:
                if len(r) != 3 or r[0] not in days:
                    raise ValueError("entsog neighbour row")
    if not d.get("countries"):
        raise ValueError("entsog countries")
    return d


def write(path: Path, d: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".entsog-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    os.replace(tmp, path)


def refresh(root, get=fetch, now: datetime | None = None, force: bool = False, period: str = "day") -> dict | None:
    """Refresh when the file is older than its refresh interval. On failure the previous file stays as it is."""
    spec = PERIODS[period]
    now = now or datetime.now(timezone.utc)
    path = Path(root) / spec["name"]
    try:
        previous = json.loads(path.read_text(encoding="utf-8"))
        last = datetime.fromisoformat(str(previous["collectedAt"]).replace("Z", "+00:00"))
    except (OSError, ValueError, KeyError, TypeError):
        previous, last = None, None
    if not force and last and now - last < timedelta(hours=spec["refresh"]) - timedelta(minutes=5):
        print(f"  ENTSOG gas flows ({period}): fresh ({iso(last)}), not refreshed")
        return None
    url = request_url(now, period)
    d = validate(document(project((get(url) or {}).get("aggregatedData"), now, period), now, url, period), period)
    write(path, d)
    span = d[spec["list"]]
    print("ENTSOG_FLOWS " + json.dumps({"period": period, "countries": len(d["countries"]), "span": [span[0], span[-1]]}))
    return d


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=str(Path(__file__).resolve().parents[1] / "data"))
    ap.add_argument("--force", action="store_true", help="refresh even if the file is recent")
    a = ap.parse_args()
    refresh(a.root, force=a.force)
    refresh(a.root, force=a.force, period="hour")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
