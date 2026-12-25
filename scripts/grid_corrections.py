"""How much a country's first figures are corrected later, measured by ourselves.

Energy-Charts sends the newest hours again in every answer, and some countries' first figures are far from the later ones
(Switzerland 21-23 Dec 2026: 8,956 MW at first for an hour that became 5,508 MW). Nobody tells us which countries, so the collector
measures it: the first total generation stored for an hour is kept, and once the hour is SETTLED_HOURS old it is compared
with the last one. No country is named here, no value is changed or guessed.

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
KEEP = 72            # compared hours kept per country: the last three days with figures
ENOUGH = 24          # fewer than a whole day of compared hours: not known
LIMIT = 10.0         # per cent: a larger correction than this counts
# When at least this share of the hours were corrected by more than LIMIT, new figures are marked. A typical (median) correction does not
# work: in 21-23 Dec 2026 about half of the Swiss hours were nearly right at first and half were 10 to 40% off, so the median
# falls on either side of the limit by chance. The shares were CH 50%, LU 52%, then RS 20%, SI 11% and all others 0 to 2%.
OFTEN = 1 / 3


def _t(text) -> datetime:
    return datetime.fromisoformat(str(text).replace("Z", "+00:00")).astimezone(timezone.utc)


def totals(row: dict, fields: list) -> dict:
    """{hour: MW} of the hours in which every group the country reports is known."""
    at = [1 + fields.index(g + "Mw") for g in row.get("groupsReported") or []]
    return {r[0]: round(sum(r[i] for i in at), 1) for r in row["hourly"] if at and all(r[i] is not None for i in at)}


def add(state: dict, row: dict, fields: list) -> dict:
    """One new answer for one country. state: {"open": {hour: [first, last, age]}, "done": [[hour, first, last], ...]}.

    age: hours from that hour to the newest one with figures in the same answer, never to our own clock. While the source
    repeats an old answer nothing gets older, so a source that stands still does not look like one that is never corrected."""
    dated = [r[0] for r in row["hourly"] if any(v is not None for v in r[1:])]
    opened = {h: list(v) for h, v in (state.get("open") or {}).items()}
    done = [list(d) for d in state.get("done") or []]
    if not dated:
        return {"open": opened, "done": done}
    newest, compared = _t(dated[-1]), done[-1][0] if done else ""
    for hour, mw in totals(row, fields).items():
        age = round((newest - _t(hour)).total_seconds() / 3600)
        if hour in opened:
            opened[hour][1:] = [mw, age]
        elif hour > compared and age <= FIRST_HOURS:
            opened[hour] = [mw, mw, age]
    first_row = row["hourly"][0][0]
    for hour in sorted(h for h in opened if h < first_row):   # it will not come again
        first, last, age = opened.pop(hour)
        if last > 0 and age >= SETTLED_HOURS:
            done.append([hour, first, last])
    return {"open": dict(sorted(opened.items())), "done": sorted(done)[-KEEP:]}


def verdict(state: dict) -> dict:
    """What the page needs: hours compared, how many of them were corrected by more than LIMIT, and whether first figures are
    marked. `early` is None while too few hours are compared."""
    done = state.get("done") or []
    over = sum(abs(first - last) > LIMIT / 100 * last for _, first, last in done)
    return {"hours": len(done), "over": over, "early": over >= OFTEN * len(done) if len(done) >= ENOUGH else None}


def update(record: dict, fresh: dict, fields: list) -> dict:
    """The record with this run's answers added. Countries without a new answer keep what they have."""
    out = dict(record)
    for code, row in fresh.items():
        out[code] = add(out.get(code) or {}, row, fields)
    return dict(sorted(out.items()))


def validate(record: dict, known) -> bool:
    def mw(v):
        return type(v) in (int, float) and math.isfinite(v)
    for code, s in record.items():
        if code not in known or len(s["done"]) > KEEP or not all(mw(a) and mw(b) and b > 0 and _t(h) for h, a, b in s["done"]) \
                or not all(mw(a) and mw(b) and type(n) is int and _t(h) for h, (a, b, n) in s["open"].items()):
            raise ValueError("europe grid corrections")
    return True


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
    doc = {"schemaVersion": 1, "note": "First and last total generation (MW) we stored per country and hour, from Energy-Charts.info "
                                       "(Fraunhofer ISE), CC BY 4.0. open: hours that can still change. done: [hour, first, last].",
           "countries": record}
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8", newline="\n")
    tmp.replace(path)
