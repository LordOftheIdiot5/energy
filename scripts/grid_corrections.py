"""How much a country's first figures are corrected later, measured by ourselves.

Energy-Charts sends the newest hours again in every answer, and some countries' first figures are far from the later ones
(Switzerland 21-23 Dec 2026: 8,956 MW at first for an hour that became 5,508 MW). Nobody tells us which countries, so the collector
measures it: the first total generation stored for an hour is kept while the hour can still change. From SETTLED_HOURS on it is compared
with the newest one, and when the hour leaves the answers only the day's counts remain. No country is named here, no value is changed or guessed.

data/europe-grid-corrections-v1.json is the record; europe-grid-v1.json carries only the result ("corrections").
An hour leaves Energy-Charts' answers after about a day, so its last value is the last we saw, not proven final.
"""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

NAME = "europe-grid-corrections-v1.json"
FIRST_HOURS = 12     # an hour first seen later than this is not a first figure (our record began, or the source was away)
SETTLED_HOURS = 18   # an hour seen last at this age or later is compared
DAYS = 14            # days with figures kept per country. A source that stands still does not wear the memory out
ENOUGH = 24          # fewer than a whole day of compared hours: not known
LIMIT = 10.0         # per cent: a larger correction than this counts
# Two limits, so that the mark does not come and go: a country gets it when at least ON of its hours were corrected by more than LIMIT,
# and loses it only when all DAYS days are there and fewer than OFF of their hours were. A typical (median) correction does not work: in
# 21-24 Dec 2026 about half of the Swiss hours were nearly right at first and half were 10 to 40% off, so the median falls on
# either side of the limit by chance.
ON, OFF = 1 / 3, 1 / 5


def _t(text) -> datetime:
    return datetime.fromisoformat(str(text).replace("Z", "+00:00")).astimezone(timezone.utc)


def totals(row: dict, fields: list) -> dict:
    """{hour: MW} of the hours in which every group the country reports is known."""
    at = [1 + fields.index(g + "Mw") for g in row.get("groupsReported") or []]
    return {r[0]: round(sum(r[i] for i in at)) for r in row["hourly"] if at and all(r[i] is not None for i in at)}


def add(state: dict, row: dict, fields: list) -> dict:
    """One new answer for one country. state: {"open": {hour: [first] or [first, over]}, "days": {day: [hours, over]}, "to": hour, "early"}.

    over: 1 when the hour's total at SETTLED_HOURS or later is more than LIMIT from the first one. to: the newest hour counted.
    Age runs from an hour to the newest one with figures in the same answer, never to our own clock. While the source
    repeats an old answer nothing gets older, so a source that stands still does not look like one that is never corrected."""
    dated = [r[0] for r in row["hourly"] if any(v is not None for v in r[1:])]
    if not dated:
        return state
    opened = {h: list(v) for h, v in (state.get("open") or {}).items()}
    days = {d: list(v) for d, v in (state.get("days") or {}).items()}
    newest, to = _t(dated[-1]), state.get("to") or ""
    for hour, mw in totals(row, fields).items():
        age, key = round((newest - _t(hour)).total_seconds() / 3600), hour[:13]
        if key in opened:
            if age >= SETTLED_HOURS and mw > 0:
                opened[key][1:] = [int(abs(opened[key][0] - mw) > LIMIT / 100 * mw)]
        elif key > to and age <= FIRST_HOURS:
            opened[key] = [mw]
    for key in sorted(h for h in opened if h < row["hourly"][0][0][:13]):   # it will not come again
        seen = opened.pop(key)
        if len(seen) == 2:
            n = days.setdefault(key[:10], [0, 0])
            n[0], n[1], to = n[0] + 1, n[1] + seen[1], key
    out = {"open": dict(sorted(opened.items())), "days": dict(sorted(days.items())[-DAYS:]), "to": to}
    return {**out, "early": mark(out["days"], state.get("early"))}


def mark(days: dict, before):
    """True, False, or None while too few hours are compared."""
    hours, over = (sum(d[i] for d in days.values()) for i in (0, 1))
    if hours < ENOUGH:
        return before
    if before is True:
        return not (len(days) >= DAYS and over < OFF * hours)
    return over >= ON * hours


def verdict(state: dict) -> dict:
    """What the page needs: hours compared, how many of them were corrected by more than LIMIT, and whether first figures are marked."""
    days = (state.get("days") or {}).values()
    return {"hours": sum(d[0] for d in days), "over": sum(d[1] for d in days), "early": state.get("early")}


def update(record: dict, fresh: dict, fields: list) -> dict:
    """The record with this run's answers added. Countries without a new answer keep what they have."""
    out = dict(record)
    for code, row in fresh.items():
        out[code] = add(out.get(code) or {}, row, fields)
    return dict(sorted(out.items()))


def validate(record: dict, known) -> bool:
    for code, s in record.items():
        days, opened = s["days"], s["open"]
        if code not in known or len(days) > DAYS or s["early"] not in (True, False, None) or not isinstance(s["to"], str) \
                or not all(_t(d) and type(n) is int and type(o) is int and 0 <= o <= n <= 24 for d, (n, o) in days.items()) \
                or not all(_t(h + ":00") and len(v) in (1, 2) and type(v[0]) in (int, float) and math.isfinite(v[0])
                           and v[1:] in ([], [0], [1]) for h, v in opened.items()):
            raise ValueError("europe grid corrections")
    return True


def collect(root, known, fresh: dict, fields: list) -> dict:
    """Read, add this run's answers, write; the record as it then is. Nothing that goes wrong here stops the collector."""
    record = read(root, known)
    if not fresh:
        return record
    try:
        new = update(record, fresh, fields)
        validate(new, known)
        write(root, new)
        return new
    except Exception as e:
        print("  ! europe grid corrections: not updated:", type(e).__name__)
        return record


def read(root, known) -> dict:
    try:
        doc = json.loads((Path(root) / NAME).read_text(encoding="utf-8"))
        validate(doc["countries"], known)
        return doc["countries"]
    except FileNotFoundError:
        return {}
    except Exception as e:   # the live figures never wait for this record: it starts again
        print("  ! europe grid corrections: record not reused:", type(e).__name__)
        return {}


def write(root, record: dict) -> None:
    path = Path(root) / NAME
    doc = {"schemaVersion": 1, "note": "First total generation (MW) we stored per country and hour, from Energy-Charts.info (Fraunhofer ISE), "
                                       "CC BY 4.0. open: hours that can still change. days: [hours compared, corrected by more than 10%].",
           "countries": record}
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(path)
