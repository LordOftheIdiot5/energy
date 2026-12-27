"""Hourly power flows between the 13 US regions of EIA, and to Canada and Mexico: data/us-flows-v1.json.

Source: EIA-930, the half-year INTERCHANGE file (public domain, no key). It gives the flow between two balancing authorities, as each of
them reports it; here the links between two regions are added up, for each side apart. The file is more than a day behind: "lastHourUtc"
says how far it reaches, and the figures are never "now".

Same format as the flows of europe-grid-v1.json: the hour is named by its start in UTC, MW, + = into the first region ("a"), null = not known.

The two sides of a link often disagree by hundreds of MW, for reasons EIA does not give. So:
- agree:     one value, the figure of region a; an hour in which they are too far apart has none
- disagree:  no value at all, only both figures
- one side:  the value of the side that reports it (Canada and Mexico do not report)
- too few hours: the sides have too few hours in common to say; no value
"""
import argparse
import csv
import hashlib
import json
import math
import os
import tempfile
import urllib.error
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

from eia930_us_grid import BASE, MAX_BYTES, RIGHTS, SOURCE, time_utc, value

NAME = "us-flows-v1.json"
REGIONS = {"CAL": "California", "CAR": "Carolinas", "CENT": "Central", "FLA": "Florida", "MIDA": "Mid-Atlantic", "MIDW": "Midwest",
           "NE": "New England", "NW": "Northwest", "NY": "New York", "SE": "Southeast", "SW": "Southwest", "TEN": "Tennessee",
           "TEX": "Texas", "CAN": "Canada", "MEX": "Mexico"}
COLUMNS = ("Balancing Authority", "Directly Interconnected Balancing Authority", "Interchange (MW)", "UTC Time at End of Hour",
           "Region", "DIBA_Region", "Data Date")
LIMIT_MW = 50          # two figures for one hour agree when they are no further apart than this,
LIMIT_SHARE = 0.05     # or than this share of the larger one
AGREE_HOURS = 0.9      # and a link agrees when they do in this share of the hours both sides have
COMPARE = 7 * 24       # hours compared
MIN_COMMON = 48        # fewer hours in common: we cannot say
SHOW = 48              # hours in the file
IMPOSSIBLE_MW = 20000  # no link between two authorities carries this; EIA's file held 53,634 MW between two in Florida in December 2026
STATUS = {"agree": "The two sides agree", "disagree": "The two sides disagree", "one side": "Reported by one side",
          "too few hours": "Too few hours from both sides to compare"}
NOTE = ("Hours are named by their start in UTC. MW, + = into region a. value: one figure where the two sides agree or only one reports; "
        "null where they disagree or a figure is missing. aSays and bSays: what each side reports, always with the sign of region a. "
        "The newest hour is more than a day old: never show these figures as now.")


def file_for(day) -> str:
    return BASE + f"EIA930_INTERCHANGE_{day.year}_{'Jan_Jun' if day.month <= 6 else 'Jul_Dec'}.csv"


def files_for(now: datetime) -> list:
    """The half-year file; in the first days of January and July also the one before it, or the week is not whole."""
    return list(dict.fromkeys(file_for((now - timedelta(days=d)).date()) for d in (COMPARE // 24 + 3, 1)))


def fetch(url: str, path: Path) -> str:
    """The file goes to disk (100 MB); returns its SHA-256."""
    sha, size = hashlib.sha256(), 0
    with urlopen(Request(url, headers={"User-Agent": "Nordl Energy research (+https://energy.nordl.dev/)", "Accept-Encoding": "identity"}),
                 timeout=90) as r, open(path, "wb") as f:
        if r.status != 200 or r.geturl() != url:
            raise ValueError("source response")
        while part := r.read(1 << 20):
            size += len(part)
            if size > MAX_BYTES:
                raise ValueError("source size")
            sha.update(part)
            f.write(part)
    return sha.hexdigest()


def read(lines, now: datetime, into: dict) -> None:
    """Adds the rows of the compared days: {"mw": {(from, to): {hour start: MW or None}}, "region": {...}, "bad": {...}}"""
    rows = csv.DictReader(lines)
    if not set(COLUMNS) <= set(rows.fieldnames or []):
        raise ValueError("EIA interchange header")
    first, wanted = now - timedelta(hours=COMPARE + 72), {}
    for r in rows:
        day = r["Data Date"]
        if day not in wanted:
            wanted[day] = datetime.strptime(day, "%m/%d/%Y").replace(tzinfo=timezone.utc) >= first - timedelta(days=1)
        if not wanted[day]:
            continue
        start = time_utc(r["UTC Time at End of Hour"]) - timedelta(hours=1)
        if not first <= start or start + timedelta(hours=1) > now:
            continue
        a, b = r["Balancing Authority"].strip(), r["Directly Interconnected Balancing Authority"].strip()
        for ba, region in ((a, r["Region"].strip()), (b, r["DIBA_Region"].strip())):
            if region not in REGIONS or into["region"].setdefault(ba, region) != region:
                raise ValueError("EIA region of " + ba[:8])
        mw, why = value(r["Interchange (MW)"]), None
        if mw is not None and abs(mw) > IMPOSSIBLE_MW:
            why = f"over {IMPOSSIBLE_MW:,} MW, which no link carries"
        seen = into["mw"][a, b]
        if start in seen and seen[start] != mw:
            why = "two different figures for one hour"
        if why:
            into["bad"][a, b, why].add(start)
        seen[start] = None if why or (a, b) in into["twice"] and start in into["twice"][a, b] else mw
        if why and why.startswith("two"):
            into["twice"].setdefault((a, b), set()).add(start)


def empty() -> dict:
    return {"mw": defaultdict(dict), "region": {}, "bad": defaultdict(set), "twice": {}}


def side(data: dict, links: list, sign: int) -> dict:
    """{hour: MW} of one side: the sum of its links, only the hours in which every one of them has a figure"""
    each = [data["mw"][x] for x in links]
    return {h: sign * sum(e[h] for e in each) for h in set().union(*each) if all(e.get(h) is not None for e in each)} if each else {}


def near(x: float, y: float) -> bool:
    return abs(x - y) <= max(LIMIT_MW, LIMIT_SHARE * max(abs(x), abs(y)))


def link(a_says: dict, b_says: dict, both_report: bool, last: datetime) -> dict:
    """One link: status, how far apart the two sides are, and the hours shown"""
    common = [h for h in a_says if h in b_says and h > last - timedelta(hours=COMPARE)]
    apart = sorted(abs(a_says[h] - b_says[h]) for h in common)
    agreed = sum(near(a_says[h], b_says[h]) for h in common)
    if not both_report:
        status = "one side"
    elif len(common) < MIN_COMMON:
        status = "too few hours"
    else:
        status = "agree" if agreed >= AGREE_HOURS * len(common) else "disagree"
    rows = []
    for n in range(SHOW - 1, -1, -1):
        h = last - timedelta(hours=n)
        x, y = a_says.get(h), b_says.get(h)
        if status == "one side":
            v = x if x is not None else y
        else:
            v = x if status == "agree" and x is not None and y is not None and near(x, y) else None
        rows.append([iso(h), v, x, y])
    known = [r for r in rows if r[1] is not None]
    return {"status": status, "says": STATUS[status], "hoursCompared": len(common), "hoursAgreed": agreed,
            "medianDifferenceMw": (apart[(len(apart) - 1) // 2] + apart[len(apart) // 2]) / 2 if apart else None,
            "largestDifferenceMw": apart[-1] if apart else None,
            "latest": {"hourUtc": known[-1][0], "mw": known[-1][1]} if known else None, "hourly": rows}


def iso(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def build(data: dict, now: datetime, sources: list) -> dict:
    between = defaultdict(lambda: ([], []))
    hours = set()
    for (x, y), v in data["mw"].items():
        p, q = data["region"][x], data["region"][y]
        if p == q:
            continue
        a, b = sorted((p, q), key=lambda r: (r in ("CAN", "MEX"), r))    # Canada and Mexico always second
        between[a, b][0 if p == a else 1].append((x, y))
        hours |= {h for h, mw in v.items() if mw is not None}
    if not hours:
        raise ValueError("no flows between regions")
    last = max(hours)
    links = []
    for (a, b), (mine, theirs) in sorted(between.items()):
        # EIA counts + as out of the authority that reports; here + is into a
        row = link(side(data, mine, -1), side(data, theirs, 1), bool(mine and theirs), last)
        links.append({"a": a, "b": b, "source": "EIA-930", "reportedBy": [r for r, s in ((a, mine), (b, theirs)) if s],
                      "authorities": sorted({"-".join(sorted(x)) for x in mine + theirs}), **row})
    doc = {"schemaVersion": 1, "source": "U.S. Energy Information Administration, Form EIA-930", "sourceUrl": SOURCE, "rightsUrl": RIGHTS,
           "attribution": "Source: U.S. Energy Information Administration (EIA), Hourly Electric Grid Monitor", "files": sources,
           "retrievedAt": now.replace(microsecond=0).isoformat().replace("+00:00", "Z"), "lastHourUtc": iso(last), "units": "MW",
           "intervalMinutes": 60, "columns": ["hourStartUtc", "value", "aSays", "bSays"], "note": NOTE,
           "agreeRule": {"hour": f"no more than {LIMIT_MW} MW or {LIMIT_SHARE:.0%} of the larger figure apart, whichever is more",
                         "link": f"at least {AGREE_HOURS:.0%} of the hours both sides report, over {COMPARE // 24} days, at least {MIN_COMMON} hours",
                         "value": "the figure of region a, the first by code", "limitMw": LIMIT_MW, "limitShare": LIMIT_SHARE,
                         "agreeHours": AGREE_HOURS, "minCommonHours": MIN_COMMON},
           "regions": REGIONS, "links": links,
           "leftOut": [{"from": x, "to": y, "hours": len(h), "lastHourUtc": iso(max(h)), "reason": why}
                       for (x, y, why), h in sorted(data["bad"].items())]}
    validate(doc)
    return doc


def validate(d: dict) -> bool:
    if d.get("schemaVersion") != 1 or d.get("source") != "U.S. Energy Information Administration, Form EIA-930" or d.get("units") != "MW" \
            or d.get("rightsUrl") != RIGHTS or d.get("note") != NOTE or d.get("regions") != REGIONS or not d["files"] \
            or not all(f["url"].startswith(BASE + "EIA930_INTERCHANGE_") and len(f["sha256"]) == 64 for f in d["files"]):
        raise ValueError("US flows provenance")
    last, got = time_utc(d["lastHourUtc"]), time_utc_any(d["retrievedAt"])
    if not timedelta(0) <= got - last <= timedelta(days=7):
        raise ValueError("US flows age")
    names = [(x["a"], x["b"]) for x in d["links"]]
    if not 15 <= len(names) <= 60 or len(set(names)) != len(names) or not all(a != b and a in REGIONS and b in REGIONS for a, b in names):
        raise ValueError("US flows links")
    want = [iso(last - timedelta(hours=n)) for n in range(SHOW - 1, -1, -1)]
    for x in d["links"]:
        if x["status"] not in STATUS or x["says"] != STATUS[x["status"]] or [r[0] for r in x["hourly"]] != want \
                or (x["status"] == "one side") != (len(x["reportedBy"]) == 1):
            raise ValueError("US flows link")
        for _, v, p, q in x["hourly"]:
            if any(m is not None and (type(m) not in (int, float) or not math.isfinite(m) or abs(m) > 5 * IMPOSSIBLE_MW) for m in (v, p, q)):
                raise ValueError("US flows value")
            if x["status"] in ("disagree", "too few hours") and v is not None or x["status"] == "agree" and v is not None and (
                    p != v or q is None or not near(p, q)) or x["status"] == "one side" and v not in (p, q):
                raise ValueError("US flows: a value where the sides do not agree")
    return True


def time_utc_any(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    now, data, sources = datetime.now(timezone.utc), empty(), []
    urls = files_for(now)
    for url in urls:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "interchange.csv"
            try:
                sha = fetch(url, path)
            except urllib.error.HTTPError as e:
                if e.code == 404 and len(urls) > 1:   # a new half-year's file is not there on its first day
                    print("not there:", url)
                    continue
                raise
            with open(path, encoding="utf-8-sig", newline="") as f:
                read(f, now, data)
            sources.append({"url": url, "sha256": sha})
    doc = build(data, now, sources)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    tmp = a.out.with_suffix(".tmp")
    tmp.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    os.replace(tmp, a.out)
    print("US_FLOWS", json.dumps({"lastHourUtc": doc["lastHourUtc"], "bytes": a.out.stat().st_size, "leftOut": doc["leftOut"]}))
    for x in doc["links"]:
        print("US_LINK", f"{x['a']}-{x['b']}", x["status"], f"{x['hoursAgreed']}/{x['hoursCompared']}", x["medianDifferenceMw"], x["largestDifferenceMw"], x["latest"])


if __name__ == "__main__":
    main()
