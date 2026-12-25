"""The figures of the Solar & Wind page, counted from the sources at each site build. Nothing here is typed in.

Norway: Statistics Norway, table 14093 (MWh a month). It counts only the solar power that reaches the grid, not what the owners use
themselves (its own words under "Solar power" in "About the statistics", read 25 December 2026); the page says so.
The world and every other country: Ember. The two are never mixed in one comparison, and a region is never added to its countries.
Twelve months are the last twelve in the source against the twelve before. A country whose months end long before the newest in
Ember's file gets none, but its last whole year. A missing month makes the sum missing; it is never zero."""
import json, math
from pathlib import Path

LATE = 3       # months behind the newest country in Ember's file; older than that is no "last twelve months"
SURE = 0.02    # a share worked out from rounded figures is shown only when the rounding moves it by less than this part


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def at(period):          # "2026-11" -> a running number of the month
    return int(period[:4]) * 12 + int(period[5:7]) - 1


def name(n):
    return f"{n // 12}-{n % 12 + 1:02d}"


def total(series, end, months=12):
    v = [series.get(n) for n in range(end - months + 1, end + 1)]
    return sum(v) if all(num(x) for x in v) else None


def r6(v):
    return round(v, 6) if num(v) else None


def pair(series, end):
    return {"now": r6(total(series, end)), "before": r6(total(series, end - 12))}


def norway(doc):
    data = {}
    for r in doc["rows"]:
        key = r["dimensions"].get("Prisomraade"), r["measure"]
        data.setdefault(key, {})[at(r["period"].replace("M", "-"))] = r["value"] / 1e6 if num(r["value"]) else None
    get = lambda area, what: data.get((area, what), {})
    wind, solar, made = get("NO", "VindKraft"), get("NO", "SolKraft"), get("NO", "ProdTotal")
    end = max((n for n in wind if num(wind[n])), default=None)
    if end is None:
        return None
    names = {r["dimensions"].get("Prisomraade"): r["labels"].get("Prisomraade") for r in doc["rows"]}
    years = sorted({n // 12 for n in wind})
    whole = [y for y in years if num(total(wind, y * 12 + 11)) and num(total(solar, y * 12 + 11))]
    year = whole[-1] if whole else None
    return {"from": name(end - 11), "to": name(end), "wind": pair(wind, end), "solar": pair(solar, end), "all": pair(made, end),
            "month": {k: {"now": r6(s.get(end)), "before": r6(s.get(end - 12))} for k, s in (("wind", wind), ("solar", solar))},
            "areas": [{"code": a, "name": names[a], "wind": r6(total(get(a, "VindKraft"), end)), "solar": r6(total(get(a, "SolKraft"), end))}
                      for a in sorted(k for k in names if k and k != "NO")],
            "year": year and {"period": str(year), "wind": r6(total(wind, year * 12 + 11)), "solar": r6(total(solar, year * 12 + 11))},
            "updated": (doc.get("source_updated") or doc["generated"])[:10], "source": doc["source_page"], "license": doc["license"]}


def made(rows, end):
    """All power made in the twelve months, from the amount and the share of the larger of the two. (sum, how far the rounding can move it)"""
    out = slack = 0
    for n in range(end - 11, end + 1):
        best = max((f for f in (rows.get(n, {}).get("solar"), rows.get(n, {}).get("wind")) if f and num(f["twh"]) and num(f["share"]) and f["share"] > 0 and f["twh"] > 0),
                   key=lambda f: f["share"], default=None)
        if not best:
            return None
        v = best["twh"] / best["share"] * 100
        out += v
        slack += v * (0.0005 / best["share"] + 0.0005 / best["twh"])
    return out if slack / out < SURE else None


def place(year, month, newest):
    out = {"name": year["name"], "region": year["type"] == "Region"}
    last = year["rows"][-1]
    before = next((r for r in year["rows"] if int(r["period"]) == int(last["period"]) - 1), {})
    part = lambda r, f, k: (r.get(f) or {}).get(k)
    out["year"] = {"period": last["period"], **{f: {"twh": part(last, f, "twh"), "share": part(last, f, "share"), "before": part(before, f, "twh")} for f in ("wind", "solar")}}
    if not month:
        return out
    rows = {at(r["period"]): r for r in month["rows"]}
    end = max(rows)
    out["to"] = name(end)
    if newest - end > LATE:
        return out
    series = {f: {n: part(r, f, "twh") for n, r in rows.items()} for f in ("wind", "solar")}
    got = {f: pair(series[f], end) for f in series}
    if not any(num(got[f]["now"]) for f in got):
        return out
    now, was = made(rows, end), made(rows, end - 12)
    return {**out, "from": name(end - 11), **got, "all": {"now": now and round(now, 3), "before": was and round(was, 3)},
            "month": {f: {"now": series[f].get(end), "before": series[f].get(end - 12)} for f in series}}


def ember(doc):
    months = {(g["type"], g["name"]): g for g in doc["monthly"]["geographies"]}
    newest = max(at(g["rows"][-1]["period"]) for g in months.values())
    places = sorted((place(g, months.get((g["type"], g["name"])), newest) for g in doc["yearly"]["geographies"]), key=lambda p: (not p["region"], p["name"]))
    year = max(p["year"]["period"] for p in places)
    lands = [p for p in places if not p["region"] and p["year"]["period"] == year]
    top = {f: [{"name": p["name"], "twh": p["year"][f]["twh"]} for p in sorted((p for p in lands if num(p["year"][f]["twh"])), key=lambda p: -p["year"][f]["twh"])[:5]] for f in ("solar", "wind")}
    both = [(p["year"]["solar"]["share"] + p["year"]["wind"]["share"], p["name"]) for p in lands if num(p["year"]["solar"]["share"]) and num(p["year"]["wind"]["share"])]
    top["share"] = [{"name": n, "share": round(s, 1)} for s, n in sorted(both, reverse=True)[:5]]
    world = next((g["rows"] for g in doc["yearly"]["geographies"] if g["type"] == "Region" and g["name"] == "World"), [])
    more = [r for r in world if r["solar"] and r["wind"] and num(r["solar"]["twh"]) and num(r["wind"]["twh"]) and r["solar"]["twh"] > r["wind"]["twh"]]
    first = more[0] if more and more[0] is not world[0] and more == world[-len(more):] else None   # and it stayed so
    return {"places": places, "top": {"year": year, "countries": len(lands), **top},
            "first": first and {"year": first["period"], "since": world[0]["period"], **{f: {"twh": first[f]["twh"], "share": first[f]["share"]} for f in ("solar", "wind")}},
            "released": {"yearly": doc["yearly"]["sourceModified"][:10], "monthly": doc["monthly"]["sourceModified"][:10]}}


def american(states, units, doc):
    """Three figures for what stands in the United States. They count different things at different times; the page shows them side by side."""
    want = {"Solar": "solar", "Wind": "wind"}
    mw = {k: sum(r["known_mw"] for r in units["rows"] if r["technology"] == t and r["status"] == "operating") / 1000 for t, k in want.items()}
    out = [{"who": "units", "when": units["release"], **{k: round(v, 1) for k, v in mw.items()}}]
    last = (states or {}).get("capacity", {}).get("areas", {}).get("US-TOTAL", [None])[-1]
    if last:
        out.append({"who": "states", "when": last["period"], **{k: round(last[k]["nameplateMw"] / 1000, 1) for k in ("solar", "wind") if last[k] and num(last[k].get("nameplateMw"))}})
    row = next((g["rows"][-1] for g in (doc or {}).get("yearly", {}).get("geographies", []) if g["name"] == "United States"), None)
    if row:
        out.append({"who": "ember", "when": row["period"], **{k: round(row[k]["gw"], 1) for k in ("solar", "wind") if row[k] and num(row[k].get("gw"))}})
    return out


def british(planned):
    """Wind and sun on their way in Great Britain: the counts of the Planned projects page, repeats and old entries already out."""
    kinds = {"wind": ("Wind Onshore", "Wind Offshore"), "solar": ("Solar Photovoltaics",)}
    return {"release": planned["release"], **{k: {s: round(sum(r[s]["mw"] for r in planned["kinds"] if r["kind"] in names) / 1000, 1) for s in ("building", "permission", "waiting")} for k, names in kinds.items()}}


def build(data, inventory):
    from planned_summary import britain
    read = lambda f: json.loads((Path(data) / f).read_text(encoding="utf-8")) if (Path(data) / f).exists() else None
    doc, states = read("ember-renewables-v1.json"), read("eia-state-renewables-v1.json")
    units = next(s for s in inventory["sources"] if s["id"] == "eia")
    return {"schema_version": 1, "norway": norway(read("ssb-14093-v1.json")), "ember": ember(doc) if doc else None,
            "us": american(states, units, doc), "gb": british(britain(read("uk-repd-projects-v1.json")))}


def stage(data, inventory, target):
    """inventory: the solar-wind-v1.json this build has just made"""
    d = build(data, json.loads(Path(inventory).read_text(encoding="utf-8")))
    Path(target).write_text(json.dumps(d, ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    import sys
    stage(Path(__file__).resolve().parents[1] / "data", sys.argv[1], sys.argv[2])
