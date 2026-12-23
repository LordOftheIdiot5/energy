#!/usr/bin/env python3
"""Watch the direction of Statnett's live flows against independent measurements.

Statnett signs some links the opposite way (FLOW_SIGN_TURNED). If it ever changes
a sign, the arrows would be wrong and look right. So every fetch keeps its raw
readings for a day and compares them with Energinet (same minute) or with the
hourly flows from Energy-Charts already in data/europe-grid-v1.json (some hours
behind). A link that disagrees gets no arrow until it agrees again.

    python scripts/flow_direction.py --check     exit 1 when a direction is wrong
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Statnett signs these links the opposite way to all its others: a positive value
# means power INTO the area it calls "out". Evidence: docs/FLOW-DIRECTION-CHECK.md.
# The names are matched in Statnett's own order.
FLOW_SIGN_TURNED = {("SE4", "DK2"), ("DK1", "SE3"), ("DE", "SE4"), ("LT", "SE4"), ("PL", "LT")}

FILE = "flow-direction-v1.json"
ENERGINET = "https://api.energidataservice.dk/dataset/PowerSystemRightNow?limit=1"
KEEP = timedelta(hours=24)
SMALL = 50        # MW; below this a direction says nothing
LAST = 3          # readings in a row that must disagree before a link is called wrong
OLD = timedelta(hours=3)

# Statnett's (out, in) -> Energinet columns; their sum is the flow INTO the area named.
FROM_ENERGINET = {
    ("SE4", "DK2"): (("Exchange_DK2_SE", "Exchange_Bornholm_SE"), "DK2"),
    ("DK1", "SE3"): (("Exchange_DK1_SE",), "DK1"),
    ("NO2", "DK1"): (("Exchange_DK1_NO",), "DK1"),
    ("DK1", "DE"): (("Exchange_DK1_DE",), "DK1"),
    ("DK2", "DE"): (("Exchange_DK2_DE",), "DK2"),
    ("DK1", "NL"): (("Exchange_DK1_NL",), "DK1"),
    ("GB", "DK1"): (("Exchange_DK1_GB",), "DK1"),
    ("DK2", "DK1"): (("Exchange_DK1_DK2",), "DK1"),
}
# Statnett's (out, in) -> (country, neighbour, area of that country); Energy-Charts gives the flow INTO the country.
FROM_ENERGY_CHARTS = {
    ("DE", "SE4"): ("DE", "SE", "DE"),
    ("LT", "SE4"): ("LT", "SE", "LT"),
    ("SE4", "PL"): ("PL", "SE", "PL"),
    ("PL", "LT"): ("LT", "PL", "LT"),
    ("LV", "LT"): ("LV", "LT", "LV"),
    ("LV", "EE"): ("LV", "EE", "LV"),
    ("FI", "EE"): ("EE", "FI", "EE"),
    ("NO2", "DE"): ("DE", "NO", "DE"),
    ("NO2", "NL"): ("NL", "NO", "NL"),
}


def key(link) -> str:
    return ">".join(link)


def when(text) -> datetime:
    return datetime.fromisoformat(str(text).replace("Z", "+00:00"))


def number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v


def raw_values(rows) -> dict:
    """Statnett's own signed readings for the links that can be checked."""
    out = {}
    for row in rows or []:
        link = (row.get("OutAreaElspotId"), row.get("InAreaElspotId"))
        if (link in FROM_ENERGINET or link in FROM_ENERGY_CHARTS) and number(row.get("Value")):
            out[key(link)] = round(row["Value"])
    return out


def energinet_values(record, now: datetime) -> dict:
    """Energinet's newest minute as flow from "out" to "in"; nothing if it is old or has gaps."""
    try:
        if abs(now - when(record["Minutes1UTC"] + "+00:00")) > timedelta(minutes=15):
            return {}
    except (KeyError, TypeError, ValueError):
        return {}
    out = {}
    for link, (columns, into) in FROM_ENERGINET.items():
        parts = [record.get(c) for c in columns]
        if all(number(p) for p in parts):
            out[key(link)] = round(sum(parts) if link[1] == into else -sum(parts))
    return out


def energy_charts_hours(link, europe) -> dict:
    """{hour: MW from "out" to "in"} from the hourly rows of data/europe-grid-v1.json."""
    country, other, area = FROM_ENERGY_CHARTS[link]
    row = ((europe or {}).get("flows") or {}).get(country) or {}
    at = next((i for i, n in enumerate(row.get("neighbours") or []) if n.get("code") == other), None)
    if at is None:
        return {}
    turn = 1 if link[1] == area else -1
    return {r[0][:13]: turn * r[1 + at] for r in row.get("hourly") or [] if len(r) > 1 + at and number(r[1 + at])}


def pairs(link, samples, europe) -> list:
    """[(time, ours, theirs)], oldest first, both as MW from "out" to "in", small flows left out."""
    name, sign = key(link), -1 if link in FLOW_SIGN_TURNED else 1
    if link in FROM_ENERGINET:
        rows = [(s["t"], sign * s["statnett"][name], s["energinet"][name]) for s in samples
                if name in s["statnett"] and name in s.get("energinet", {})]
    else:
        hours = {}
        for s in samples:
            if name in s["statnett"]:
                hours.setdefault(s["t"][:13], []).append(sign * s["statnett"][name])
        theirs = energy_charts_hours(link, europe)
        rows = [(h, sum(v) / len(v), theirs[h]) for h, v in hours.items() if h in theirs]
    return sorted(r for r in rows if abs(r[1]) >= SMALL and abs(r[2]) >= SMALL)


def judge(rows, before=None) -> str:
    """confirmed, not confirmed, wrong or not checked."""
    if not rows:   # nothing to compare: a link that disagreed stays so until it agrees again
        return before if before in ("wrong", "not confirmed") else "not checked"
    against = [a * b < 0 for _, a, b in rows[-LAST:]]
    if len(against) == LAST and all(against):
        return "wrong"
    # One new disagreement is enough to take the arrow away, not to call the link wrong.
    return "not confirmed" if against[-1] else "confirmed"


def update(state, rows, record, europe, now: datetime) -> dict:
    """The new state: a day of raw readings and a verdict per link. No network."""
    old = state if isinstance(state, dict) and state.get("schemaVersion") == 1 else {}
    samples = [s for s in old.get("samples") or [] if now - KEEP < when(s["t"]) < now]
    values = raw_values(rows)
    if values:
        samples.append({"t": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "statnett": values,
                        "energinet": energinet_values(record, now)})
    links = {}
    for link in [*FROM_ENERGINET, *FROM_ENERGY_CHARTS]:
        found = pairs(link, samples, europe)
        links[key(link)] = {
            "status": judge(found, ((old.get("links") or {}).get(key(link)) or {}).get("status")),
            "source": "Energinet" if link in FROM_ENERGINET else "Energy-Charts",
            "compared": len(found), "lastCompared": found[-1][0] if found else None}
    return {"schemaVersion": 1, "checkedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "links": links, "samples": samples}


def split(links, state) -> tuple[list, list]:
    """(flows to draw, flows whose direction is not confirmed). The second has the size but no direction."""
    doubt = {frozenset(k.split(">")): v for k, v in state["links"].items() if v["status"] in ("wrong", "not confirmed")}
    draw = [f for f in links if frozenset((f["from"], f["to"])) not in doubt]
    hidden = [{"areas": sorted((f["from"], f["to"])), "mw": f["mw"], "comparedWith": doubt[frozenset((f["from"], f["to"]))]["source"]}
              for f in links if frozenset((f["from"], f["to"])) in doubt]
    return draw, hidden


def read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def watch(rows, links, data: Path, get_json, now=None) -> tuple[list, list]:
    """Called by every fetch: store the readings, judge, and split the flows."""
    now = now or datetime.now(timezone.utc)
    try:
        record = get_json(ENERGINET)["records"][0]
    except Exception as e:
        print(f"  ! Energinet flows unavailable: {type(e).__name__}; direction judged on earlier readings")
        record = {}
    state = update(read(data / FILE), rows, record, read(data / "europe-grid-v1.json"), now)
    (data / FILE).write_text(json.dumps(state, separators=(",", ":")) + "\n", encoding="utf-8")
    draw, hidden = split(links, state)
    count = {}
    for v in state["links"].values():
        count[v["status"]] = count.get(v["status"], 0) + 1
    print("  direction: " + ", ".join(f"{n} {s}" for s, n in sorted(count.items())))
    return draw, hidden


def check(path: Path, now=None) -> int:
    now, state = now or datetime.now(timezone.utc), read(path)
    if not state.get("links"):
        print("::error::No flow direction check has been stored.")
        return 1
    bad = 0
    for name, v in state["links"].items():
        print(f"{name:9} {v['status']:14} {v['compared']:3} compared with {v['source']}, last {v['lastCompared']}")
        if v["status"] == "wrong":
            bad = 1
            print(f"::error::{name}: Statnett's direction is the opposite of {v['source']}'s. The arrow is hidden. "
                  "See docs/FLOW-DIRECTION-CHECK.md, then correct FLOW_SIGN_TURNED.")
        elif v["status"] == "not confirmed":
            print(f"::warning::{name}: direction not confirmed; the arrow is hidden for now.")
    if now - when(state["checkedAt"]) > OLD:
        bad = 1
        print(f"::error::The last flow direction check is from {state['checkedAt']}.")
    return bad


if __name__ == "__main__":
    if sys.argv[1:] != ["--check"]:
        sys.exit("usage: flow_direction.py --check")
    sys.exit(check(Path(__file__).resolve().parents[1] / "data" / FILE))
