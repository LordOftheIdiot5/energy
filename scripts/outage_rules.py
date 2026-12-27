"""Rules for what may be called an internet outage. No source is connected: there is none we may use yet.

A source gives events: {"place", "signal", "start", "end"}, times in seconds. One low signal is not an outage, and a source's own
measuring can fail. So every place is sorted into:

  outages      at least two independent signals low at the same time. The only thing that may be called an outage.
  oneSignal    one signal low: not confirmed.
  longLow      low for longer than a week: a changed level. Neither an outage nor normal.
  notMeasured  hours when very many countries were low in the same signal: the measuring failed. Grey, never "no outage".

The limits are cautious choices and must be checked against real data before a source is used.
"""
from __future__ import annotations

LIMITS = {
    "signalsNeeded": 2,        # independent signals low at the same time
    "minutesTogether": 20,     # for at least this long
    "wideCountries": 50,       # more countries than this low in one signal at once = the measuring failed
    "longHours": 168,          # longer than this is a changed level, not an outage
    "freshMinutes": 180,       # a signal whose newest value is older than this is not read
}
NO_SOURCE_TEXT = "We have no source for internet outages that we may use."
ZERO_TEXT = "No outage confirmed by two signals"
LONG_TEXT = "Signal has been low for a long time, reason unknown"
UNKNOWN_TEXT = "Not measured"
STEP, HOUR = 600, 3600


def bins(start: int, end: int) -> range:
    return range(start // STEP, max(start // STEP + 1, -(-end // STEP)))


def spans(steps) -> list[tuple[int, int]]:
    out: list[list[int]] = []
    for b in sorted(steps):
        if out and b == out[-1][1]:
            out[-1][1] = b + 1
        else:
            out.append([b, b + 1])
    return [(a * STEP, z * STEP) for a, z in out]


def is_long(e: dict) -> bool:
    return e["end"] - e["start"] > LIMITS["longHours"] * HOUR


def failed_hours(countries: list[dict]) -> dict[str, dict[int, int]]:
    """signal -> {hour: most countries low at once}, for hours when the measuring failed."""
    low: dict[tuple[str, int], set] = {}
    for e in countries:
        if not is_long(e):
            for b in bins(e["start"], e["end"]):
                low.setdefault((e["signal"], b), set()).add(e["place"])
    out: dict[str, dict[int, int]] = {}
    for (signal, b), places in low.items():
        if len(places) > LIMITS["wideCountries"]:
            hours, h = out.setdefault(signal, {}), b * STEP // HOUR
            hours[h] = max(hours.get(h, 0), len(places))
    return out


def sort_events(countries: list[dict], regions: list[dict], newest: dict[str, int | None], begin: int, end: int) -> dict:
    """newest: signal -> time of its newest value, or None when it was not read. begin and end: the period to report."""
    failed = failed_hours(countries)
    out: dict = {"outages": [], "oneSignal": [], "longLow": [], "notMeasured": []}
    places: dict[str, list[dict]] = {}
    for e in countries + regions:
        places.setdefault(e["place"], []).append(e)
    for place, mine in sorted(places.items()):
        low: dict[int, set] = {}
        for e in mine:
            if is_long(e):
                if e["end"] > begin and e["start"] < end:
                    out["longLow"].append({"place": place, "signal": e["signal"], "from": e["start"], "to": e["end"], "text": LONG_TEXT})
                continue
            for b in bins(e["start"], e["end"]):
                if b * STEP // HOUR not in failed.get(e["signal"], {}):
                    low.setdefault(b, set()).add(e["signal"])
        signals = lambda a, z: sorted(set().union(*(low[b] for b in range(a // STEP, z // STEP))))
        sure = [(a, z) for a, z in spans(b for b, s in low.items() if len(s) >= LIMITS["signalsNeeded"]) if z - a >= LIMITS["minutesTogether"] * 60]
        out["outages"] += [{"place": place, "from": a, "to": z, "signals": signals(a, z)} for a, z in sure if z > begin and a < end]
        out["oneSignal"] += [{"place": place, "from": a, "to": z, "signals": signals(a, z)} for a, z in spans(low)
                             if z > begin and a < end and not any(a < y and x < z for x, y in sure)]
    for signal, hours in sorted(failed.items()):
        for a, z in spans(b for h in hours for b in range(h * HOUR // STEP, (h + 1) * HOUR // STEP)):
            if z > begin and a < end:
                out["notMeasured"].append({"signal": signal, "from": a, "to": z, "countries": max(hours[h] for h in range(a // HOUR, z // HOUR)), "text": UNKNOWN_TEXT})
    fresh = sum(t is not None and end - t <= LIMITS["freshMinutes"] * 60 for t in newest.values())
    n = len(out["outages"])
    out["known"] = fresh >= LIMITS["signalsNeeded"]
    out["summary"] = (NO_SOURCE_TEXT if not newest else UNKNOWN_TEXT if not out["known"] else f"{n} confirmed by two signals" if n else ZERO_TEXT)
    return out
