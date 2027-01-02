"""Earlier years of gas storage (GIE AGSI), power prices and Danish production (Energinet). Started by hand only.

    python scripts/earlier_years.py gas|prices|denmark --out DIR          one small sample, checked, nothing published
    python scripts/earlier_years.py gas|prices|denmark --out DIR --full   everything
    python scripts/earlier_years.py join --out DIR --release TAG          the small daily file from the full results

Each source starts with a period we already hold. If those days do not match, it stops before asking for more.
Missing values stay empty and are counted. Full detail goes to DIR/detail (for a GitHub release), never into git.
"""
import argparse, gzip, json, math, os, re, sys, time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import energinet_energy as dk
from fetch import GAS_AREAS
from price_rights import EDS_AREAS

ROOT = Path(__file__).resolve().parents[1]
DAILY = "earlier-years-daily-v1.json"
UA = "Nordl-Energy/1.0 (energy.nordl.dev)"
EDS = "https://api.energidataservice.dk/dataset/"
GAS_FIELDS = ("full", "gasInStorage", "injection", "withdrawal", "workingGasVolume", "injectionCapacity", "withdrawalCapacity")
GAS_DAILY = ("EU", "DE", "IT", "NL", "FR", "AT", "HU")  # Europe and the six countries with the most storage
TYPES = ("OffshoreWindPower", "OnshoreWindPower", "HydroPower", "SolarPower", "SolarPowerSelfCon", "Biomass", "Biogas", "Waste", "FossilGas", "FossilOil", "FossilHardCoal", "GrossCon")
CREDIT = {
    "gas": {"source": "GIE AGSI", "url": "https://agsi.gie.eu/", "terms": "https://iip.gie.eu/data-usage"},
    "prices": {"source": "Energinet (Energi Data Service: Elspotprices, DayAheadPrices)", "url": "https://www.energidataservice.dk/", "terms": "https://www.energidataservice.dk/terms-and-conditions"},
    "denmark": {"source": dk.ATTR, "url": dk.SOURCE, "terms": dk.LICENSE},
}
NOTES = {
    "gas": "Percent full and TWh stored at the end of each gas day, as reported. A country starts when its operators began to report.",
    "prices": "Average day-ahead price per Danish calendar day in EUR/MWh, only for days with every hour or quarter. Until 30 September 2018 the German price is for Germany, Austria and Luxembourg together.",
    "denmark": "MWh per Danish calendar day, both price areas together, only for days with every hour. The source changed its method on 1 September 2026.",
}


class Refused(Exception):
    """The source said no three times. What was read so far is kept, but not published."""


def get(url, headers=None, sleep=time.sleep, opener=urlopen):
    for attempt in range(3):
        try:
            with opener(Request(url, headers={"Accept": "application/json", "User-Agent": UA, **(headers or {})}), timeout=240) as r:
                return json.load(r)
        except HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504):
                raise ValueError(f"HTTP {e.code}") from None
            asked = re.search(r"(\d+) seconds", e.read(2000).decode("utf-8", "replace")) or re.search(r"^(\d+)$", e.headers.get("Retry-After") or "")
            wait = min(int(asked[1]) if asked else 60, 900) + 5
            print(f"refused with {e.code}, attempt {attempt + 1}, the source asks for {wait - 5} s", flush=True)
            if attempt < 2:
                sleep(wait)
    raise Refused("refused three times")


def keeping(folder, fetch=get):
    """Every answer is also kept as it came, so a run that stops halfway loses nothing."""
    folder.mkdir(parents=True, exist_ok=True)

    def read(url, headers=None):
        doc = fetch(url, headers)
        (folder / f"{len(list(folder.iterdir())) + 1:03}.json.gz").write_bytes(gzip.compress(json.dumps({"url": url, "answer": doc}, separators=(",", ":")).encode(), 6, mtime=0))
        return doc
    return read


def number(v):
    if v is None or isinstance(v, str) and v.strip() in ("", "-"):
        return None
    n = float(v)
    if not math.isfinite(n):
        raise ValueError("not a number")
    return n


def compare(name, pairs, tolerance, allowed=0.05):
    """pairs: (key, new, held). The sources correct single days, so a few differences are fine; a pattern is not."""
    pairs = list(pairs)
    if not pairs:
        raise ValueError(f"{name}: no day in common with what we hold")
    wrong = [k for k, new, held in pairs if new is None or abs(new - held) > tolerance]
    print(f"{name}: {len(pairs)} figures compared with ours, {len(wrong)} different", wrong[:5], flush=True)
    if len(wrong) > allowed * len(pairs):
        raise ValueError(f"{name}: does not match what we hold")


# ---------- gas storage

def gas_page(doc, today):
    out = {}
    for r in doc["data"]:
        day = date.fromisoformat(r["gasDayStart"])
        if day > today or day.isoformat() in out:
            raise ValueError("gas: future or doubled day")
        row = [number(r.get(f)) for f in GAS_FIELDS]
        if row[0] is not None and not 0 <= row[0] <= 110 or row[1] is not None and row[1] < 0:
            raise ValueError("gas: impossible figure")
        out[day.isoformat()] = row
    return out


def gas(root, full, now, fetch=get, sleep=time.sleep):
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        raise ValueError("GIE_API_KEY is missing")
    held = {(r["code"], r["date"]): r["fullPct"] for p in sorted((root / "data/archive/gas-storage").glob("*.json"))
            for r in json.loads(p.read_text(encoding="utf-8"))["rows"] if r["fullPct"] is not None}
    result = {}
    for param, code, name in GAS_AREAS if full else GAS_AREAS[:2]:
        area, page, last = {}, 1, 1
        while page <= last:
            doc = fetch(f"https://agsi.gie.eu/api?{param}={code}&size=300&page={page}", {"x-key": key})
            if doc.get("error") or not doc.get("data"):
                raise ValueError(f"gas: {name} gave no days")
            new = gas_page(doc, now.date())
            if area.keys() & new.keys():
                raise ValueError(f"gas: {name} repeats days")
            area.update(new)
            if page == 1:
                last = int(doc.get("last_page") or 1)
                print(f"gas: {name}, {doc.get('total')} days in {last} pages", flush=True)
                same = [(d, new[d][0], held[code.upper(), d]) for d in new if (code.upper(), d) in held]
                if code.upper() in {c for c, _ in held}:
                    compare(f"gas {name}", same, 0.11)
            if not full:
                break
            page += 1
            sleep(1.5)
        result[code.upper()] = dict(sorted(area.items()))
        over = sum(r[0] is not None and r[0] > 100 for r in area.values())
        print(f"gas: {name} {min(area)} to {max(area)}, {len(area)} days, {sum(r[0] is None for r in area.values())} without a figure, {over} above 100%", flush=True)
    detail = {f"gas-storage-{c}.json": {"area": c, "columns": ["date", *GAS_FIELDS], "rows": [[d, *r] for d, r in rows.items()]} for c, rows in result.items()}
    daily = {}
    for c in GAS_DAILY:
        if c in result:
            daily[c + " percent"] = {d: r[0] for d, r in result[c].items()}
            daily[c + " TWh"] = {d: r[1] for d, r in result[c].items()}
    return detail, daily


# ---------- power prices

def local(stamp):
    return datetime.fromisoformat(stamp).replace(tzinfo=timezone.utc).astimezone(dk.ZONE)


def day_hours(day):
    a = datetime.combine(day, datetime.min.time(), dk.ZONE)
    b = datetime.combine(day + timedelta(days=1), datetime.min.time(), dk.ZONE)
    return round((b.astimezone(timezone.utc) - a.astimezone(timezone.utc)).total_seconds() / 3600)


def price_rows(doc, dataset, start, end, tomorrow):
    """{(area, UTC start): price}, checked. tomorrow: day-ahead prices may be one day ahead, never more."""
    stamp, price = ("HourUTC", "SpotPriceEUR") if dataset == "Elspotprices" else ("TimeUTC", "DayAheadPriceEUR")
    records = doc.get("records")
    if doc.get("dataset") != dataset or not records or doc.get("total", len(records)) != len(records):
        raise ValueError("prices: incomplete answer")
    names, out = {v: k for k, v in EDS_AREAS.items()}, {}
    for r in records:
        t, value = local(r[stamp]), number(r[price])
        key = names[r["PriceArea"]], r[stamp]
        if key in out or not start <= t.date() < end or t.date() > tomorrow or value is not None and not -1000 <= value <= 10000:
            raise ValueError("prices: doubled, misplaced or impossible hour")
        out[key] = value
    return out


def price_days(rows, per_hour):
    groups = defaultdict(list)
    for (area, stamp), value in rows.items():
        groups[area, local(stamp).date()].append(value)
    out = {}
    for (area, day), values in groups.items():
        want = day_hours(day) * per_hour
        if len(values) > want:
            raise ValueError(f"prices: {len(values)} prices on {day}")
        out[area, day.isoformat()] = round(sum(values) / want, 2) if len(values) == want and None not in values else None
    return out


def prices(root, full, now, fetch=get, sleep=time.sleep):
    held = {}
    for p in sorted((root / "data/archive/day-ahead").glob("*.json")):
        for r in json.loads(p.read_text(encoding="utf-8"))["rows"]:
            if r["zone"] in EDS_AREAS and None not in r["prices"]:
                held[r["zone"], r["delivery_date"]] = sum(r["prices"]) / len(r["prices"])
    quarter, hour = "DayAheadPrices", "Elspotprices"
    plan = [(quarter, "2026-01-01", "2026-12-01"), (quarter, "2025-10-01", "2026-01-01")]
    plan += [(hour, f"{y}-01-01", "2025-10-01" if y == 2025 else f"{y + 1}-01-01") for y in range(2025, 2014, -1)]
    if not full:
        plan = [(quarter, "2026-11-20", "2026-11-27"), (hour, "2015-01-01", "2015-01-08")]
    detail, daily = {}, {}
    for dataset, start, end in plan:
        if daily:
            sleep(360)  # Energinet counts both data sets together: a second call at once was refused on 24 December 2026
        stamp, price = ("HourUTC", "SpotPriceEUR") if dataset == hour else ("TimeUTC", "DayAheadPriceEUR")
        query = {"start": start, "end": end, "filter": json.dumps({"PriceArea": sorted(EDS_AREAS.values())}, separators=(",", ":")), "columns": f"{stamp},PriceArea,{price}", "sort": f"{stamp} asc", "limit": 0}
        rows = price_rows(fetch(EDS + dataset + "?" + urlencode(query)), dataset, date.fromisoformat(start), date.fromisoformat(end), now.date() + timedelta(days=1))
        days = price_days(rows, 1 if dataset == hour else 4)
        if not daily:
            compare("prices", [(k, days[k], held[k]) for k in sorted(days) if k in held], 0.05)
        daily.update(days)
        areas = sorted({a for a, _ in rows})
        table = defaultdict(dict)
        for (area, t), value in rows.items():
            table[t][area] = value
        detail[f"power-prices-{start[:4]}-{'hour' if dataset == hour else 'quarter'}.json"] = {"dataset": dataset, "unit": "EUR/MWh", "columns": ["startUTC", *areas], "rows": [[t, *(table[t].get(a) for a in areas)] for t in sorted(table)]}
        span = (date.fromisoformat(end) - date.fromisoformat(start)).days
        print(f"prices: {start} to {end}", {a: f"{sum(days.get((a, (date.fromisoformat(start) + timedelta(days=i)).isoformat())) is not None for i in range(span))} of {span} days" for a in areas}, flush=True)
    return detail, {a: {d: v for (b, d), v in sorted(daily.items()) if b == a} for a in sorted({a for a, _ in daily})}


# ---------- Denmark

def denmark_rows(doc, now):
    """The existing checks of energinet_energy.py take at most one month at a time."""
    if doc.get("total", len(doc["records"])) != len(doc["records"]):
        raise ValueError("denmark: incomplete answer")
    months = defaultdict(list)
    for r in doc["records"]:
        months[r["TimeDK"][:7]].append(r)
    return [row for month in sorted(months) for row in dk.normalize({"dataset": doc["dataset"], "records": months[month]}, now)]


def denmark_days(rows):
    groups = defaultdict(list)
    for r in rows:
        groups[r["timeDK"][:10]].append(r)
    out = {f: {} for f in TYPES}
    for day, hours in sorted(groups.items()):
        whole = len(hours) == 2 * day_hours(date.fromisoformat(day))
        for f in TYPES:
            values = [h[f] for h in hours]
            out[f][day] = round(sum(values)) if whole and None not in values else None
    return out


def denmark(root, full, now, fetch=get, sleep=time.sleep):
    ours = {}
    for p in sorted((root / "data/energinet-history").glob("*.json")):
        for r in json.loads(p.read_text(encoding="utf-8"))["rows"]:
            ours[r["id"], r["time"]] = r
    # The first period begins with August 2016, the last month before the gap, and 2024 ends with one we hold.
    plan = [("2016-08-01", "2017-01-01"), *((f"{y}-01-01", f"{y + 1}-01-01") for y in range(2017, 2025)), ("2026-01-01", "2026-11-01")]
    if not full:
        plan = [("2016-08-29", "2016-09-03")]
    detail, merged = {}, dict(ours)
    for i, (start, end) in enumerate(plan):
        if i:
            sleep(180)
        rows = denmark_rows(fetch(dk.SOURCE + "?" + urlencode({"start": start, "end": end, "limit": 0})), now)
        if any(not start <= r["timeDK"][:10] < end for r in rows):
            raise ValueError("denmark: hours outside the period")
        same = [(r["time"], r["GrossCon"], ours[r["id"], r["time"]]["GrossCon"]) for r in rows
                if (r["id"], r["time"]) in ours and ours[r["id"], r["time"]]["version"] == r["version"] and ours[r["id"], r["time"]]["GrossCon"] is not None]
        if i == 0 or same:
            compare(f"denmark {start[:4]}", same, 0.01)
        for r in rows:
            k = r["id"], r["time"]
            if k not in merged or dk.VERSIONS[r["version"]] >= dk.VERSIONS[merged[k]["version"]]:
                merged[k] = r
        columns = ["id", "time", "version", *dk.FIELDS]
        detail[f"denmark-production-{start[:4]}.json"] = {"units": dk.UNITS, "exchangeDirections": dk.DIRECTIONS, "columns": columns, "rows": [[r[c] for c in columns] for r in sorted(rows, key=lambda r: (r["time"], r["id"]))]}
        d, want = date.fromisoformat(start), 0
        while d < date.fromisoformat(end):
            want += 2 * day_hours(d)
            d += timedelta(days=1)
        print(f"denmark: {start} to {end}, {len(rows)} of {want} hours", flush=True)
    return detail, denmark_days(merged.values() if full else rows)


# ---------- files

def series(days):
    """{day: value} as a start day and one value per day; days that are not there become empty."""
    first, last = date.fromisoformat(min(days)), date.fromisoformat(max(days))
    values = [days.get((first + timedelta(days=i)).isoformat()) for i in range((last - first).days + 1)]
    return {"start": first.isoformat(), "end": last.isoformat(), "missing": values.count(None), "values": values}


def save(out, source, detail, daily, full, now):
    (out / "detail").mkdir(parents=True, exist_ok=True)
    head = {"schemaVersion": 1, **CREDIT[source], "note": NOTES[source], "retrievedAt": now.isoformat(timespec="seconds")}
    for name, doc in detail.items():
        raw = json.dumps({**head, **doc}, separators=(",", ":"), allow_nan=False).encode()
        (out / "detail" / (name + ".gz")).write_bytes(gzip.compress(raw, 9, mtime=0))
    part = {**head, "full": full, "series": {k: series(v) for k, v in daily.items()}}
    (out / f"daily-{source}.json").write_text(json.dumps(part, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    size = sum(p.stat().st_size for p in (out / "detail").iterdir())
    print(f"{source}: {len(detail)} detail files, {size / 1e6:.1f} MB compressed", flush=True)
    for k, s in part["series"].items():
        print(f"  {k}: {s['start']} to {s['end']}, {s['missing']} days without a figure", flush=True)


def join(out, target, release):
    doc = json.loads(target.read_text(encoding="utf-8")) if target.exists() else {"schemaVersion": 1, "sources": {}}
    parts = sorted(out.rglob("daily-*.json"))
    if not parts:
        raise ValueError("nothing to join")
    for p in parts:
        part = json.loads(p.read_text(encoding="utf-8"))
        if part.pop("full") is not True:
            raise ValueError("a sample is never published")
        doc["sources"][p.stem.removeprefix("daily-")] = {**part, "detailRelease": release}
    target.write_text(json.dumps(doc, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8", newline="\n")
    print(f"{target.name}: {target.stat().st_size / 1e6:.2f} MB, sources {sorted(doc['sources'])}")


def main():
    a = argparse.ArgumentParser()
    a.add_argument("source", choices=("gas", "prices", "denmark", "join"))
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--full", action="store_true")
    a.add_argument("--release")
    args = a.parse_args()
    if args.source == "join":
        if not args.release:
            a.error("--release is needed")
        join(args.out, ROOT / "data" / DAILY, args.release)
        return 0
    if os.environ.get("GITHUB_ACTIONS") != "true":
        a.error("only the GitHub job may ask the sources; the owner says yes to each run")
    now = datetime.now(timezone.utc)
    try:
        detail, daily = {"gas": gas, "prices": prices, "denmark": denmark}[args.source](ROOT, args.full, now, keeping(args.out / "answers"))
    except (Refused, ValueError, KeyError) as e:
        print(f"::error::{args.source}: {type(e).__name__} {e}")
        return 1
    save(args.out, args.source, detail, daily, args.full, now)
    return 0


if __name__ == "__main__":
    sys.exit(main())
