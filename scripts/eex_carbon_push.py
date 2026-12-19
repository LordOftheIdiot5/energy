"""CE20: push EEX EU ETS primary-auction results to the Market Data Worker (/import/carbon/push).

EEX publishes every primary-auction result as a free workbook: the current year at public.eex-group.com and earlier
years in a 2012-2025 archive zip. This script reads the auction rows (contract, status, clearing price, volume, ...)
and posts them in the signed batch format of the existing carbon import (SHA-256 of the exact bytes, at most 200
rows). The Worker stores every row as a revision of that workbook and approves only rows that pass its strict
automatic check (EUA contract T3PA, successful, sane price); other rows wait for manual review.

Usage: python scripts/eex_carbon_push.py [from YYYY-MM-DD] [to YYYY-MM-DD]   (default: the last 14 days)
Env: EIA_INGEST_TOKEN (the shared push token); MARKET_API (default https://market-api.nordl.dev).
"""
import datetime as dt
import hashlib
import io
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
import zipfile

import openpyxl

CURRENT = "https://public.eex-group.com/eex/eua-auction-report/emission-spot-primary-market-auction-report-{y}-data.xlsx"
ARCHIVE = ("https://www.eex.com/fileadmin/EEX/Downloads/Markets/Environmentals/EUA_Emission_Spot_Primary_Market_Auction_Report/"
           "Archive_Reports/emission-spot-primary-market-auction-report-2012-2025-data.zip")
CONTRACTS = {"T2PA", "T3PA", "EAA2", "EAA3"}
STATUSES = {"successful", "cancelled"}
UA = "Nordl-Market-Data/3.1 (+https://market-api.nordl.dev)"
MAX_ROWS, MAX_BYTES = 200, 131072


def fetch(url, tries=3):
    for attempt in range(1, tries + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == tries:
                raise
        time.sleep(30 * attempt)


def workbooks(years, fetcher=fetch):
    """Yield (year, bytes, source name): the current-year file, else the year's file from the archive zip."""
    archive = None
    for y in years:
        try:
            yield y, fetcher(CURRENT.format(y=y)), CURRENT.format(y=y).rsplit("/", 1)[1]
            continue
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
        if archive is None:
            archive = zipfile.ZipFile(io.BytesIO(fetcher(ARCHIVE)))
        names = [n for n in archive.namelist() if n.endswith(f"-{y}-data.xlsx")]
        if len(names) != 1:
            raise SystemExit(f"No EEX auction workbook for {y}")
        yield y, archive.read(names[0]), names[0].rsplit("/", 1)[1]


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


def _date(v):
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, str):
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d.%m.%Y"):
            try:
                return dt.datetime.strptime(v.strip(), fmt).date().isoformat()
            except ValueError:
                pass
    raise ValueError(f"Unreadable EEX date: {v!r}")


def parse(raw, source):
    """Auction rows of one workbook, in the carbon batch format. Fails closed on a missing header or duplicate ids."""
    sha = hashlib.sha256(raw).hexdigest()
    ws = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True).worksheets[0]
    header, rows, seen = None, [], set()
    for n, r in enumerate(ws.iter_rows(values_only=True), start=1):
        if header is None:
            if r and "Date" in r and "Auction Price €/tCO2" in r:
                header = {str(c).strip(): i for i, c in enumerate(r) if c is not None}
            continue
        get = lambda k: r[header[k]] if k in header and header[k] < len(r) else None
        if get("Date") in (None, ""):
            continue
        contract = str(get("Contract") or "").strip()
        status = str(get("Status") or "").strip().lower()
        if contract not in CONTRACTS or status not in STATUSES:
            continue
        date, auction = _date(get("Date")), str(get("Auction Name") or "").strip()
        t = get("Time")
        volume = _num(get("Auction Volume tCO2"))
        rid = f"{date}|{contract}|{auction}"
        if rid in seen:
            raise ValueError(f"Duplicate EEX auction {rid} in {source}")
        seen.add(rid)
        rows.append({"id": rid, "sha256": sha, "date": date, "auction": auction, "contract": contract,
                     "time_raw": t.isoformat() if isinstance(t, (dt.datetime, dt.time)) else str(t or ""), "status": status,
                     "price": _num(get("Auction Price €/tCO2")), "volume": int(round(volume)) if volume is not None else None,
                     "revenue": _num(get("Total Revenue €")), "bids": _num(get("Total Amount of Bids")),
                     "cover_ratio": _num(get("Cover Ratio")), "source": source, "row": n})
    if header is None:
        raise ValueError(f"EEX header not found in {source}")
    return rows


def batches(rows):
    """Signed batches: (bytes, sha256) with at most 200 rows and 128 KiB each."""
    out, i = [], 0
    while i < len(rows):
        n = min(MAX_ROWS, len(rows) - i)
        while True:
            raw = json.dumps(rows[i:i + n], ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
            if len(raw) <= MAX_BYTES or n == 1:
                break
            n //= 2
        out.append((raw, hashlib.sha256(raw).hexdigest()))
        i += n
    return out


def post(api, token, raw, sha):
    req = urllib.request.Request(api + "/import/carbon/push", data=raw, method="POST", headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json", "X-Batch-Kind": "auctions", "X-Batch-SHA256": sha,
        "User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Worker HTTP {e.code}: {e.read()[:200].decode('utf-8', 'replace')}")


def main():
    token = os.environ.get("EIA_INGEST_TOKEN")
    if not token:
        raise SystemExit("EIA_INGEST_TOKEN is required")
    api = os.environ.get("MARKET_API", "https://market-api.nordl.dev")
    today = dt.date.today()
    start = dt.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else today - dt.timedelta(days=14)
    end = dt.date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else today
    if start > end or end > today:
        raise SystemExit("Invalid range")
    total = approved = 0
    for year, raw, source in workbooks(range(start.year, end.year + 1)):
        rows = [r for r in parse(raw, source) if start.isoformat() <= r["date"] <= end.isoformat()]
        for body, sha in batches(rows):
            out = post(api, token, body, sha)
            total += out.get("count", 0)
            approved += out.get("approved", 0)
            print(f"{year} {source} {out.get('status')} rows={out.get('count')} approved={out.get('approved', '-')}")
    print(f"done: {total} rows sent, {approved} approved in this run")


if __name__ == "__main__":
    main()
