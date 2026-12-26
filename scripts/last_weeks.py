"""The last weeks of day-ahead prices and of gas storage, day by day, from the archives this site keeps itself (data/archive).
A small file, made at each site build, for the folds on Prices and Gas storage. The archives begin in the middle of November 2026,
so nothing here says what is usual for the season. A day without a figure stays empty; nothing is filled in."""
import json, math
from datetime import date, timedelta
from pathlib import Path

DAYS = 56      # eight weeks at most


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def rows(data, kind):
    out = []
    for p in json.loads((Path(data) / "archive/index-v1.json").read_text(encoding="utf-8"))["partitions"]:
        if p["kind"] == kind:
            out += json.loads((Path(data) / p["path"]).read_text(encoding="utf-8"))["rows"]
    return out


def newest(rows, key):
    """A day can stand in the archive more than once, when the source corrected it: the last one we fetched counts."""
    out = {}
    for r in sorted(rows, key=lambda r: r.get("first_retrieved_at") or ""):
        out[key(r)] = r
    return out


def calendar(days):
    days = sorted(days)
    if not days:
        return []
    last, first = date.fromisoformat(days[-1]), date.fromisoformat(days[0])
    n = min((last - first).days + 1, DAYS)
    return [(last - timedelta(days=n - 1 - i)).isoformat() for i in range(n)]


def average(r):
    """The day's plain average of its hours or quarter-hours, only when none is missing."""
    v, step = (r or {}).get("prices") or [], (r or {}).get("interval_seconds")
    whole = step and round(len(v) * step / 3600, 6) in (23, 24, 25)      # 23 and 25 when the clocks change
    return round(sum(v) / len(v), 2) if whole and all(map(num, v)) else None


def prices(archive):
    got = newest([r for r in archive if r.get("unit") == "EUR/MWh"], lambda r: (r["zone"], r["delivery_date"]))
    days = calendar({d for _, d in got})
    zones = {z: [average(got.get((z, d))) for d in days] for z in sorted({z for z, _ in got})}
    zones = {z: v for z, v in zones.items() if any(x is not None for x in v)}
    sources = sorted({(r["attribution"], r["license"]) for r in got.values()})
    # which source each day really came from: when the usual one is down, a day can come from another
    who = {z: [None if v is None else sources.index((got[z, d]["attribution"], got[z, d]["license"])) for d, v in zip(days, zones[z])] for z in zones}
    return {"since": min((d for _, d in got), default=None), "days": days, "zones": zones, "from": who, "sources": sources}


def gas(archive):
    got = newest(archive, lambda r: (r["code"], r["date"]))
    days = calendar({d for _, d in got})
    names = {c: r["name"] for (c, _), r in sorted(got.items(), key=lambda x: x[0][1])}
    value = lambda c, d, k: got[c, d][k] if (c, d) in got and num(got[c, d].get(k)) else None
    places = [{"code": c, "name": names[c], "pct": [value(c, d, "fullPct") for d in days], "twh": [value(c, d, "twh") for d in days]} for c in sorted(names, key=lambda c: (c != "EU", names[c]))]
    return {"since": min((d for _, d in got), default=None), "days": days, "places": [p for p in places if any(x is not None for x in p["pct"])], "sources": sorted({(r["attribution"], r["license"]) for r in got.values()})}


def build(data):
    return {"schema_version": 1, "prices": prices(rows(data, "day-ahead")), "gas": gas(rows(data, "gas-storage"))}


def stage(data, target):
    Path(target).write_text(json.dumps(build(data), ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    import sys
    stage(Path(__file__).resolve().parents[1] / "data", sys.argv[1])
