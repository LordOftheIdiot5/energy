"""NVE's own normal for the reservoirs: lowest, median and highest fill per week, for the five price areas and for Norway,
and NVE's weekly figure for the whole country since 1995 (the five areas do not add up to it).

NVE does not say in the file which years the median covers. We test it: it is reported only when the middle value of twenty
calendar years gives NVE's median for every area and week. Lowest and highest go back to 1995."""
import json, math, statistics
from pathlib import Path
from hydro_extended import LICENSE, write_json

BASE = "https://biapi.nve.no/magasinstatistikk/api/Magasinstatistikk/"
NORMAL_URL = BASE + "HentOffentligDataMinMaxMedian"
ZONES = {("NO", 0): "NO", **{("EL", n): f"NO{n}" for n in range(1, 6)}}
YEARS = 20


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def normals(raw):
    """{(zone, week): {min, median, max}} in per cent. Raises when an area or a week is missing."""
    out = {}
    for r in raw:
        zone, week = ZONES.get((r.get("omrType"), r.get("omrnr"))), r.get("iso_uke")
        v = [r.get(k) for k in ("minFyllingsgrad", "medianFyllingsGrad", "maxFyllingsgrad")]
        if zone is None or not isinstance(week, int) or not 1 <= week <= 53:
            continue
        if not all(num(x) and 0 <= x <= 1.05 for x in v) or not v[0] <= v[1] <= v[2]:
            raise ValueError(f"NVE normal out of range: {zone} week {week}")
        out[zone, week] = dict(zip(("min_pct", "median_pct", "max_pct"), (round(x * 100, 2) for x in v)))
    if any((z, w) not in out for z in ZONES.values() for w in range(1, 53)):
        raise ValueError("NVE normal is incomplete")
    return out


def median_years(raw, normal):
    """The twenty calendar years whose middle value is NVE's median, or None."""
    fill = {}
    for r in raw:
        zone = ZONES.get((r.get("omrType"), r.get("omrnr")))
        if zone and num(r.get("fyllingsgrad")):
            fill.setdefault((zone, r["iso_uke"]), {})[r["iso_aar"]] = r["fyllingsgrad"] * 100
    newest = max((y for v in fill.values() for y in v), default=0)
    for last in (newest - 1, newest - 2, newest):
        span = range(last - YEARS + 1, last + 1)
        pairs = [(statistics.median(fill[z, w][y] for y in span), n["median_pct"]) for (z, w), n in normal.items()
                 if w < 53 and all(y in fill.get((z, w), {}) for y in span)]
        if len(pairs) > 250 and all(abs(a - b) < .02 for a, b in pairs):
            return [span[0], span[-1]]
    return None


def refresh(path, raw, normal_raw, generated):
    normal = normals(normal_raw)
    norway = sorted({(r["iso_aar"], r["iso_uke"]): r for r in raw if r.get("omrType") == "NO" and num(r.get("fyllingsgrad"))
                     and 0 <= r["fyllingsgrad"] <= 1.05 and num(r.get("fylling_TWh"))}.items())
    if len(norway) < 1000:
        raise ValueError("NVE national series is incomplete")
    doc = {"schema_version": 1, "source": NORMAL_URL, "license": LICENSE, "attribution": "NVE",
           "median_years": median_years(raw, normal),
           "note": "Normal is NVE's median for the week. Lowest and highest are NVE's, from 1995. Missing weeks are not filled.",
           "rows": [{"zone": z, "week": w, **normal[z, w]} for z, w in sorted(normal)],
           "norway": [{"year": y, "week": w, "fill_pct": round(r["fyllingsgrad"] * 100, 2), "stored_twh": round(r["fylling_TWh"], 2)}
                      for (y, w), r in norway]}
    path = Path(path)
    try:
        old = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        old = {}
    if {k: v for k, v in old.items() if k != "generated"} != doc:      # no hourly rewrite of an unchanged file
        write_json(path, {**doc, "generated": generated})
    return normal
