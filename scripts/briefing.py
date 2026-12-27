"""Today in energy: a daily briefing written from our own published data.

Every series we hold is scored against its own normal (the last 30 days, the same week in earlier years, or the
same week a year ago, whichever the data supports), records and big jumps score extra, and the strongest few
stories across power, gas, oil and the world are written with fixed templates. No AI model writes anything.

Rules the templates keep:
- every sentence carries its number, its source and its time;
- causes are never guessed: a story says what moved and by how much, not why;
- estimates are labelled;
- data up to 2 hours old gets no age text, older data says "as of ... · N h ago" (or "N d ago");
- a missing or stale source drops its story; nothing is ever shown as zero in its place;
- where two published files hold the same series, the one with the newest day is read;
- a claim about a whole country needs the source's own national figure, never our sum of its parts;
- a published text that turns out wrong is not rewritten: the story keeps it and gets a visible "correction"
  {said, right, corrected}, which a later run of the same day keeps.

Usage: python scripts/briefing.py [--data data] [--out data/briefings] [--now 2026-12-22T06:20:00Z]
       python scripts/briefing.py --correct 2026-12-22 brent --said "what it said" --right "what is right"
"""
from __future__ import annotations

import argparse
import json
import math
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

SCHEMA = 1
AGE_NOTE_HOURS = 2
MAX_PER_TOPIC = 2
MAX_STORIES = 4          # plus the Tomorrow item, so at most 5
MIN_SCORE = 0.5
MIN_HISTORY_DAYS = 14
PRICE_MAX_WEEKDAYS = 4   # a daily market price older than this many weekdays is not news
NO_ZONES = ("NO1", "NO2", "NO3", "NO4", "NO5")

TOPICS = ("power", "gas", "oil", "world")


# ------------------------------------------------------------------ formatting
def num(x: float, d: int = 0) -> str:
    s = f"{abs(x):,.{d}f}"
    return ("\u2212" if x < 0 and float(s.replace(",", "")) != 0 else "") + s


def signed(x: float, d: int = 1) -> str:
    return ("+" if x > 0 else "") + num(x, d)


def eur(x: float) -> str:
    return ("\u2212" if x < 0 else "") + "\u20ac" + num(abs(x), 0 if abs(x) >= 10 else 1) + "/MWh"


def day_label(d: date | str) -> str:
    d = date.fromisoformat(d[:10]) if isinstance(d, str) else d
    return f"{d.day} {d.strftime('%b')}"


def since_label(d: date, today: date) -> str:
    """A day in the past; with its year when that is not this year, so that a day a year ago is not read as today."""
    return day_label(d) if d.year == today.year else f"{day_label(d)} {d.year}"


def hour_label(t: datetime) -> str:
    return t.strftime("%H:%M") + " UTC"


def parse_time(s) -> datetime | None:
    if not s:
        return None
    if isinstance(s, datetime):
        return s if s.tzinfo else s.replace(tzinfo=timezone.utc)
    s = str(s)
    if len(s) == 10:
        return datetime.fromisoformat(s).replace(tzinfo=timezone.utc)
    t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def age_note(as_of, now: datetime, date_only: bool = False) -> str | None:
    """None when the data is at most 2 hours old; otherwise 'as of <time> · N h ago' (or 'N d ago')."""
    t = parse_time(as_of)
    if t is None:
        return None
    hours = (now - t).total_seconds() / 3600
    if hours <= AGE_NOTE_HOURS:
        return None
    when = day_label(t.date()) if date_only else f"{day_label(t.date())} {t.strftime('%H:%M')} UTC"
    ago = f"{int(hours)} h ago" if hours < 48 else f"{int(hours // 24)} d ago"
    return f"as of {when} \u00b7 {ago}"


# ------------------------------------------------------------------ statistics
def stats(values: list[float]) -> tuple[float, float]:
    vals = [v for v in values if v is not None and math.isfinite(v)]
    if not vals:
        return float("nan"), float("nan")
    m = sum(vals) / len(vals)
    return m, math.sqrt(sum((v - m) ** 2 for v in vals) / len(vals))


def zscore(x: float, history: list[float], floor: float) -> float:
    """How unusual x is against its history; floor keeps a near-flat history from turning noise into news."""
    m, s = stats(history)
    return (x - m) / max(s, floor)


def pct(x: float, ref: float) -> float | None:
    return None if not ref else (x - ref) / abs(ref) * 100


def weekdays_since(d: date, today: date) -> int:
    """Weekdays after d, up to and including today. Public holidays count as weekdays, so the limit is on the strict side."""
    return sum((d + timedelta(days=i)).weekday() < 5 for i in range(1, (today - d).days + 1))


def load(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def story(kind, topic, score, title, detail, source, source_url, as_of, now, *, date_only=False, estimate=False,
          link=None, spark=None, extra=None):
    out = {"type": kind, "topic": topic, "score": round(float(score), 3), "title": title, "detail": detail,
           "source": source, "sourceUrl": source_url, "asOf": as_of, "ageNote": age_note(as_of, now, date_only),
           "estimate": estimate, "link": link or {"href": "#overview", "label": "Overview"}}
    if spark:
        out["spark"] = spark
    if extra:
        out.update(extra)
    return out


# ------------------------------------------------------------------ power: day-ahead prices
def zone_names(energy) -> dict:
    names = {r["zone"]: r.get("name") or r["zone"] for r in (energy or {}).get("europe") or []}
    for z in (energy or {}).get("zones") or []:
        names.setdefault(z["zone"], ("Norway " if z.get("country") == "NO" else "Sweden ") + z["zone"])
    return names


def price_days(archive_rows, energy, today: date) -> tuple[dict, dict, dict]:
    """Daily average €/MWh per zone and day; today's slots (time, €/MWh) per zone; source per zone."""
    days, slots, sources = {}, {}, {}
    for r in archive_rows or []:
        try:
            d = date.fromisoformat(r["delivery_date"])
            vals = [v for v in r["prices"] if v is not None]
        except (KeyError, TypeError, ValueError):
            continue
        if vals and d <= today:
            days.setdefault(r["zone"], {})[d] = sum(vals) / len(vals)
            sources.setdefault(r["zone"], (r.get("attribution") or "Energy-Charts", r.get("source")))
            if d == today and r.get("start_utc") and r.get("interval_seconds"):
                t0 = parse_time(r["start_utc"])
                slots[r["zone"]] = [(t0 + timedelta(seconds=i * r["interval_seconds"]), v)
                                    for i, v in enumerate(r["prices"]) if v is not None]
    for r in (energy or {}).get("europe") or []:
        if r.get("stale") or r.get("date") != today.isoformat() or not r.get("complete"):
            continue
        pts = [(parse_time(t), c * 10) for t, c in zip(r.get("startsUtc") or [], r.get("cents") or []) if c is not None]
        if pts:
            slots[r["zone"]] = pts
            days.setdefault(r["zone"], {})[today] = sum(v for _, v in pts) / len(pts)
            sources[r["zone"]] = (r.get("priceSource") or "Energy-Charts", r.get("sourceUrl"))
    for z in (energy or {}).get("zones") or []:
        t = z.get("today") or {}
        if z.get("stale") or t.get("date") != today.isoformat() or not t.get("eur"):
            continue
        pts = [(parse_time(s), e * 1000) for s, e in zip(t.get("hourStartsUtc") or [], t["eur"]) if e is not None]
        if pts:
            slots[z["zone"]] = pts
            days.setdefault(z["zone"], {})[today] = sum(v for _, v in pts) / len(pts)
            sources[z["zone"]] = (z.get("displaySource") or "Nord Pool day-ahead", t.get("sourceUrl"))
    # hourly averages, so stories and map links name whole hours (15-minute zones average their four slots)
    for zone, pts in slots.items():
        acc = {}
        for t, v in pts:
            acc.setdefault(t.replace(minute=0, second=0, microsecond=0), []).append(v)
        slots[zone] = sorted((t, sum(a) / len(a)) for t, a in acc.items())
    return days, slots, sources


def price_stories(archive_rows, energy, now: datetime) -> list[dict]:
    today = now.date()
    days, slots, sources = price_days(archive_rows, energy, today)
    names = zone_names(energy)
    scored = []
    for zone, series in days.items():
        if today not in series:
            continue
        hist_days = sorted(d for d in series if today - timedelta(days=30) <= d < today)
        if len(hist_days) < MIN_HISTORY_DAYS:
            continue
        hist = [series[d] for d in hist_days]
        x = series[today]
        z = zscore(x, hist, floor=3.0)
        scored.append((z, zone, x, hist, hist_days))
    out = []
    for direction in (1, -1):
        cands = [c for c in scored if c[0] * direction > 0]
        if not cands:
            continue
        z, zone, x, hist, hist_days = max(cands, key=lambda c: c[0] * direction)
        series = days[zone]   # this zone's own days: the loop above ends with those of another zone
        normal = sum(hist) / len(hist)
        record = x > max(hist) if direction > 0 else x < min(hist)
        p = pct(x, normal)
        name = names.get(zone, zone)
        peak_t, peak_v = (max if direction > 0 else min)(slots.get(zone) or [(None, None)], key=lambda s: s[1] if s[1] is not None else 0)
        word = "above" if direction > 0 else "below"
        rel = f"{num(abs(p))}% {word} normal" if p is not None and abs(normal) >= 5 else f"{eur(abs(x - normal))} {word} normal"
        # a record of the 30 days: name the last day that went as far, or say when our records begin. With less than 30 days of figures nothing is said about records
        record = record and (today - min(series)).days >= 30
        beyond = [d for d in series if d < today and (series[d] - x) * direction >= 0]
        if record:
            title = (f"{name} power at {eur(x)}, the {'highest' if direction > 0 else 'lowest'} since "
                     + (since_label(max(beyond), today) if beyond else f"our records began on {since_label(min(series), today)}"))
        else:
            title = f"{name} power at {eur(x)}, {rel}"
        detail = (f"The day-ahead average for {day_label(today)} is {eur(x)} against a 30-day normal of {eur(normal)}"
                  + (f"; the {'dearest' if direction > 0 else 'cheapest'} hour is {eur(peak_v)} at {hour_label(peak_t)}" if peak_t else "")
                  + ".")
        src, url = sources.get(zone, ("Energy-Charts", None))
        link = {"href": "#overview", "view": "europe", "layer": "price", "label": "Price map"}
        if peak_t:
            link.update(hour=peak_t.replace(minute=0, second=0, microsecond=0).isoformat().replace("+00:00", "Z"),
                        label=f"Price map at {hour_label(peak_t)}")
        out.append(story("price_high" if direction > 0 else "price_low", "power", min(abs(z), 5) + (1 if record else 0),
                         title, detail, f"Day-ahead prices: {src}", url, today.isoformat(), now, date_only=True, link=link,
                         spark={"values": [round(v, 2) for v in hist + [x]], "normal": round(normal, 2), "unit": "\u20ac/MWh",
                                "from": hist_days[0].isoformat(), "to": today.isoformat()},
                         extra={"zone": zone, "value": round(x, 2), "normal": round(normal, 2), "record": record}))
        out[-1]["ageNote"] = None   # a delivery-day price is dated by its day, not by when it was fetched
    return out


def negative_price_story(archive_rows, energy, now: datetime) -> dict | None:
    today = now.date()
    _, slots, sources = price_days(archive_rows, energy, today)
    names = zone_names(energy)
    neg = {}
    for zone, pts in slots.items():
        below = [(t, v) for t, v in pts if v < 0]
        if below:
            neg[zone] = (min(below, key=lambda s: s[1]), len(below) * (pts[1][0] - pts[0][0]).total_seconds() / 3600 if len(pts) > 1 else len(below))
    if not neg:
        return None
    zone, ((t, v), hours) = min(neg.items(), key=lambda kv: kv[1][0][1])
    others = sorted(z for z in neg if z != zone)
    title = f"Power below zero in {len(neg)} zone{'s' if len(neg) > 1 else ''} on {day_label(today)}"
    detail = (f"{names.get(zone, zone)} reaches {eur(v)} at {hour_label(t)} and stays below zero for {num(hours, 1 if hours % 1 else 0)} h in the day-ahead market"
              + (f"; {', '.join(others[:4])}{' and more' if len(others) > 4 else ''} also go below zero." if others else "."))
    src, url = sources.get(zone, ("Energy-Charts", None))
    hour = t.replace(minute=0, second=0, microsecond=0).isoformat().replace("+00:00", "Z")
    s = story("negative_prices", "power", min(2.5 + 0.3 * len(neg), 4.5), title, detail, f"Day-ahead prices: {src}", url,
              today.isoformat(), now, date_only=True,
              link={"href": "#overview", "view": "europe", "layer": "price", "hour": hour, "label": f"Price map at {hour_label(t)}"},
              extra={"zones": sorted(neg), "value": round(v, 2)})
    s["ageNote"] = None
    return s


def tomorrow_story(energy, now: datetime) -> dict:
    """Always returned: tomorrow's published day-ahead prices, or a note on when they come."""
    tomorrow = now.date() + timedelta(days=1)
    names = zone_names(energy)
    rows = []
    for z in (energy or {}).get("zones") or []:
        t, td = z.get("tomorrow") or {}, z.get("today") or {}
        if t.get("date") != tomorrow.isoformat() or not t.get("eur"):
            continue
        pts = [(parse_time(s), e * 1000) for s, e in zip(t.get("hourStartsUtc") or [], t["eur"]) if e is not None]
        if not pts:
            continue
        avg = sum(v for _, v in pts) / len(pts)
        today_vals = [e * 1000 for e in td.get("eur") or [] if e is not None] if td.get("date") == now.date().isoformat() else []
        rows.append({"zone": z["zone"], "avg": avg, "peak": max(pts, key=lambda p: p[1]), "low": min(pts, key=lambda p: p[1]),
                     "today": sum(today_vals) / len(today_vals) if today_vals else None,
                     "source": z.get("displaySource") or "Nord Pool day-ahead", "url": t.get("sourceUrl"),
                     "retrieved": t.get("retrievedAt")})
    link = {"href": "#day", "label": "Hourly prices"}
    if not rows:
        return story("tomorrow", "tomorrow", 0, f"Tomorrow's prices come after the noon auction",
                     f"Day-ahead prices for {day_label(tomorrow)} are published around 12:45 CET; this briefing adds them at 12:50 UTC.",
                     "Nord Pool day-ahead auction", None, None, now, link=link, extra={"pending": True})
    cheap, dear = min(rows, key=lambda r: r["avg"]), max(rows, key=lambda r: r["avg"])
    both = [r for r in rows if r["today"] is not None]
    change = pct(sum(r["avg"] for r in both) / len(both), sum(r["today"] for r in both) / len(both)) if both else None
    countries = "Norway and Sweden" if any(r["zone"].startswith("SE") for r in rows) and any(r["zone"].startswith("NO") for r in rows) else ("Norway" if rows[0]["zone"].startswith("NO") else "Sweden")
    title = f"Tomorrow in {countries}: {eur(cheap['avg'])} to {eur(dear['avg'])}"
    detail = (f"Day-ahead averages for {day_label(tomorrow)} run from {names.get(cheap['zone'], cheap['zone'])} at {eur(cheap['avg'])} "
              f"to {names.get(dear['zone'], dear['zone'])} at {eur(dear['avg'])}, whose dearest hour is {eur(dear['peak'][1])} at {hour_label(dear['peak'][0])}"
              + (f"; across these {len(both)} zones that is {num(abs(change))}% {'above' if change > 0 else 'below'} today." if change is not None and abs(change) >= 0.5 else "."))
    s = story("tomorrow", "tomorrow", 0, title, detail, f"Day-ahead prices: {dear['source']} (Nord Pool)", dear["url"],
              tomorrow.isoformat(), now, date_only=True, link=link,
              extra={"zones": sorted(r["zone"] for r in rows), "value": round(dear["avg"], 2)})
    s["ageNote"] = None
    return s


# ------------------------------------------------------------------ power: hydro reservoirs
def reservoir_story(energy, now: datetime) -> dict | None:
    """Fill and energy are NVE's own row for all of Norway (omrType NO); the five price zones do not add up to it.
    The normal is NVE's own median for the week, for the country and for each zone."""
    r = (energy or {}).get("reservoirs") or {}
    number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    national = r.get("national") or {}
    if not number(national.get("fill")) or not number(national.get("twh")) or not number(national.get("normal")) or not r.get("year") or not r.get("week"):
        return None
    zones = {k: v for k, v in (r.get("zones") or {}).items()
             if k in NO_ZONES and all(number(v.get(f)) for f in ("normal", "fill"))}
    if len(zones) != len(NO_ZONES):     # a normal for part of the country says nothing about the whole
        return None
    week_end = date.fromisocalendar(int(r["year"]), int(r["week"]), 7)
    if (now.date() - week_end).days > 16:
        return None
    fill = national["fill"] * 100
    normal = national["normal"] * 100
    dev = fill - normal
    far_zone, far = max(zones.items(), key=lambda kv: abs(kv[1]["fill"] - kv[1]["normal"]))
    word = "above" if dev > 0 else "below"
    title = f"Norway's reservoirs {num(fill, 1)}% full, {num(abs(dev), 1)} points {word} normal"
    detail = (f"In week {r['week']} Norway's reservoirs hold {num(national['twh'], 1)} TWh. Normal for the week is {num(normal, 1)}%, "
              f"NVE's own median; {far_zone} is furthest off at "
              f"{num(far['fill'] * 100, 1)}% (median {num(far['normal'] * 100, 1)}%).")
    return story("reservoirs", "power", min(abs(dev) / 4, 4), title, detail, "NVE reservoir statistics (magasinstatistikk)",
                 "https://biapi.nve.no/magasinstatistikk/", week_end.isoformat(), now, date_only=True,
                 link={"href": "#hydro", "label": "Hydro reservoirs"},
                 extra={"value": round(fill, 2), "normal": round(normal, 2), "week": r["week"]})


# ------------------------------------------------------------------ gas
def gas_storage_story(archive_rows, energy, now: datetime) -> dict | None:
    by_day = {}
    for row in archive_rows or []:
        if row.get("code") == "EU" and row.get("date") and isinstance(row.get("changePct"), (int, float)):
            by_day[row["date"]] = row
    for row in ((energy or {}).get("gasStorage") or {}).get("countries") or []:
        if row.get("code") == "EU" and row.get("date") and isinstance(row.get("changePct"), (int, float)):
            by_day[row["date"]] = {**row, "source": by_day.get(row["date"], {}).get("source", "https://agsi.gie.eu/")}
    if not by_day:
        return None
    latest_day = max(by_day)
    latest = by_day[latest_day]
    d = date.fromisoformat(latest_day)
    if (now.date() - d).days > 5:
        return None
    hist_days = sorted(k for k in by_day if d - timedelta(days=30) <= date.fromisoformat(k) < d)
    if len(hist_days) < MIN_HISTORY_DAYS:
        return None
    hist = [by_day[k]["changePct"] for k in hist_days]
    x = latest["changePct"]
    z = zscore(x, hist, floor=0.03)
    normal = sum(hist) / len(hist)
    if x < 0 and normal < 0:
        pace = "faster than" if x < normal else "slower than"
        title = f"EU gas storage {num(latest['fullPct'], 1)}% full, drawing down {pace} usual"
    else:
        title = f"EU gas storage {num(latest['fullPct'], 1)}% full, {('up' if x > 0 else 'down' if x < 0 else 'flat')} {num(abs(x), 2)} points in a day"
    detail = (f"On gas day {day_label(d)} Europe's storage changed by {signed(x, 2)} points to {num(latest['fullPct'], 1)}% "
              f"({num(latest.get('twh') or 0, 0)} TWh); the 30-day average change is {signed(normal, 2)} points a day.")
    return story("gas_storage", "gas", min(abs(z), 4), title, detail, "GIE AGSI", latest.get("source") or "https://agsi.gie.eu/",
                 latest_day, now, date_only=True,
                 link={"href": "#overview", "view": "europe", "layer": "gas", "scroll": "ov2-gas", "label": "Gas chart"},
                 spark={"values": [round(v, 3) for v in hist + [x]], "normal": round(normal, 3), "unit": "points a day",
                        "from": hist_days[0], "to": latest_day},
                 extra={"value": x, "normal": round(normal, 3)})


def lng_story(flows, now: datetime) -> dict | None:
    if not flows or not flows.get("countries"):
        return None
    try:
        li = flows["rowFields"].index("lng")
        di = flows["rowFields"].index("gasDay")
    except (KeyError, ValueError):
        return None
    per_day = {}
    for code, c in flows["countries"].items():
        for row in c.get("rows") or []:
            if row[li] is not None:
                per_day.setdefault(row[di], {})[code] = row[li]
    if not per_day:
        return None
    seen = {code for day in per_day.values() for code in day}
    # The newest gas day fills up for hours after it ends (05:00 UTC), and an operator can be missing: such a day would read as a fall
    collected = datetime.fromisoformat(str(flows.get("collectedAt") or now.isoformat()).replace("Z", "+00:00"))
    ended = lambda k: datetime.fromisoformat(k + "T05:00:00+00:00") + timedelta(days=1)
    gaps = {k for c in flows["countries"].values() for k, fields in (c.get("incomplete") or {}).items() if "lng" in fields}
    per_day = {k: v for k, v in per_day.items() if k not in gaps and collected - ended(k) >= timedelta(hours=12)}
    complete = [d for d in sorted(per_day) if len(per_day[d]) >= 0.8 * len(seen)]
    if not complete:
        return None
    latest = complete[-1]
    d = date.fromisoformat(latest)
    if (now.date() - d).days > 5:
        return None
    members = set(per_day[latest])
    hist_days = [k for k in sorted(per_day) if d - timedelta(days=30) <= date.fromisoformat(k) < d and members <= set(per_day[k])]
    if len(hist_days) < MIN_HISTORY_DAYS:
        return None
    total = lambda k: sum(per_day[k][c] for c in members)
    hist = [total(k) for k in hist_days]
    x = total(latest)
    normal = sum(hist) / len(hist)
    z = zscore(x, hist, floor=max(normal * 0.03, 1))
    p = pct(x, normal)
    title = f"LNG into Europe at {num(x)} GWh a day, {num(abs(p))}% {'above' if p > 0 else 'below'} normal"
    detail = (f"ENTSOG shows {num(x)} GWh of LNG sent into the grids of {len(members)} countries on gas day {day_label(d)} "
              f"(provisional), against a 30-day normal of {num(normal)} GWh a day.")
    return story("lng", "gas", min(abs(z), 4), title, detail, flows.get("attribution") or "ENTSOG Transparency Platform",
                 flows.get("sourceUrl"), latest, now, date_only=True,
                 link={"href": "#overview", "view": "europe", "layer": "gas", "scroll": "ov2-gas", "label": "Gas chart"},
                 spark={"values": [round(v) for v in hist + [x]], "normal": round(normal), "unit": "GWh/d", "from": hist_days[0], "to": latest},
                 extra={"value": round(x, 1), "normal": round(normal, 1), "countries": len(members)})


# ------------------------------------------------------------------ oil
def brent_points(oil, reference, today: date) -> tuple[list, str | None]:
    """EIA's Brent spot price from the published file with the newest day. oil-flow-v1.json is collected once a week,
    economic-reference-v1.json all day. The files are never mixed: one series, one source."""
    found = []
    prices = (oil or {}).get("prices") or {}
    ref = next((r for r in (reference or {}).get("series") or [] if r.get("key") == "eia:RBRTE" and r.get("unit") == "USD/barrel"), {})
    for rows, url in ((((prices.get("series") or {}).get("RBRTE") or {}).get("points") or [], prices.get("sourceUrl")),
                      ([(r.get("date"), r.get("value")) for r in ref.get("history") or []], ref.get("sourceUrl"))):
        pts = sorted((date.fromisoformat(d), v) for d, v in rows if d and isinstance(v, (int, float)) and math.isfinite(v) and v > 0)
        pts = [p for p in pts if p[0] <= today]
        if len(pts) >= 40:
            found.append((pts, url))
    return max(found, key=lambda f: f[0][-1][0]) if found else ([], None)


def brent_story(oil, now: datetime, reference=None) -> dict | None:
    pts, url = brent_points(oil, reference, now.date())
    if not pts:
        return None
    (d, x), (_, prev) = pts[-1], pts[-2]
    if weekdays_since(d, now.date()) > PRICE_MAX_WEEKDAYS:
        return None
    year = [p for p in pts if d - timedelta(days=365) <= p[0] < d]
    changes = [(b[1] - a[1]) / a[1] * 100 for a, b in zip(year, year[1:])]
    month = [v for t, v in pts if d - timedelta(days=30) <= t < d]
    day_change = (x - prev) / prev * 100
    z = zscore(day_change, changes, floor=0.5)
    m30 = sum(month) / len(month)
    vs30 = pct(x, m30)
    span_full = year and (d - year[0][0]).days >= 350
    record = "high" if span_full and x > max(v for _, v in year) else "low" if span_full and x < min(v for _, v in year) else None
    if record:
        title = f"Brent at ${num(x, 2)}, the {'highest' if record == 'high' else 'lowest'} in a year"
    elif abs(vs30) / 5 > abs(z):
        title = f"Brent at ${num(x, 2)}, {num(abs(vs30))}% {'above' if vs30 > 0 else 'below'} its 30-day average"
    else:
        title = f"Brent {'up' if day_change > 0 else 'down'} {num(abs(day_change), 1)}% to ${num(x, 2)}"
    detail = (f"The EIA spot price on {day_label(d)} was ${num(x, 2)} a barrel, {signed(day_change)}% from the previous trading day "
              f"and {signed(vs30)}% against its 30-day average of ${num(m30, 2)}.")
    return story("brent", "oil", max(min(abs(z), 4), min(abs(vs30) / 5, 3)) + (1 if record else 0), title, detail,
                 "U.S. Energy Information Administration (public domain), from Thomson Reuters",
                 url, d.isoformat(), now, date_only=True,
                 link={"href": "#overview", "scroll": "ov2w-oil", "label": "Oil prices"},
                 spark={"values": month + [x], "normal": round(m30, 2), "unit": "$/bbl",
                        "from": [t for t, _ in pts if d - timedelta(days=30) <= t][0].isoformat(), "to": d.isoformat()},
                 extra={"value": x, "normal": round(m30, 2), "record": record})


def us_crude_story(oil, now: datetime) -> dict | None:
    s = (((oil or {}).get("us_weekly") or {}).get("series") or {}).get("WCESTUS1") or {}
    pts = sorted((date.fromisoformat(d), v) for d, v in s.get("points") or [] if v is not None)
    if len(pts) < 30:
        return None
    (d, x), (_, prev) = pts[-1], pts[-2]
    if (now.date() - d).days > 16:
        return None
    year = [p for p in pts if d - timedelta(days=365) <= p[0] < d]
    changes = [b[1] - a[1] for a, b in zip(year, year[1:])]
    ch = x - prev
    z = zscore(ch, changes, floor=500)
    ago = [v for t, v in pts if abs((t - (d - timedelta(days=364))).days) <= 3]
    vs_year = pct(x, ago[0]) if ago else None
    title = f"US crude stocks {'rose' if ch > 0 else 'fell'} {num(abs(ch) / 1000, 1)} million barrels"
    detail = (f"EIA: commercial crude stocks (excluding the SPR) were {num(x / 1000, 1)} million barrels in the week to {day_label(d)}"
              + (f", {num(abs(vs_year), 1)}% {'above' if vs_year > 0 else 'below'} the same week a year earlier." if vs_year is not None else "."))
    weeks = [v for t, v in pts if d - timedelta(days=30 * 7) <= t <= d][-27:]
    return story("us_crude", "oil", min(abs(z), 4), title, detail, "U.S. Energy Information Administration, Weekly Petroleum Status Report",
                 (oil.get("us_weekly") or {}).get("sourceUrl"), d.isoformat(), now, date_only=True,
                 link={"href": "#overview", "scroll": "ov2w-oil", "label": "Oil and stocks"},
                 spark={"values": [round(v / 1000, 1) for v in weeks], "normal": round(ago[0] / 1000, 1) if ago else None,
                        "unit": "million bbl", "from": None, "to": d.isoformat()},
                 extra={"value": x, "change": ch})


# ------------------------------------------------------------------ world: chokepoints
def chokepoint_story(oil, now: datetime) -> dict | None:
    pw = (oil or {}).get("portwatch") or {}
    fields = pw.get("chokepoint_fields") or []
    try:
        di, ti, ai = fields.index("date"), fields.index("tanker transits"), fields.index("all transits")
    except ValueError:
        return None
    best = None
    for c in pw.get("chokepoints") or []:
        days = {date.fromisoformat(r[di]): r for r in c.get("days") or [] if r[ai] is not None}
        if not days:
            continue
        last = max(days)
        if (now.date() - last).days > 21:
            continue
        week = [days[last - timedelta(days=i)] for i in range(7) if last - timedelta(days=i) in days]
        a_end = last - timedelta(days=364)
        year_ago = [days[a_end - timedelta(days=i)] for i in range(7) if a_end - timedelta(days=i) in days]
        if len(week) < 6 or len(year_ago) < 5:
            continue
        n, tankers = sum(r[ai] for r in week), sum(r[ti] or 0 for r in week)
        y = sum(r[ai] for r in year_ago) * 7 / len(year_ago)
        if y < 20:
            continue
        ratio = max(n, 0.5) / y
        score = min(4, -math.log2(max(ratio, 1 / 16))) if ratio < 1 else min(3, math.log2(ratio)) * 0.7
        if best is None or score > best[0]:
            month = [days[last - timedelta(days=i)][ai] for i in range(29, -1, -1) if last - timedelta(days=i) in days]
            best = (score, c["name"], n, tankers, y, last, month)
    if not best:
        return None
    score, name, n, tankers, y, last, month = best
    first = last - timedelta(days=6)
    title = f"{name}: {num(n)} transits in a week, against {num(y)} a year ago"
    detail = (f"IMF PortWatch estimates {num(n)} ship transits ({num(tankers)} tankers) from {day_label(first)} to {day_label(last)}, "
              f"from AIS ship positions; the same week a year earlier had {num(y)}.")
    return story("chokepoint", "world", score, title, detail, pw.get("attribution") or "IMF PortWatch", pw.get("sourceUrl"),
                 last.isoformat(), now, date_only=True, estimate=True,
                 link={"href": "#overview", "scroll": "ov2w-choke", "label": "Chokepoints"},
                 spark={"values": month, "normal": round(y / 7, 1), "unit": "transits a day", "from": None, "to": last.isoformat()},
                 extra={"value": n, "normal": round(y, 1), "chokepoint": name})


# ------------------------------------------------------------------ assembly
def archive_rows(data: Path, kind: str, now: datetime, every: bool = False) -> list:
    """The last months, or every month: "since our records began" needs them all."""
    rows = []
    months = ({p.stem for p in (data / "archive" / kind).glob("????-??.json")} if every
              else {(now - timedelta(days=d)).strftime("%Y-%m") for d in (0, 20, 40)})
    for m in sorted(months):
        a = load(data / "archive" / kind / f"{m}.json")
        if a and isinstance(a.get("rows"), list):
            rows += a["rows"]
    return rows


def candidates(data: Path, now: datetime) -> tuple[list, list]:
    energy = load(data / "energy.json")
    oil = load(data / "oil-flow-v1.json")
    reference = load(data / "economic-reference-v1.json")
    flows = load(data / "entsog-gas-flows-v1.json")
    da = archive_rows(data, "day-ahead", now, every=True)
    gs = archive_rows(data, "gas-storage", now)
    out, skipped = [], []
    makers = [("price", lambda: price_stories(da, energy, now)),
              ("negative_prices", lambda: negative_price_story(da, energy, now)),
              ("reservoirs", lambda: reservoir_story(energy, now)),
              ("gas_storage", lambda: gas_storage_story(gs, energy, now)),
              ("lng", lambda: lng_story(flows, now)),
              ("brent", lambda: brent_story(oil, now, reference)),
              ("us_crude", lambda: us_crude_story(oil, now)),
              ("chokepoint", lambda: chokepoint_story(oil, now))]
    for name, make in makers:
        try:
            got = make()
        except Exception as e:  # one broken source must not cost the whole briefing
            skipped.append({"type": name, "reason": f"{type(e).__name__}: {e}"[:200]})
            continue
        if not got:
            skipped.append({"type": name, "reason": "no usable data (missing, stale or too little history)" if name != "negative_prices" else "no prices below zero"})
            continue
        out += got if isinstance(got, list) else [got]
    return out, skipped, energy


def pick(cands: list[dict]) -> list[dict]:
    chosen, per_topic = [], {}
    for s in sorted(cands, key=lambda s: -s["score"]):
        if s["score"] < MIN_SCORE or per_topic.get(s["topic"], 0) >= MAX_PER_TOPIC:
            continue
        chosen.append(s)
        per_topic[s["topic"]] = per_topic.get(s["topic"], 0) + 1
        if len(chosen) == MAX_STORIES:
            break
    return chosen


def build(data: Path, now: datetime) -> dict:
    cands, skipped, energy = candidates(data, now)
    stories = pick(cands) + [tomorrow_story(energy, now)]
    for i, s in enumerate(stories):
        s["rank"] = i + 1
    return {"schemaVersion": SCHEMA, "date": now.date().isoformat(), "generated": now.isoformat().replace("+00:00", "Z"),
            "method": "Scored against each series' own normal; written from fixed templates, no AI model.",
            "stories": stories, "skipped": skipped,
            "candidates": [{k: s[k] for k in ("type", "topic", "score", "title")} for s in sorted(cands, key=lambda s: -s["score"])]}


def keep_corrections(brief: dict, before: dict | None) -> None:
    """A correction made to this day's briefing stays when the day is written again, also when its story is not picked any more."""
    for old in (before or {}).get("stories") or []:
        if not old.get("correction"):
            continue
        new = next((s for s in brief["stories"] if s["type"] == old["type"]), None)
        if new:
            new["correction"] = old["correction"]
        else:
            at = next((i for i, s in enumerate(brief["stories"]) if s["type"] == "tomorrow"), len(brief["stories"]))
            brief["stories"].insert(at, old)
    for i, s in enumerate(brief["stories"]):
        s["rank"] = i + 1


def index_lead(brief: dict) -> str:
    """The line in the list of days: the first story that has not been corrected."""
    return next((s for s in brief["stories"] if not s.get("correction")), brief["stories"][0])["title"]


def dump(path: Path, doc: dict) -> None:
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


def correct(out: Path, day: str, kind: str, said: str, right: str, now: datetime) -> None:
    """Add a correction under one story of a published briefing. The story's own text is not touched."""
    brief = load(out / f"{day}.json")
    s = next((s for s in (brief or {}).get("stories") or [] if s["type"] == kind), None)
    if not s or not said or not right:
        raise SystemExit(f"nothing to correct: {day} {kind}")
    s["correction"] = {"said": said, "right": right, "corrected": now.date().isoformat()}
    dump(out / f"{day}.json", brief)
    if (load(out / "latest.json") or {}).get("date") == day:
        dump(out / "latest.json", brief)
    idx = load(out / "index.json") or {"schemaVersion": SCHEMA, "briefings": []}
    for e in idx["briefings"]:
        if e.get("date") == day:
            e["lead"] = index_lead(brief)
    dump(out / "index.json", idx)


def write(brief: dict, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    keep_corrections(brief, load(out / f"{brief['date']}.json"))
    text = json.dumps(brief, ensure_ascii=False, indent=1)
    (out / f"{brief['date']}.json").write_text(text + "\n", encoding="utf-8")
    (out / "latest.json").write_text(text + "\n", encoding="utf-8")
    idx = load(out / "index.json") or {"schemaVersion": SCHEMA, "briefings": []}
    entries = [e for e in idx.get("briefings", []) if e.get("date") != brief["date"]]
    entries.append({"date": brief["date"], "generated": brief["generated"], "lead": index_lead(brief), "stories": len(brief["stories"])})
    idx["briefings"] = sorted(entries, key=lambda e: e["date"], reverse=True)[:400]
    (out / "index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(Path(__file__).resolve().parent.parent / "data"))
    ap.add_argument("--out", default=None)
    ap.add_argument("--now", default=None)
    ap.add_argument("--print", action="store_true", help="print the briefing instead of writing it")
    ap.add_argument("--correct", nargs=2, metavar=("DATE", "TYPE"), help="add a correction under one published story")
    ap.add_argument("--said", default="")
    ap.add_argument("--right", default="")
    a = ap.parse_args(argv)
    now = parse_time(a.now) if a.now else datetime.now(timezone.utc).replace(microsecond=0)
    data = Path(a.data)
    if a.correct:
        correct(Path(a.out) if a.out else data / "briefings", *a.correct, a.said, a.right, now)
        return 0
    brief = build(data, now)
    if a.print:
        for s in brief["stories"]:
            print(f"[{s['rank']}] {s['title']}\n    {s['detail']}\n    {s['source']}{' · ' + s['ageNote'] if s['ageNote'] else ''}{' · estimate' if s['estimate'] else ''}  ({s['type']}, {s['score']})")
        print("skipped:", brief["skipped"])
        return 0
    write(brief, Path(a.out) if a.out else data / "briefings")
    print(f"briefing {brief['date']}: {len(brief['stories'])} stories; lead: {brief['stories'][0]['title']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
