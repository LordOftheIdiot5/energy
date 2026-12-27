"""Internet outages by country and region, from IODA (Georgia Tech), with our own rules for what may be called an outage.

  python scripts/internet_outages.py --out FILE [--history FOLDER] [--power data/outages-live-v1.json]

IODA watches four signals (routing, ping, background traffic, Google traffic) and lists when one of them is low. One low signal
is not an outage, and IODA's own measuring fails now and then: on 20 June and 18 October 2026 about 190 countries "went down" in
the same minutes. Google's traffic for Norway has been "low" since 8 January 2026. So this file sorts every place into:

  outages      at least two signals low at the same time. The only thing that may be called an outage.
  oneSignal    one signal low: not confirmed.
  longLow      low for longer than LIMITS["longHours"]: "signal has been low for a long time, reason unknown". Neither an outage nor normal.
  notMeasured  hours when very many countries were low in the same signal: the measuring failed. Grey, never "no outage".

"known" is false when fewer than two signals are up to date. An empty list then means nothing. When it is true and the list is
empty, the words are ZERO_TEXT: it does not mean that the internet works everywhere.

IODA's answers say: "This data is Copyright (c) 2021-2026 Georgia Tech Research Corporation. All Rights Reserved."
No permission to reuse was found. Whether the figures may be published is the owner's decision, not this script's.
"""
from __future__ import annotations

import argparse
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

# Every limit is here and nowhere else; the file carries a copy so that a page can explain them.
LIMITS = {
    "signalsNeeded": 2,        # independent signals low at the same time
    "minutesTogether": 20,     # for at least this long
    "wideCountries": 50,       # more countries than this low in one signal at once = the measuring failed (seen: 1-7 normally, 190 on the two bad days)
    "longHours": 168,          # an event longer than a week is a changed level, not an outage (seen: Telenor 14 days, Lyse 81, Norway 352)
    "freshMinutes": 180,       # a signal whose newest value is older than this is not read
}
ZERO_TEXT = "No outage confirmed by two signals"
LONG_TEXT = "Signal has been low for a long time, reason unknown"
UNKNOWN_TEXT = "Not measured"
API = "https://api.ioda.inetintel.cc.gatech.edu/v2/"
CREDIT = "IODA, Georgia Institute of Technology"
NOTICE = "Copyright (c) 2021-2026 Georgia Tech Research Corporation. All Rights Reserved."
SIGNALS = {"bgp": "Routing", "ping-slash24": "Ping", "merit-nt": "Background traffic", "gtr": "Google traffic"}
STEP = 600
HOUR = 3600
WINDOW = 24 * HOUR
ROWS = 3000                    # asked for per request; a full answer means rows are missing
# IODA uses the Norwegian counties from before 2018. The county of today, for our own maps.
NORWAY_TODAY = {"Hedmark": "Innlandet", "Oppland": "Innlandet", "Aust-Agder": "Agder", "Vest-Agder": "Agder", "Hordaland": "Vestland",
                "Sogn og Fjordane": "Vestland", "Sør-Trøndelag": "Trøndelag", "Nord-Trøndelag": "Trøndelag"}
# Where our own live file of power outages can be compared: IODA's place -> the country code in that file.
POWER = {"country/GB": "GB", "region/4416": "US"}     # the US rows in that file are California only
stamp = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
seconds = lambda s: int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())


def signal_of(datasource: str) -> str | None:
    """gtr-norm and gtr-sarima are the same signal as gtr; two versions of one signal never confirm each other."""
    return next((s for s in SIGNALS if datasource == s or datasource.startswith(s + "-")), None)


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


def clean(rows: list[dict]) -> list[dict]:
    out = []
    for r in rows:
        signal, name = signal_of(r["datasource"]), r.get("location_name") or ""
        if signal and "Invalid Region" not in name and "Unknown Region" not in name and r["duration"] > 0:
            out.append({"place": r["location"], "name": name, "signal": signal, "start": r["start"], "end": r["start"] + r["duration"]})
    return out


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


def sort_places(events: list[dict], failed: dict, begin: int, end: int) -> dict[str, list]:
    places: dict[str, list[dict]] = {}
    for e in events:
        places.setdefault(e["place"], []).append(e)
    out: dict[str, list] = {"outages": [], "oneSignal": [], "longLow": []}
    for place, mine in sorted(places.items()):
        base = {"place": place, "name": mine[0]["name"]}
        low: dict[int, set] = {}
        for e in mine:
            if is_long(e):
                if e["end"] > begin and e["start"] < end:
                    out["longLow"].append({**base, "signal": e["signal"], "from": stamp(e["start"]), "to": stamp(e["end"]), "text": LONG_TEXT})
                continue
            for b in bins(e["start"], e["end"]):
                if b * STEP // HOUR not in failed.get(e["signal"], {}):
                    low.setdefault(b, set()).add(e["signal"])
        sure = [(a, z) for a, z in spans(b for b, s in low.items() if len(s) >= LIMITS["signalsNeeded"])
                if z - a >= LIMITS["minutesTogether"] * 60]
        for a, z in sure:
            if z > begin and a < end:
                signals = set().union(*(low[b] for b in range(a // STEP, z // STEP)))
                out["outages"].append({**base, "from": stamp(a), "to": stamp(z), "signals": sorted(signals)})
        for a, z in spans(low):
            if z > begin and a < end and not any(a < y and x < z for x, y in sure):
                signals = set().union(*(low[b] for b in range(a // STEP, z // STEP)))
                out["oneSignal"].append({**base, "from": stamp(a), "to": stamp(z), "signals": sorted(signals)})
    return out


def build(countries: list[dict], regions: list[dict], newest: dict[str, int | None], now: int, region_country: dict[str, str] | None = None) -> dict:
    """newest: signal -> time of its newest value, or None when it was not read."""
    end, begin = now, now - WINDOW
    countries, regions = clean(countries), clean(regions)
    failed = failed_hours(countries)
    fresh = {s: newest.get(s) is not None and now - newest[s] <= LIMITS["freshMinutes"] * 60 for s in SIGNALS}
    found = sort_places(countries + regions, failed, begin, end)
    for rows in found.values():
        for r in rows:
            r["level"] = r["place"].split("/")[0]
            r["country"] = r["place"].split("/")[1] if r["level"] == "country" else (region_country or {}).get(r["place"])
            if r["country"] == "NO" and r["name"] in NORWAY_TODAY:
                r["today"] = NORWAY_TODAY[r["name"]]
    known = sum(fresh.values()) >= LIMITS["signalsNeeded"]
    grey = [{"signal": s, "from": stamp(a), "to": stamp(z), "countries": max(hours[h] for h in range(a // HOUR, z // HOUR)), "text": UNKNOWN_TEXT}
            for s, hours in sorted(failed.items())
            for a, z in spans(b for h in hours for b in range(h * HOUR // STEP, (h + 1) * HOUR // STEP)) if z > begin and a < end]
    n = len(found["outages"])
    return {"schemaVersion": 1, "source": "https://ioda.inetintel.cc.gatech.edu/", "credit": CREDIT, "notice": NOTICE,
            "generatedAt": stamp(now), "from": stamp(begin), "to": stamp(end), "goodUntil": stamp(now + 2 * HOUR), "limits": LIMITS,
            "signals": {s: {"label": SIGNALS[s], "status": "ok" if fresh[s] else "not read" if newest.get(s) is None else "old",
                            "newest": stamp(newest[s]) if newest.get(s) is not None else None} for s in SIGNALS},
            "known": known, "summary": UNKNOWN_TEXT if not known else f"{n} confirmed by two signals" if n else ZERO_TEXT,
            "notMeasured": grey, **found}


def together(doc: dict, power: dict) -> list[dict]:
    """Confirmed internet outages and power outages in the same place at the same time. It says "at the same time", never why."""
    if not doc["known"] or seconds(power["generatedAt"]) < seconds(doc["from"]):
        return []
    ok = {s["id"] for s in power["sources"] if s["status"] == "ok"}
    out = []
    for o in doc["outages"]:
        code = POWER.get(o["place"])
        if not code:
            continue
        a, z = seconds(o["from"]), seconds(o["to"])
        country = {s["id"] for s in power["sources"] if s["country"] == code} & ok
        cuts = [p for p in power["outages"] if p["source"] in country and p["kind"] == "fault" and p["start"]
                and seconds(p["start"]) < z and a < seconds(p.get("expectedEnd") or power["generatedAt"])]
        if cuts:
            out.append({"place": o["place"], "name": o["name"], "from": o["from"], "to": o["to"], "powerOutages": len(cuts),
                        "customersKnown": sum(p["customers"] or 0 for p in cuts), "withoutCustomerFigure": sum(p["customers"] is None for p in cuts),
                        "powerCoverage": "part of the area", "text": "At the same time"})
    return out


def add_history(old: dict | None, doc: dict) -> dict:
    """Our own history: confirmed outages and the hours that were not measured. A longer version of an outage replaces the shorter."""
    old = old or {"schemaVersion": 1, "since": doc["generatedAt"], "credit": CREDIT, "notice": NOTICE, "limits": LIMITS, "reads": 0, "unknownReads": 0,
                  "outages": [], "notMeasured": []}
    new = {**old, "updated": doc["generatedAt"], "reads": old["reads"] + 1, "unknownReads": old["unknownReads"] + (not doc["known"])}
    for part, key in (("outages", "place"), ("notMeasured", "signal")):
        rows = [dict(r) for r in old[part]]
        for r in doc[part] if doc["known"] or part == "notMeasured" else []:
            same = [x for x in rows if x[key] == r[key] and x["from"] <= r["to"] and r["from"] <= x["to"]]
            if same:
                r = {**r, "from": min([r["from"], *(x["from"] for x in same)]), "to": max([r["to"], *(x["to"] for x in same)])}
                if part == "outages":
                    r["signals"] = sorted(set(r["signals"]).union(*(x["signals"] for x in same)))
                rows = [x for x in rows if x not in same]
            rows.append(r)
        new[part] = sorted(rows, key=lambda x: (x["from"], x[key]))
    return new


def ask(path: str, tries: int = 2) -> list:
    """One small request at a time: a burst of large ones on 27 December 2026 was followed by no answers at all."""
    for n in range(tries):
        try:
            with urlopen(Request(API + path, headers={"User-Agent": "energy-map-build/1.0"}), timeout=40) as r:
                doc = json.load(r)
            if doc.get("error"):
                raise ValueError(doc["error"])
            return doc["data"] or []
        except Exception:
            if n == tries - 1:
                raise
            time.sleep(20)
    raise RuntimeError("unreachable")


def events(level: str, now: int) -> list[dict]:
    rows = ask(f"outages/events?from={now - WINDOW}&until={now}&entityType={level}&limit={ROWS}")
    if len(rows) >= ROWS:
        raise RuntimeError(f"{level}: the answer is full, so events are missing")
    return rows


def newest_value(signal: str, now: int) -> int | None:
    """Newest value of this signal for the United States, which always has traffic. None when it cannot be read."""
    try:
        data = ask(f"signals/raw/country/US?from={now - 6 * HOUR}&until={now}&datasource={signal}", tries=1)
        for s in (x for part in data for x in (part if isinstance(part, list) else [part])):
            filled = [i for i, v in enumerate(s["values"]) if v is not None]
            if signal_of(s["datasource"]) == signal and filled:
                return s["from"] + filled[-1] * s["step"]
    except Exception as e:
        print(f"{signal}: not read ({type(e).__name__})")
    return None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--history", type=Path)
    ap.add_argument("--power", type=Path)
    a = ap.parse_args(argv)
    now = int(time.time()) // STEP * STEP
    countries, regions = events("country", now), events("region", now)
    parents = {f"region/{e['code']}": (e.get("attrs") or {}).get("country_code") for e in ask("entities/query?entityType=region&limit=10000")}
    doc = build(countries, regions, {s: newest_value(s, now) for s in SIGNALS}, now, parents)
    if a.power and a.power.exists():
        doc["withPowerOutages"] = together(doc, json.loads(a.power.read_text(encoding="utf-8")))
    text = lambda d: json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n"
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(text(doc), encoding="utf-8", newline="\n")
    if a.history:
        path = a.history / f"{doc['generatedAt'][:7]}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text(add_history(json.loads(path.read_text(encoding="utf-8")) if path.exists() else None, doc)), encoding="utf-8", newline="\n")
    print(doc["summary"], {k: len(doc[k]) for k in ("outages", "oneSignal", "longLow", "notMeasured")}, {s: v["status"] for s, v in doc["signals"].items()})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
