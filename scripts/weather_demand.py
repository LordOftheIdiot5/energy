"""One small file for the Weather and demand page, made at each site build from archives too large to send to a phone.

change   how the 48-hour lowest and highest temperature, as given about 06 UTC, compares with MET Norway's own newest value for the
         same hours. The newest value comes from the same forecast service and is no measurement, so this shows how much a forecast
         changed and nothing about how good it was.
recent   the newest value for each of the last 72 hours at each point.
use      electricity use by consumer group in Norway and its five price areas (Statistics Norway, table 14092), GWh a month.
finland  daily averages from Fingrid's archive. A day needs readings in every one of its 24 hours (UTC).
Nothing is filled in: what is missing is left out or null."""
import json, math
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

HOUR = timedelta(hours=1)
WINDOW, NEEDED, NEAR = 48, 44, 2.0
FINLAND = {"193": "use", "192": "production", "191": "hydro", "181": "wind"}
GROUPS = ["0", "4", "4.1", "4.2", "2.2", "3", "2.3", "2.1", "2.4", "1"]
MET = "https://api.met.no/weatherapi/locationforecast/2.0/"


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def at(text):
    t = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return t.astimezone(timezone.utc) if t.tzinfo else None


def rows_of(directory):
    for path in sorted(Path(directory).glob("*.json")):
        yield from json.loads(path.read_text(encoding="utf-8")).get("rows") or []


def forecasts(rows):
    """(change, recent) from the forecasts as they were given."""
    newest, given, place = defaultdict(dict), defaultdict(dict), {}
    for r in rows:
        if r.get("source") != MET or not r.get("zone") or not r.get("forecastStart"):
            continue
        start, seen = at(r["forecastStart"]), r.get("first_retrieved_at") or ""
        if start is None or start.minute:
            continue
        z = r["zone"]; place[z] = r["place"]
        if num(r.get("tempNow")) and seen >= newest[z].get(start, ("",))[0]:
            newest[z][start] = (seen, r["tempNow"])
        if 6 <= start.hour <= 8 and r.get("hours") == WINDOW and num(r.get("tempMin")) and num(r.get("tempMax")):
            day = start.date().isoformat()
            if day not in given[z] or (start, seen) < given[z][day][:2]:      # the first one of that morning
                given[z][day] = (start, seen, r["tempMin"], r["tempMax"])
    change, recent = {}, {}
    for z in sorted(place):
        n, days = newest[z], []
        for day, (start, _, low, high) in sorted(given[z].items()):
            v = [n[t][1] for t in (start + i * HOUR for i in range(WINDOW)) if t in n]
            if len(v) >= NEEDED and start + (WINDOW - 1) * HOUR <= max(n):
                days.append([day, low, min(v), high, max(v)])
        gaps = [abs(d[i] - d[i + 1]) for d in days for i in (1, 3)]
        change[z] = {"place": place[z], "days": days, "cases": len(gaps),
                     "near_pct": round(100 * sum(g <= NEAR for g in gaps) / len(gaps), 1) if gaps else None,
                     "average": round(sum(gaps) / len(gaps), 2) if gaps else None, "largest": round(max(gaps), 1) if gaps else None}
        end = max(n) if n else None
        recent[z] = [[t.strftime("%Y-%m-%dT%HZ"), n[t][1]] for t in sorted(n) if t > end - 72 * HOUR] if n else []
    return change, recent


def use(doc):
    """{months, areas: {area: {group: [GWh or null per month]}}, names}"""
    months = sorted({r["period"] for r in doc["rows"]}); index = {m: i for i, m in enumerate(months)}
    areas, names = {}, {}
    for r in doc["rows"]:
        g, a = r["dimensions"]["Forbrukargruppe"], r["dimensions"]["Prisomraade"]
        if g not in GROUPS or r.get("unit") != "MWh":
            continue
        names[g] = r["labels"]["Forbrukargruppe"]
        if num(r["value"]):
            areas.setdefault(a, {}).setdefault(g, [None] * len(months))[index[r["period"]]] = round(r["value"] / 1000, 1)
    return {"months": months, "areas": areas, "names": {g: names[g] for g in GROUPS if g in names},
            "attribution": doc["attribution"], "license": doc["license"], "source_updated": doc.get("source_updated")}


def finland(rows):
    seen = {}
    for r in rows:
        key = FINLAND.get(str(r.get("id")))
        if key and num(r.get("value")) and r.get("unit") == "MW":
            k, when = (key, at(r["time"])), r.get("firstRetrievedAt") or ""
            if k not in seen or when >= seen[k][0]:                          # the newest version of a reading
                seen[k] = (when, r["value"])
    hours = defaultdict(lambda: defaultdict(list))
    for (key, t), (_, v) in seen.items():
        hours[t.date().isoformat(), key][t.hour].append(v)
    days = []
    for day in sorted({d for d, _ in hours}):
        out = [day]
        for key in FINLAND.values():
            h = hours.get((day, key), {})                                    # hour by hour first: readings are not evenly spread
            out.append(round(sum(sum(v) / len(v) for v in h.values()) / 24) if len(h) == 24 else None)
        if any(v is not None for v in out[1:]):
            days.append(out)
    return {"fields": ["day", *FINLAND.values()], "days": days, "unit": "MW", "attribution": "Fingrid / data.fingrid.fi", "license": "https://creativecommons.org/licenses/by/4.0/"}


def build(data):
    data = Path(data)
    change, recent = forecasts(rows_of(data / "archive/weather-forecast"))
    return {"schema_version": 1, "change": change, "recent": recent,
            "change_note": "Compared with MET Norway's newest value for each hour, from the same forecast service. Not a measurement.",
            "change_attribution": "MET Norway", "change_license": "https://creativecommons.org/licenses/by/4.0/",
            "use": use(json.loads((data / "ssb-14092-v1.json").read_text(encoding="utf-8"))),
            "finland": finland(rows_of(data / "observations/fingrid"))}


def stage(data, target):
    Path(target).write_text(json.dumps(build(data), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    import sys
    stage(Path(__file__).resolve().parents[1] / "data", sys.argv[1])
