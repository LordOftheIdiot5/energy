"""Europe-wide live power layer from Energy-Charts (Fraunhofer ISE), CC BY 4.0.

Three Energy-Charts v2 endpoints, written to data/europe-grid-v1.json:
- public_power per country: generation by type (grouped), load, cross-border trading, renewable share of load;
- cbpf per country: physical flows with each neighbour (Energy-Charts sign: positive = import);
- frequency: RG Continental Europe, measured at Fraunhofer ISE in Freiburg (1 s), reduced to per-minute
  mean/min/max for the last hour.

Energy-Charts limits every endpoint to 2 requests a minute per IP (burst 4), so one run cannot read every
country. Each run spends a bounded time budget and refreshes the countries whose data is oldest; the others keep
their last good entry with its own fetch time. Nothing is interpolated: hours with a missing quarter, or a missing
production type that matters (see SMALL_SERIES), stay blank. Energy-Charts' newest points are sometimes partial (missing types reported as 0), so
the "latest" reading is the newest COMPLETE point, never the newest point. A type can also arrive half reported (some
plants still missing, so neither empty nor 0); see SHORT.

When Energy-Charts falls hours behind, grid_backup.py adds a "backup" section with the countries that are then shown
from ENTSO-E; the Energy-Charts rows stay as they are, so nothing from the two sources is mixed in one row.

Some countries' first figures are corrected a lot later. grid_corrections.py measures which, and "corrections" says so per country.

Licence gate: every response must carry Energy-Charts' CC BY 4.0 licence field, or it is refused.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import statistics
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import grid_backup
import grid_corrections

NAME = "europe-grid-v1.json"
API = "https://api.energy-charts.info/v2/"
SOURCE = "https://energy-charts.info/"
LICENSE = "CC BY 4.0"
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
ATTRIBUTION = ("Source: Energy-Charts.info (Fraunhofer ISE), CC BY 4.0. Largely based on ENTSO-E Transparency "
               "Platform data.")
UA = "Nordl Energy research (https://energy.nordl.dev/)"
MAX_BYTES = 2_000_000
BUDGET_SECONDS = 170
RATE_PER_MINUTE = 2      # Energy-Charts default per endpoint and IP
BURST = 4
GIVE_UP_AFTER = 3        # failed answers in a row (timeout, no connection, server error): the endpoint is left alone
KEEP_DAYS = 7            # entries not refreshed for a week are dropped, never shown as current
HOURS = 24
INSTALLED_EVERY_DAYS = 30   # installed capacity is published yearly; one country per run, each refreshed monthly
INSTALLED_KEEP_DAYS = 400
# Generation plus net import, seen against demand, has a usual level in each country (it is not 1 everywhere: pumping,
# small plants that are not reported). A newest point this far under the country's own level may be half reported. Checked
# against what the same hours said later, 16 days to 24 Dec 2026: 21 of 894 readings were half reported, 4 with this rule.
SHORT = 0.08
SHORT_GROUP = 0.04       # and a plant group (not wind or solar) must be this far, of demand, under its last 8 hours: when none
                         # is, the plants are all in and it is the import or demand figure that is late
SHORT_HOURS = 8          # look back at most this far; if all of it is short, the level itself changed: newest point again
SHORT_NEEDS_HOURS = 6    # fewer hours than this to compare with: no verdict

# An hour in which one series of a group is missing keeps the sum of the others when the missing one is small for that
# country, seen against demand. The limit is low, because its output is then left out. Storage may be larger: it is
# reported only while it gives power back, so a gap normally means that it stood still. Anything larger: the group is blank.
SMALL_SERIES = 0.01
SMALL_STORAGE = 0.05
STORAGE = ("hydro_pumped_storage", "battery")

# ISO 3166 code -> (Energy-Charts country code, name). Great Britain is left out on purpose: Energy-Charts carries
# only a few GB types since Brexit; GB comes from Elexon (gb_fuel_mix.py).
COUNTRIES = {
    "DE": ("de", "Germany"), "FR": ("fr", "France"), "ES": ("es", "Spain"), "IT": ("it", "Italy"),
    "PL": ("pl", "Poland"), "NL": ("nl", "Netherlands"), "BE": ("be", "Belgium"), "AT": ("at", "Austria"),
    "CH": ("ch", "Switzerland"), "CZ": ("cz", "Czechia"), "DK": ("dk", "Denmark"), "SE": ("se", "Sweden"),
    "NO": ("no", "Norway"), "FI": ("fi", "Finland"), "PT": ("pt", "Portugal"), "IE": ("ie", "Ireland"),
    "GR": ("gr", "Greece"), "RO": ("ro", "Romania"), "HU": ("hu", "Hungary"), "BG": ("bg", "Bulgaria"),
    "SK": ("sk", "Slovakia"), "SI": ("si", "Slovenia"), "HR": ("hr", "Croatia"), "EE": ("ee", "Estonia"),
    "LV": ("lv", "Latvia"), "LT": ("lt", "Lithuania"), "RS": ("rs", "Serbia"), "BA": ("ba", "Bosnia and Herzegovina"),
    "ME": ("me", "Montenegro"), "MK": ("mk", "North Macedonia"), "LU": ("lu", "Luxembourg"),
}

# Energy-Charts production series -> Nordl group. Consumption series (pumping, battery charging), load, residual
# load, trading and shares are handled separately and never counted as generation.
GROUPS = {
    "nuclear": ("nuclear",),
    "hydro": ("hydro_run_of_river", "hydro_water_reservoir", "hydro_pumped_storage"),
    "windOnshore": ("wind_onshore",),
    "windOffshore": ("wind_offshore",),
    "solar": ("solar",),
    "gas": ("fossil_gas", "fossil_coal_derived_gas"),
    "coal": ("fossil_brown_coal_lignite", "fossil_hard_coal", "fossil_peat", "fossil_oil_shale"),
    "oil": ("fossil_oil",),
    "biomass": ("biomass",),
    "other": ("geothermal", "waste", "others", "other_renewables", "battery"),
}
# Energy-Charts installed_power series -> the same Nordl groups, so output / installed gives utilisation. Each group
# lists alternative series sets; the first set whose FIRST series has a value that year is used (Germany reports one "hydro" series,
# most countries split run-of-river, reservoir and pumped storage; Switzerland reports solar only as a DC rating).
# Pumped storage counts with hydro because its generation is in the hydro group above; batteries and planned targets
# are left out. Solar prefers the AC rating (what the generation series measures).
INSTALLED_GROUPS = {
    "nuclear": [("nuclear",)],
    "hydro": [("hydro", "hydro_pumped_storage"), ("hydro_water_reservoir", "hydro_run_of_river", "hydro_pumped_storage"),
              ("hydro_run_of_river", "hydro_pumped_storage"), ("hydro_pumped_storage",)],
    "windOnshore": [("wind_onshore",)], "windOffshore": [("wind_offshore",)],
    "solar": [("solar_ac",), ("solar",), ("solar_dc",)],
    "gas": [("fossil_gas", "fossil_coal_derived_gas")],
    "coal": [("fossil_brown_coal_lignite", "fossil_hard_coal")], "oil": [("fossil_oil",)], "biomass": [("biomass",)],
    "other": [("other_non_renewable", "others")],
}
NOT_GENERATION = {"load", "residual_load", "cross_border_electricity_trading", "hydro_pumped_storage_consumption",
                  "battery_consumption", "renewable_share_of_load", "renewable_share_of_generation"}
SERIES_GROUP = {s: g for g, ids in GROUPS.items() for s in ids}
HOURLY_FIELDS = ["loadMw", "netImportMw", "renewableShareOfLoadPct"] + [g + "Mw" for g in GROUPS]

# cbpf neighbour series ids -> ISO code. An id not listed here is kept under its own name with code None.
NEIGHBOURS = {
    "albania": "AL", "austria": "AT", "belarus": "BY", "belgium": "BE", "bosnia_and_herzegovina": "BA",
    "bosnia_herzegovina": "BA", "bulgaria": "BG", "croatia": "HR", "czech_republic": "CZ", "czechia": "CZ",
    "denmark": "DK", "estonia": "EE", "finland": "FI", "france": "FR", "germany": "DE", "greece": "GR",
    "hungary": "HU", "ireland": "IE", "italy": "IT", "kosovo": "XK", "latvia": "LV", "lithuania": "LT",
    "luxembourg": "LU", "malta": "MT", "moldova": "MD", "montenegro": "ME", "netherlands": "NL",
    "north_macedonia": "MK", "norway": "NO", "poland": "PL", "portugal": "PT", "romania": "RO", "russia": "RU",
    "serbia": "RS", "slovakia": "SK", "slovenia": "SI", "spain": "ES", "sweden": "SE", "switzerland": "CH",
    "turkey": "TR", "ukraine": "UA", "united_kingdom": "GB",
}


class RateLimited(Exception):
    def __init__(self, retry_after):
        super().__init__("rate_limited")
        self.retry_after = retry_after


def utc(text: str) -> datetime:
    t = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    if t.utcoffset() is None:
        raise ValueError("timestamp without offset")
    return t.astimezone(timezone.utc)


def iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def fetch(path: str) -> dict:
    req = urllib.request.Request(API + path, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=45) as r:
            raw = r.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            try:
                wait = float(e.headers.get("Retry-After") or 60)
            except ValueError:
                wait = 60.0
            raise RateLimited(wait) from None
        raise
    if len(raw) > MAX_BYTES:
        raise ValueError("response size")
    return json.loads(raw)


def envelope(d: dict, endpoint: str, unit: str, country: str | None = None) -> list:
    if not isinstance(d, dict) or d.get("schema_version") != "2.0" or d.get("endpoint") != endpoint:
        raise ValueError("envelope")
    if d.get("unit") != unit:   # installed_power has none at the top: each series carries GW or GWh
        raise ValueError("unit")
    if country is not None and d.get("country") != country:
        raise ValueError("country")
    if not str(d.get("license") or "").startswith(LICENSE + " ") or "creativecommons.org/licenses/by/4.0" not in d["license"]:
        raise ValueError("licence")
    if d.get("deprecated") is not False:
        raise ValueError("deprecated")
    rows = d.get("data")
    if not isinstance(rows, list) or not rows:
        raise ValueError("no data")
    return rows


def num(v, low, high):
    if v is None:
        return None
    if type(v) not in (int, float) or not math.isfinite(v) or not low <= v <= high:
        raise ValueError("value")
    return float(v)


def r1(v):
    return None if v is None else round(v, 1)


def newest_fitting(readings: list, candidates: list, minutes: int) -> tuple:
    """The newest candidate that is not half reported (see SHORT), and the times of the newer ones that are.

    A reading is (time, load, net import, {group: MW}), oldest first. The country's usual level and the last hours of
    each group come from `readings`; only `candidates` can be chosen."""
    def balance(r):
        _, load, net, mix = r
        return (sum(v or 0 for v in mix.values()) + net) / load if load and net is not None else None

    def group_fell(r):
        t, load, _, mix = r
        before = [b[3] for b in readings if timedelta(0) < t - b[0] <= timedelta(hours=SHORT_HOURS)]
        return any(before and statistics.median(b.get(g) or 0 for b in before) - (v or 0) > SHORT_GROUP * load
                   for g, v in mix.items() if g not in ("solar", "windOnshore", "windOffshore"))

    levels = [b for r in readings if (b := balance(r)) is not None]
    usual = statistics.median(levels) if len(levels) * minutes >= SHORT_NEEDS_HOURS * 60 else None
    short = set()
    for r in reversed(candidates):
        if candidates[-1][0] - r[0] > timedelta(hours=SHORT_HOURS):
            break
        level = balance(r)
        if usual is None or level is None or level >= usual - SHORT or not group_fell(r):
            return r[0], short
        short.add(r[0])
    return (candidates[-1][0] if candidates else None), set()


def recheck(row: dict) -> dict:
    """The same check on a country kept from an earlier run: its newest reading may have been stored half reported, and
    no new answer has corrected it. Works on the stored complete hours. `latest` can only move back, to an hour that is
    in the file and under that hour's own time; the hourly rows and fetchedAt stay as they are."""
    latest, groups = row.get("latest"), row.get("groupsReported") or []
    if not latest:
        return row
    hours = {}
    for r in row["hourly"]:
        f = dict(zip(HOURLY_FIELDS, r[1:]))
        if f["loadMw"] and all(f[g + "Mw"] is not None for g in groups):
            hours[utc(r[0])] = f
    readings = [(t, f["loadMw"], f["netImportMw"], {g: f[g + "Mw"] for g in groups}) for t, f in hours.items()]
    at = utc(latest["timeUtc"])
    t, _ = newest_fitting(readings, [r for r in readings if r[0] < at]
                          + [(at, latest["loadMw"], latest["netImportMw"], latest["mixMw"])], 60)
    if t == at:
        return row
    f = hours[t]
    return {**row, "latest": {"timeUtc": iso(t), **{k: f[k] for k in ("loadMw", "netImportMw", "renewableShareOfLoadPct")},
                              "mixMw": {g: f[g + "Mw"] for g in groups},
                              "missingSeries": (row.get("hourlyMissing") or {}).get(iso(t), [])}}


def project_power(d: dict, ec: str, now: datetime) -> dict:
    rows = envelope(d, "public_power", "MW", ec)
    minutes = d.get("interval_minutes")
    if minutes not in (15, 30, 60):
        raise ValueError("interval")
    ids = [s.get("id") for s in d.get("series") or []]
    if not ids or len(set(ids)) != len(ids):
        raise ValueError("series")
    unmapped = sorted(i for i in ids if i not in SERIES_GROUP and i not in NOT_GENERATION)
    points = []
    for row in rows:
        t = utc(row["timestamp"])
        if t > now:
            continue
        v = row.get("values") or {}
        if set(v) - set(ids):
            raise ValueError("values")
        clean = {}
        for k in ids:
            if k in ("renewable_share_of_load", "renewable_share_of_generation"):
                clean[k] = num(v.get(k), 0, 1000)
            elif k in ("cross_border_electricity_trading", "hydro_pumped_storage_consumption", "battery_consumption"):
                clean[k] = num(v.get(k), -100000, 100000)
            else:
                clean[k] = num(v.get(k), -1000, 300000)
        points.append((t, clean))
    points.sort(key=lambda p: p[0])
    if not points:
        raise ValueError("no points")
    # A series is active when it reported anything in the window; an active series missing at a point makes its
    # group (and that point) incomplete. Unknown production ids count as "other" and are named in the file.
    members = {g: [s for s in ids if SERIES_GROUP.get(s) == g] for g in GROUPS}
    members["other"] += unmapped
    active = {s for s in ids if any(p[1][s] is not None for p in points)}

    loads = [c["load"] for _, c in points if c.get("load")]
    median_load = statistics.median(loads) if loads else None

    def typical(s):
        vals = [abs(c[s]) for _, c in points if c[s] is not None]
        return statistics.median(vals) if vals else 0.0

    small = {s for s in active if median_load
             and typical(s) < (SMALL_STORAGE if s in STORAGE else SMALL_SERIES) * median_load}

    def field_values(c):
        out = {"loadMw": c.get("load"), "netImportMw": c.get("cross_border_electricity_trading"),
               "renewableShareOfLoadPct": c.get("renewable_share_of_load")}
        for g, ss in members.items():
            act = [s for s in ss if s in active]
            got = [c[s] for s in act if c[s] is not None]
            out[g + "Mw"] = sum(got) if got and all(c[s] is not None or s in small for s in act) else None
        return out

    table = [(t, field_values(c)) for t, c in points]
    # Major = a production series whose typical output exceeds 5% of typical load (solar excluded: it is 0 at
    # night). The latest point must have every major series reported and non-zero; a missing MINOR series is
    # allowed there, named in missingSeries, and its group shows the sum of what was reported.
    gen_active = [s for g in GROUPS for s in members[g] if s in active]
    major = {s for s in gen_active if median_load and SERIES_GROUP.get(s) != "solar" and typical(s) > 0.05 * median_load}

    def group_sums(c):
        out = {}
        for g in GROUPS:
            act = [s for s in members[g] if s in active]
            if act:
                got = [c[s] for s in act if c[s] is not None]
                out[g] = sum(got) if got else None
        return out

    readings = [(t, c.get("load"), c.get("cross_border_electricity_trading"), group_sums(c)) for t, c in points]
    usable = {t for t, c in points if c.get("load") is not None and median_load is not None
              and c["load"] >= 0.5 * median_load and all(c[s] for s in major)}
    newest, half_reported = newest_fitting(readings, [r for r in readings if r[0] in usable], minutes)
    latest = None
    if newest:
        c = dict(points)[newest]
        latest = (newest, c, {g: r1(v) for g, v in group_sums(c).items()}, sorted(s for s in gen_active if c[s] is None))
    gaps = {}
    for t, c in points:
        gaps.setdefault(iso(t.replace(minute=0, second=0, microsecond=0)), set()).update(s for s in gen_active if c[s] is None)
    hourly = {}
    per_hour = 60 // minutes
    for t, f in table:
        if t in half_reported:   # its generation is not known yet: blank, like any other gap
            f = {k: v if k in ("loadMw", "netImportMw") else None for k, v in f.items()}
        hourly.setdefault(t.replace(minute=0, second=0, microsecond=0), []).append(f)
    hour_rows = []
    for h in sorted(hourly):
        fs = hourly[h]
        if len(fs) != per_hour or h + timedelta(hours=1) > now:
            continue
        row = [iso(h)]
        for k in HOURLY_FIELDS:
            vals = [f[k] for f in fs]
            row.append(None if any(v is None for v in vals) else r1(sum(vals) / len(vals)))
        hour_rows.append(row)
    out = {"intervalMinutes": minutes, "timezone": d.get("timezone"),
           "sourceGeneratedAt": iso(utc(d["generated_at"])) if d.get("generated_at") else None,
           # Groups this country reports at all: an absent group is not part of its generation total, while a
           # reported group that is null in an hour makes that hour's total unknown.
           "groupsReported": [g for g in GROUPS if any(s in active for s in members[g])],
           "latest": None, "hourly": hour_rows[-HOURS:],
           # Series missing in an hour, as in latest.missingSeries. Their group is blank, or the sum of the others when
           # the missing one is small.
           "hourlyMissing": {r[0]: sorted(gaps[r[0]]) for r in hour_rows[-HOURS:] if gaps[r[0]]}}
    if unmapped:
        out["otherIncludes"] = unmapped
    if latest:
        t, c, mix, missing = latest
        out["latest"] = {"timeUtc": iso(t), "loadMw": r1(c["load"]),
                         "netImportMw": r1(c.get("cross_border_electricity_trading")),
                         "renewableShareOfLoadPct": r1(c.get("renewable_share_of_load")),
                         "mixMw": mix, "missingSeries": missing}
    return out


def project_flows(d: dict, ec: str, now: datetime) -> dict:
    rows = envelope(d, "cbpf", "GW", ec)
    sign = str((d.get("attributes") or {}).get("sign_convention") or "")
    if not sign.startswith("positive = import"):
        raise ValueError("sign convention")
    ids = [s.get("id") for s in d.get("series") or []]
    if "sum" not in ids or len(ids) < 2 or len(set(ids)) != len(ids):
        raise ValueError("series")
    borders = [i for i in ids if i != "sum"]
    points = []
    for row in rows:
        t = utc(row["timestamp"])
        if t > now:
            continue
        v = row.get("values") or {}
        points.append((t, {k: num(v.get(k), -100, 100) for k in ids}))
    points.sort(key=lambda p: p[0])
    if not points:
        raise ValueError("no points")
    # Trailing points often hold 0.0 for borders not yet reported. A border that carried flow in most of the window
    # must be non-zero for a point to count as complete.
    active = [b for b in borders if sum(1 for _, v in points if v[b]) * 2 >= len(points)]
    latest = None
    for t, v in reversed(points):
        if any(v[b] is None for b in borders) or v["sum"] is None or any(not v[b] for b in active):
            continue
        latest = (t, v)
        break
    hourly = {}
    for t, v in points:
        hourly.setdefault(t.replace(minute=0, second=0, microsecond=0), []).append(v)
    minutes = d.get("interval_minutes") or 60
    if minutes not in (15, 30, 60):
        raise ValueError("interval")
    per_hour = 60 // minutes
    hour_rows = []
    for h in sorted(hourly):
        vs = hourly[h]
        if len(vs) != per_hour or h + timedelta(hours=1) > now:
            continue
        if any(v[b] is None or (b in active and not v[b]) for v in vs for b in borders):
            continue
        hour_rows.append([iso(h)] + [round(sum(v[b] for v in vs) / len(vs) * 1000, 1) for b in borders])
    return {"intervalMinutes": minutes, "timezone": d.get("timezone"),
            "sourceGeneratedAt": iso(utc(d["generated_at"])) if d.get("generated_at") else None,
            "neighbours": [{"id": b, "code": NEIGHBOURS.get(b)} for b in borders],
            "latest": None if not latest else {
                "timeUtc": iso(latest[0]), "netImportMw": round(latest[1]["sum"] * 1000, 1),
                "byNeighbourMw": {b: round(latest[1][b] * 1000, 1) for b in borders}},
            "hourly": hour_rows[-HOURS:]}


def project_frequency(d: dict, now: datetime) -> dict:
    rows = envelope(d, "frequency", "Hz")
    region = (d.get("attributes") or {}).get("region")
    if region != "DE-Freiburg":
        raise ValueError("region")
    minutes = {}
    last = None
    for row in rows:
        t = utc(row["timestamp"])
        hz = num((row.get("values") or {}).get("frequency"), 45, 55)
        if hz is None or t > now:
            continue
        minutes.setdefault(t.replace(second=0, microsecond=0), []).append(hz)
        if last is None or t > last[0]:
            last = (t, hz)
    if not last:
        raise ValueError("no samples")
    out = [[iso(m), round(statistics.fmean(v), 4), min(v), max(v), len(v)] for m, v in sorted(minutes.items())]
    return {"region": region, "synchronousArea": "RG Continental Europe",
            "latest": {"timeUtc": iso(last[0]), "hz": last[1]},
            "minuteFields": ["meanHz", "minHz", "maxHz", "samples"], "minutes": out[-60:]}


def project_installed(d: dict, ec: str, now: datetime) -> dict:
    """Latest year (not after this one) for which Energy-Charts reports installed capacity, per Nordl group, in GW.
    A group is null when none of its series has a value that year."""
    rows = envelope(d, "installed_power", None, ec)
    units = {s.get("id"): s.get("unit") for s in d.get("series") or []}
    best = None
    for row in rows:
        # local calendar year as published ("2026-01-01T00:00:00+01:00" is the 2026 figure), not the UTC year
        ts = str(row.get("timestamp") or "")
        year = int(ts[:4]) if ts[:4].isdigit() else None
        v = row.get("values") or {}
        if year is None or year > now.year:
            continue
        gw = {}
        for group, choices in INSTALLED_GROUPS.items():
            gw[group] = None
            for ids in choices:
                vals = [num(v.get(i), 0, 2000) if units.get(i) == "GW" else None for i in ids]
                if vals[0] is not None:
                    vals = [x for x in vals if x is not None]
                    gw[group] = round(sum(vals), 3)
                    break
        if sum(x is not None for x in gw.values()) >= 3 and (best is None or year > best[0]):
            best = (year, gw)
    if best is None:
        raise ValueError("no installed capacity year")
    return {"year": best[0], "gw": best[1]}


class Bucket:
    """Local token bucket mirroring Energy-Charts' published limit, so we never knowingly exceed it."""

    def __init__(self, clock):
        self.clock, self.tokens, self.t = clock, float(BURST), clock()
        self.closed = False
        self.failures = 0     # failed answers in a row
        self.until = self.t   # set after a 429: no request before this time
        self.strikes = 0      # 429s seen; the second one closes the endpoint for the run

    def wait_time(self):
        now = self.clock()
        self.tokens = min(BURST, self.tokens + (now - self.t) * RATE_PER_MINUTE / 60)
        self.t = now
        base = 0.0 if self.tokens >= 1 else (1 - self.tokens) * 60 / RATE_PER_MINUTE
        return max(base, self.until - now)

    def rate_limited(self, retry_after: float) -> bool:
        """Energy-Charts answered 429 (its counter can include other clients on a shared runner address). The first
        time: empty the bucket and wait what it asks (30 to 120 s), then retry the same request. The second time:
        close the endpoint for this run. Returns True when the request should be retried."""
        self.strikes += 1
        if self.strikes >= 2:
            self.closed = True
            return False
        self.wait_time()
        self.tokens = 0.0
        self.until = self.clock() + min(max(float(retry_after or 60), 30.0), 120.0)
        return True

    def answered(self, ok: bool) -> None:
        """A source that is down costs a full timeout per country; after a few in a row the rest wait for the next run."""
        self.failures = 0 if ok else self.failures + 1
        self.closed = self.closed or self.failures >= GIVE_UP_AFTER

    def take(self):
        self.wait_time()
        self.tokens -= 1


def _down(e: Exception) -> bool:
    """No answer or a server error. A refused country (404) or a bad document says nothing about the next one."""
    if isinstance(e, urllib.error.HTTPError):
        return e.code >= 500
    return isinstance(e, OSError)   # URLError, timeouts and broken connections


def _age_order(previous: dict, section: str, endpoint: str) -> list:
    # Oldest success or failed attempt first, so a country the source cannot serve (Energy-Charts has no
    # country-level Danish public_power, 404) does not take the first request of every run.
    failed = previous.get("lastFailed") or {}

    def key(item):
        i, (code, _) = item
        fetched = ((previous.get(section) or {}).get(code) or {}).get("fetchedAt") or ""
        return (max(fetched, str(failed.get(endpoint + ":" + code) or "")), i)
    return [code for _, (code, _) in sorted(enumerate(COUNTRIES.items()), key=key)]


def collect(previous: dict, now: datetime, get=fetch, clock=time.monotonic, sleep=time.sleep,
            budget: float = BUDGET_SECONDS, parallel: bool | None = None) -> tuple[dict, dict]:
    """Returns (sections, report). Sections hold only entries refreshed in this run.

    From GitHub's runners Energy-Charts answers slowly (about 40 s a request on 21 Dec 2026, under 2 s from
    elsewhere), so a serial run is bound by response time, not by the rate limit. In parallel mode (the default with
    the real clock) public_power and cbpf each get their own thread, bucket and queue, so neither waits on the
    other's slow responses; each endpoint still stays within its own 2-a-minute limit. Injected clocks run serially
    so tests stay deterministic. The report carries per-endpoint request timings."""
    if parallel is None:
        parallel = clock is time.monotonic
    opened = clock()
    deadline = opened + budget
    buckets = {e: Bucket(clock) for e in ("public_power", "cbpf", "frequency", "installed_power")}
    start = int((now - timedelta(hours=HOURS + 2)).timestamp())
    end = int(now.timestamp())
    power, flows = _age_order(previous, "countries", "public_power"), _age_order(previous, "flows", "cbpf")
    fresh = {"countries": {}, "flows": {}, "frequency": None, "installed": {}, "lastFailed": {}}
    due = iso(now - timedelta(days=INSTALLED_EVERY_DAYS))
    have = previous.get("installed") or {}
    installed = [c for c in _age_order(previous, "installed", "installed_power")
                 if str((have.get(c) or {}).get("fetchedAt") or "") < due]
    installed = installed[:3 if any(c not in have for c in installed) else 1]   # faster first fill, then monthly
    report = {"ok": [], "failed": {}, "rateLimited": [], "notReached": 0}
    seconds: dict[str, list[float]] = {}
    lock = threading.Lock()

    def drain(jobs: list) -> None:
        while jobs:
            ready = [j for j in jobs if not buckets[j[0]].closed]
            if not ready:
                return
            waits = [(buckets[j[0]].wait_time(), n, j) for n, j in enumerate(ready)]
            wait, _, job = min(waits)
            if clock() + wait > deadline:
                return
            if wait:
                sleep(wait)
            jobs.remove(job)
            if request(*job, wait):
                jobs.insert(0, job)  # rate-limited once: the same request goes first after the wait

    def request(endpoint: str, code: str | None, waited: float = 0.0) -> bool:
        bucket = buckets[endpoint]
        bucket.take()
        label = endpoint + (":" + code if code else "")
        began = clock()
        outcome, retry = "ok", False
        try:
            result = _request(endpoint, code)
            with lock:
                bucket.answered(True)
                if endpoint == "frequency":
                    fresh["frequency"] = result
                elif endpoint == "installed_power":
                    fresh["installed"][code] = result
                else:
                    fresh["countries" if endpoint == "public_power" else "flows"][code] = result
                report["ok"].append(label)
        except RateLimited as e:
            with lock:
                retry = bucket.rate_limited(e.retry_after)
                report["rateLimited"].append(label)
            outcome = "rate-limited, retrying after the wait" if retry else "rate-limited again, endpoint closed"
        except Exception as e:  # one country never stops the run; the last good entry is kept
            outcome = type(e).__name__
            with lock:
                report["failed"][label] = type(e).__name__ + (": " + str(e)[:40] if isinstance(e, ValueError) else "")
                fresh["lastFailed"][label] = iso(now)
                bucket.answered(not _down(e))
        finally:
            with lock:
                seconds.setdefault(endpoint, []).append(clock() - began)
            if parallel:  # real runs only: one line per request, so pacing can be read from the job log
                print(f"  europe grid request {label}: started +{began - opened:.1f}s after waiting {waited:.1f}s, "
                      f"took {clock() - began:.1f}s, {outcome}", flush=True)
        return retry

    def _request(endpoint: str, code: str | None) -> dict:
        if endpoint == "frequency":
            d = get(f"frequency?region=DE-Freiburg&start={end - 3600}&end={end}")
            return {**project_frequency(d, now), "fetchedAt": iso(now)}
        ec, name = COUNTRIES[code]
        if endpoint == "installed_power":
            d = get(f"installed_power?country={ec}&time_step=yearly&installation_decommission=false")
            return {"name": name, "ecCode": ec, "fetchedAt": iso(now), **project_installed(d, ec, now)}
        d = get(f"{endpoint}?country={ec}&start={start}&end={end}")
        project = project_power if endpoint == "public_power" else project_flows
        return {"name": name, "ecCode": ec, "fetchedAt": iso(now), **project(d, ec, now)}

    if parallel:
        queues = [[("frequency", None)] + [("installed_power", c) for c in installed],
                  [("public_power", c) for c in power], [("cbpf", c) for c in flows]]
        threads = [threading.Thread(target=drain, args=(q,), daemon=True) for q in queues]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    else:
        jobs = [("frequency", None)] + [("installed_power", c) for c in installed]
        for i in range(max(len(power), len(flows))):
            if i < len(power):
                jobs.append(("public_power", power[i]))
            if i < len(flows):
                jobs.append(("cbpf", flows[i]))
        queues = [jobs]
        drain(jobs)
    report["notReached"] = sum(len(q) for q in queues)
    report["seconds"] = {e: {"requests": len(v), "mean": round(statistics.fmean(v), 1), "max": round(max(v), 1)}
                         for e, v in sorted(seconds.items())}
    return fresh, report


def merge(previous: dict, fresh: dict, now: datetime) -> dict:
    cutoff = iso(now - timedelta(days=KEEP_DAYS))

    def keep(section):
        out = {}
        for code in COUNTRIES:
            row = fresh[section].get(code) or (previous.get(section) or {}).get(code)
            if row and str(row.get("fetchedAt") or "") >= cutoff:
                out[code] = row
        return out

    failed = {k: v for k, v in {**(previous.get("lastFailed") or {}), **fresh["lastFailed"]}.items()
              if isinstance(v, str) and v >= cutoff and k.split(":")[0] in ("public_power", "cbpf", "frequency",
                                                                           "installed_power")}
    for section, endpoint in (("countries", "public_power"), ("flows", "cbpf"), ("installed", "installed_power")):
        for code in fresh[section]:
            failed.pop(endpoint + ":" + code, None)
    old = iso(now - timedelta(days=INSTALLED_KEEP_DAYS))
    inst = {}
    for code in COUNTRIES:
        row = fresh["installed"].get(code) or (previous.get("installed") or {}).get(code)
        if row and str(row.get("fetchedAt") or "") >= old:
            inst[code] = row
    freq = fresh["frequency"] or previous.get("frequency")
    if freq and str(freq.get("fetchedAt") or "") < cutoff:
        freq = None
    return {
        "schemaVersion": 1, "provider": "Energy-Charts (Fraunhofer ISE)", "sourceUrl": SOURCE, "apiUrl": API,
        "license": LICENSE, "licenseUrl": LICENSE_URL, "attribution": ATTRIBUTION, "collectedAt": iso(now),
        "units": {"power": "MW", "share": "%", "frequency": "Hz", "installed": "GW"},
        "note": ("Per country. 'latest' is the newest complete point (all reported types present, and generation plus "
                 "net import not far under its usual level against demand); hourly rows are "
                 "UTC hour-start means of complete hours only, gaps stay null; 'hourlyMissing' names the series missing "
                 "in an hour, whose group is then null, or the sum of the others when the missing one is small. netImportMw: Energy-Charts sign, "
                 "positive = import. Countries are refreshed in rotation (Energy-Charts rate limit); each entry "
                 "carries its own fetchedAt. Great Britain: see gb-fuel-mix-v1.json (Elexon). 'installed': yearly "
                 "installed capacity per group (GW), one country refreshed per run, each about monthly. 'corrections': hours whose "
                 "first total was compared with the last one, how many were corrected by more than 10%, and 'early': true when "
                 "that is often (null = not enough hours yet)."),
        "groups": list(GROUPS), "hourlyFields": HOURLY_FIELDS,
        "countries": keep("countries"), "flows": keep("flows"), "frequency": freq, "installed": inst,
        "lastFailed": dict(sorted(failed.items())),
    }


def validate(d: dict, now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    fixed = {"schemaVersion": 1, "provider": "Energy-Charts (Fraunhofer ISE)", "sourceUrl": SOURCE, "apiUrl": API,
             "license": LICENSE, "licenseUrl": LICENSE_URL, "attribution": ATTRIBUTION,
             "groups": list(GROUPS), "hourlyFields": HOURLY_FIELDS}
    if any(d.get(k) != v for k, v in fixed.items()):
        raise ValueError("europe grid provenance")
    collected = utc(d["collectedAt"])
    if collected > now + timedelta(minutes=5):
        raise ValueError("europe grid vintage")
    if not isinstance(d.get("countries"), dict) or not isinstance(d.get("flows"), dict):
        raise ValueError("europe grid sections")
    if not d["countries"] and not d["flows"] and not d.get("frequency") and not (d.get("backup") or {}).get("countries"):
        raise ValueError("europe grid empty")
    for section in ("countries", "flows"):
        for code, row in d[section].items():
            if code not in COUNTRIES or row.get("ecCode") != COUNTRIES[code][0]:
                raise ValueError("europe grid country")
            if utc(row["fetchedAt"]) > collected:
                raise ValueError("europe grid fetch time")
            latest = row.get("latest")
            if latest is not None and utc(latest["timeUtc"]) > utc(row["fetchedAt"]):
                raise ValueError("europe grid latest time")
            if section == "countries" and not set(row.get("groupsReported") or []) <= set(GROUPS):
                raise ValueError("europe grid groups")
            if not set(row.get("hourlyMissing") or {}) <= {r[0] for r in row["hourly"]}:
                raise ValueError("europe grid hourly missing")
            width = 1 + (len(HOURLY_FIELDS) if section == "countries" else len(row["neighbours"]))
            prev = None
            for r in row["hourly"]:
                if len(r) != width or (prev and r[0] <= prev):
                    raise ValueError("europe grid hourly")
                if any(v is not None and (type(v) not in (int, float) or not math.isfinite(v)) for v in r[1:]):
                    raise ValueError("europe grid value")
                prev = r[0]
    for code, row in (d.get("installed") or {}).items():
        if code not in COUNTRIES or row.get("ecCode") != COUNTRIES[code][0] or utc(row["fetchedAt"]) > collected:
            raise ValueError("europe grid installed")
        if set(row.get("gw") or {}) != set(INSTALLED_GROUPS) or any(
                v is not None and (type(v) not in (int, float) or not 0 <= v <= 2000) for v in row["gw"].values()):
            raise ValueError("europe grid installed value")
    if d.get("backup") is not None:
        grid_backup.validate(d["backup"], list(GROUPS), HOURLY_FIELDS, now + timedelta(minutes=5))
    for code, c in (d.get("corrections") or {}).items():
        if code not in COUNTRIES or not 0 <= c["over"] <= c["hours"] or c["early"] not in (True, False, None):
            raise ValueError("europe grid corrections")
    f = d.get("frequency")
    if f is not None and not (45 <= f["latest"]["hz"] <= 55 and len(f["minutes"]) <= 60):
        raise ValueError("europe grid frequency")
    return True


def write(path: Path, doc: dict):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n",
                   encoding="utf-8")
    tmp.replace(path)


def refresh(root, get=fetch, now=None, clock=time.monotonic, sleep=time.sleep, budget=None,
            backup=None, cables=None):
    now = (now or datetime.now(timezone.utc)).replace(microsecond=0)
    path = Path(root) / NAME
    previous = {}
    if path.exists():
        try:
            previous = json.loads(path.read_text(encoding="utf-8"))
            validate(previous, now)
        except Exception as e:
            print("  ! europe grid: previous file not reused:", type(e).__name__)
            previous = {}
    budget = budget if budget is not None else float(os.environ.get("EUROPE_GRID_SECONDS") or BUDGET_SECONDS)
    fresh, report = collect(previous, now, get=get, clock=clock, sleep=sleep, budget=budget)
    doc = merge(previous, fresh, now)
    doc["backup"] = grid_backup.section(doc["countries"], doc["flows"], previous.get("backup"), list(GROUPS),
                                        HOURLY_FIELDS, now, backup or grid_backup.fetch,
                                        cables or (None if backup else grid_backup.fetch_cables))
    for code, row in doc["countries"].items():   # no new answer in this run, and not shown from ENTSO-E either
        if code not in fresh["countries"] and code not in doc["backup"]["countries"]:
            doc["countries"][code] = recheck(row)
    record = grid_corrections.collect(root, COUNTRIES, fresh["countries"], HOURLY_FIELDS)
    doc["corrections"] = {code: grid_corrections.verdict(s) for code, s in record.items()}
    if not report["ok"]:
        print("EUROPE_GRID " + json.dumps(report))
        if doc["backup"]["status"] != "ok" or not (doc["backup"]["countries"] or doc["backup"]["flows"]):
            raise RuntimeError("europe grid: nothing collected; previous file kept")
        doc["collectedAt"] = previous.get("collectedAt") or doc["collectedAt"]   # nothing new from Energy-Charts
    validate(doc, now)
    write(path, doc)
    print("EUROPE_GRID " + json.dumps({**report, "countries": len(doc["countries"]), "flows": len(doc["flows"]),
                                       "frequency": bool(doc["frequency"]), "installed": len(doc["installed"]),
                                       "backup": sorted(doc["backup"]["countries"]),
                                       "backupFlows": sorted(doc["backup"]["flows"])}))
    return doc


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, required=True)
    ap.add_argument("--budget", type=float)
    a = ap.parse_args()
    a.root.mkdir(parents=True, exist_ok=True)
    refresh(a.root, budget=a.budget)
