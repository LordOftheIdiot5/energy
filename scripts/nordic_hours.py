"""Builds the hourly Nordic data file for the hour simulation (world-map-hours.js) from the files that
nordic_hours_fetch.py keeps outside the repo. Nothing is filled in: an hour a source lacks stays null.

Usage: python scripts/nordic_hours.py --cache <folder> --out <file.json> [--from 2026-11-01 --to 2026-12-01]
"""
from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

from nordic_hours_fetch import END, MBA, OUTSIDE, START

AREAS = list(MBA)
# made per area: hydro and heat plants are worked out by the engine; the rest is given
KINDS = ["hydro", "heat", "wind", "solar", "nuclear", "other"]
# borders, always first area to second: the name JAO uses for the limit each way, and how Statnett names the measured flow
BORDERS = [("NO1", "NO2"), ("NO1", "NO3"), ("NO1", "NO5"), ("NO2", "NO5"), ("NO3", "NO4"), ("NO3", "NO5"), ("NO1", "SE3"), ("NO3", "SE2"),
           ("NO4", "SE1"), ("NO4", "SE2"), ("NO4", "FI"), ("SE1", "SE2"), ("SE2", "SE3"), ("SE3", "SE4"), ("SE1", "FI"), ("SE3", "FI"),
           ("NO2", "DK1"), ("SE3", "DK1"), ("SE4", "DK2"), ("DK1", "DK2"),
           ("NO2", "DE"), ("NO2", "NL"), ("NO2", "GB"), ("DK1", "DE"), ("DK1", "NL"), ("DK1", "GB"), ("DK2", "DE"), ("SE4", "DE"), ("SE4", "PL"), ("SE4", "LT"), ("FI", "EE")]
STATNETT = {"EN": "GB"}
REVERSED = {("SE4", "DK2"), ("SE4", "DE"), ("SE4", "LT")}
CALCULATED = {("NO4", "SE1")}
# sea cables with converters: their power is set, not shared out by the grid
CABLES = {("NO2", "DK1"), ("SE3", "DK1"), ("SE3", "FI"), ("DK1", "DK2")}
SHARED = [("SE1", "SE2"), ("SE2", "SE3"), ("SE3", "SE4"), ("SE1", "FI"), ("SE4", "DK2"), ("NO4", "SE1")]
DK_HEAT = ["Biomass", "Biogas", "Waste", "FossilGas", "FossilOil", "FossilHardCoal"]


def stamp(t):
    return t.strftime("%Y-%m-%dT%H")


def num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def total(*vals):
    """A sum only when every part is there."""
    return None if any(v is None for v in vals) else sum(vals)


def spot(row):
    """eSett publishes the imbalance price and how far it lies from spot; spot is the first less the second."""
    a, b = num(row.get("imblSalesPrice")), num(row.get("imblSpotDifferencePrice"))
    return None if a is None or b is None else a - b


def esett(cache):
    price, use, made = {}, {}, {}
    for a in AREAS:
        for p in (cache / "esett").glob(f"EXP14-{a}-*.json"):
            for r in load(p):
                price[a, r["timestampUTC"][:13]] = spot(r)
        for p in (cache / "esett").glob(f"EXP15-{a}-*.json"):
            for r in load(p):
                v = num(r.get("total"))
                use[a, r["timestampUTC"][:13]] = None if v is None else -v
        for p in (cache / "esett").glob(f"EXP16-{a}-*.json"):
            for r in load(p):
                g = {k: num(r.get(k)) for k in ("hydro", "thermal", "wind", "windOffshore", "solar", "nuclear", "other", "energyStorage")}
                made[a, r["timestampUTC"][:13]] = {"hydro": g["hydro"], "heat": g["thermal"], "wind": total(g["wind"], g["windOffshore"] or 0), "solar": g["solar"],
                                                   "nuclear": g["nuclear"], "other": total(g["other"], g["energyStorage"] or 0)}
    return price, use, made


def denmark(cache):
    """Danish production by type. Several versions of an hour can exist; the first the source lists is its newest."""
    out = {}
    for p in sorted((cache / "denmark").glob("*.json")):
        for r in load(p)["records"]:
            key = r["PriceArea"], r["TimeUTC"][:13]
            if key in out:
                continue
            out[key] = {"hydro": num(r.get("HydroPower")), "heat": total(*[num(r.get(k)) or 0.0 for k in DK_HEAT]), "nuclear": 0.0, "other": 0.0,
                        "wind": total(num(r.get("OffshoreWindPower")), num(r.get("OnshoreWindPower"))), "solar": num(r.get("SolarPower"))}
    return out


def limits(cache):
    out = {}
    for p in (cache / "jao").glob("*.json"):
        for r in load(p)["data"]:
            h = r["dateTimeUtc"][:13]
            for a, b in BORDERS:
                there, back = num(r.get(f"border_{a}_{b}")), num(r.get(f"border_{b}_{a}"))
                if there is not None and back is not None:
                    out[a, b, h] = [max(0, there), max(0, back)]
    return out


def area_limits(cache):
    """The most an area could take (minus) and send (plus) over its ordinary, alternating-current borders."""
    out = {}
    for p in (cache / "jao-area").glob("*.json"):
        for r in load(p)["data"]:
            for a in AREAS:
                low, high = num(r.get("min_" + a)), num(r.get("max_" + a))
                if low is not None and high is not None:
                    out[a, r["dateTimeUtc"][:13]] = [min(0, low), max(0, high)]
    return out


def flows(cache):
    """Measured flow, first area to second. Two things about Statnett's history were found by holding it against Energinet's
    settled exchange and the measured balance of each area: the value asked for at 13:00 is the mean of 12:00 to 13:00, and
    three Swedish borders carry the opposite sign to the way they are named."""
    way = {(a, b): 1 for a, b in BORDERS} | {(b, a): -1 for a, b in BORDERS}
    out, pack = {}, cache / "flows-pack.json"            # thousands of small files: read once, then kept as one
    kept = load(pack) if pack.exists() else {}
    with ThreadPoolExecutor(8) as pool:
        kept.update(pool.map(lambda p: (p.stem, load(p)), [p for p in (cache / "flows").glob("*.json") if p.stem not in kept]))
    pack.write_text(json.dumps(kept), encoding="utf-8")
    for at, rows in kept.items():
        h = stamp(datetime.strptime(at, "%Y-%m-%dT%H") - timedelta(hours=1))
        for r in rows:
            a, b, v = (STATNETT.get(r[k], r[k]) for k in ("OutAreaElspotId", "InAreaElspotId", "Value"))
            if num(v) is None or (a, b) not in way:
                continue
            k = (a, b) if way[a, b] == 1 else (b, a)
            out[(*k, h)] = v * way[a, b] * (-1 if k in REVERSED else 1)
    return out


def worked_out(flow, use, made, h):
    """NO4-SE1 has no measured history. What Swedish area 1 made, used and sent over its other, measured borders leaves only
    this: calculated, not measured (48 hours held against ENTSO-E: 73 MW apart on average). The same sum for NO1-SE3 was
    904 MW apart, so that border is left empty."""
    g, u = made.get(("SE1", h)), use.get(("SE1", h))
    if not g or u is None:
        return {}
    net = total(*g.values(), -u)
    return {("NO4", "SE1"): total(flow.get(("SE1", "SE2", h)), flow.get(("SE1", "FI", h)), None if net is None else -net)}


def least_squares(rows, wanted, ridge=1e4):
    """Weights that best turn each row into the wanted number; the small ridge keeps them tame where areas move together."""
    n = len(rows[0])
    m = [[sum(r[i] * r[j] for r in rows) + (ridge if i == j else 0) for j in range(n)] + [sum(r[i] * w for r, w in zip(rows, wanted))] for i in range(n)]
    for i in range(n):
        k = max(range(i, n), key=lambda x: abs(m[x][i]))
        m[i], m[k] = m[k], m[i]
        for k in range(i + 1, n):
            f = m[k][i] / m[i][i]
            m[k] = [x - f * y for x, y in zip(m[k], m[i])]
    x = [0.0] * n
    for i in reversed(range(n)):
        x[i] = (m[i][n] - sum(m[i][j] * x[j] for j in range(i + 1, n))) / m[i][i]
    return x


def shares(d):
    """In a shared grid power takes every way at once. How it divides hardly changes, so it can be read from measured hours:
    MW over a border for each MW an area sends into the shared grid. Only the test's working days are used, never its test days."""
    start = datetime.fromisoformat(d["startUtc"].replace("Z", "+00:00"))
    flow = {(b["a"], b["b"]): b["flow"] for b in d["borders"]}
    areas = [a for a in AREAS if a != "DK1"]
    given = {b: [] for b in SHARED}
    for h in range(d["hours"]):
        if 15 <= (start + timedelta(hours=h)).day <= 21:
            continue
        row = []
        for a in areas:
            s, cables = d["areas"][a], [v[h] if k[0] == a else None if v[h] is None else -v[h] for k, v in flow.items() if a in k and (k in CABLES or k[1] not in AREAS)]
            row.append(total(*[s[k][h] for k in KINDS], None if s["use"][h] is None else -s["use"][h], *[None if v is None else -v for v in cables]))
        if None in row:
            continue
        for b in SHARED:
            if flow[b][h] is not None:
                given[b].append((row + [1000.0], flow[b][h]))
    return {f"{a}-{b}": {"hours": len(g), "share": dict(zip(areas, [round(v, 3) for v in least_squares([x for x, _ in g], [y for _, y in g])]))}
            for (a, b), g in given.items() if len(g) > 200}


def outside(cache):
    out = {}
    for z in OUTSIDE:
        got = defaultdict(list)
        for p in (cache / "outside").glob(f"{z}-*.json"):
            for r in load(p)["data"]:
                v = num(r["values"].get("day_ahead_price"))
                if v is not None:
                    t = datetime.fromisoformat(r["timestamp"]).astimezone(timezone.utc)
                    got[stamp(t)].append((t.minute, v))
        for h, v in got.items():
            v = dict(v)                                        # the two halves of the year share a day
            out["DE" if z == "DE-LU" else z, h] = sum(v.values()) / len(v)
    rates = {}
    for p in (cache / "outside").glob("gbp*.json"):
        d = load(p)
        days = d["structure"]["dimensions"]["observation"][0]["values"]
        for i, v in next(iter(d["dataSets"][0]["series"].values()))["observations"].items():
            rates[days[int(i)]["id"]] = v[0]
    got = defaultdict(dict)
    for p in (cache / "outside").glob("GB-*.json"):
        for r in load(p)["data"]:
            if num(r.get("price")) is not None and (r.get("volume") or 0) > 0:
                got[r["startTime"][:13]][r["startTime"]] = r["price"]
    for h, v in got.items():
        day = max((x for x in rates if x <= h[:10]), default=min(rates))
        out["GB", h] = sum(v.values()) / len(v) / rates[day]        # the ECB rate is pounds for one euro
    return out


def build(cache, start, end):
    hours, t = [], start
    while t < end:
        hours.append(stamp(t))
        t += timedelta(hours=1)
    price, use, made = esett(cache)
    dk, lim, area, flow, out = denmark(cache), limits(cache), area_limits(cache), flows(cache), outside(cache)
    whole = lambda v: None if v is None else round(v)
    row = lambda f: [f(h) for h in hours]
    for h in hours:
        flow.update({(*k, h): v for k, v in worked_out(flow, use, made, h).items()})
    areas = {}
    for a in AREAS:
        g = dk if a.startswith("DK") else made
        areas[a] = {"price": row(lambda h: None if price.get((a, h)) is None else round(price[a, h], 1)), "use": row(lambda h: whole(use.get((a, h)))),
                    **{k: row(lambda h: whole((g.get((a, h)) or {}).get(k))) for k in KINDS},
                    "low": row(lambda h: whole(area.get((a, h), [None])[0])), "high": row(lambda h: whole(area.get((a, h), [None, None])[1]))}
    d = {"schemaVersion": 1, "startUtc": hours[0] + ":00:00Z", "hours": len(hours), "areas": areas,
            "outside": {z: row(lambda h: None if (z, h) not in out else round(out[z, h], 1)) for z in ("DE", "NL", "GB", "PL", "LT", "EE")},
            "borders": [{"a": a, "b": b, "flowIs": "calculated" if (a, b) in CALCULATED else "measured", "there": row(lambda h: whole(lim.get((a, b, h), [None])[0])), "back": row(lambda h: whole(lim.get((a, b, h), [None, None])[1])),
                         "flow": row(lambda h: whole(flow.get((a, b, h))))} for a, b in BORDERS]}
    return d


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    day = lambda s: datetime.fromisoformat(s).replace(tzinfo=timezone.utc)
    ap.add_argument("--from", dest="start", type=day, default=START)
    ap.add_argument("--to", dest="end", type=day, default=END)
    a = ap.parse_args(argv)
    full = build(a.cache, START, END)
    d = full if (a.start, a.end) == (START, END) else build(a.cache, a.start, a.end)
    d["split"] = shares(full)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(d, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    gaps = {f"{n}.{k}": v.count(None) for n, s in d["areas"].items() for k, v in s.items() if v.count(None)}
    print(f"{a.out}: {d['hours']} hours; missing hours per series: {gaps or 'none'}")
    print("outside missing:", {k: v.count(None) for k, v in d["outside"].items()})
    print("borders missing (limit, flow):", {f"{b['a']}-{b['b']}": (b["there"].count(None), b["flow"].count(None)) for b in d["borders"]})


if __name__ == "__main__":
    main()
