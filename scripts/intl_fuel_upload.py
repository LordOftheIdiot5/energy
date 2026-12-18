"""Operator upload of one international fuel source file to the Market Data Worker (F04).

1. Normalize with the existing offline parsers (france_fuel / eu_oil_bulletin).
2. Store the raw file in the private archive bucket (scripts/r2_fuel_archive.cjs, create-only, byte readback);
   the Worker refuses batches whose raw file is not archived with a matching sha256.
3. POST bounded batches (scripts/intl_fuel_batches.py, 100 rows) to /import/fuel with FUEL_INGEST_TOKEN.
   Rows are INSERT OR IGNORE server-side, so a rerun is safe; any non-200 stops the run (use --start to resume).

Usage:
  FUEL_INGEST_TOKEN=... python scripts/intl_fuel_upload.py FR-GOV <instantane.zip> --retrieved-at 2026-12-18T21:55:00+00:00
  FUEL_INGEST_TOKEN=... python scripts/intl_fuel_upload.py EU-WOB <history.xlsx>   --retrieved-at 2026-12-18T22:20:00+00:00
"""
import argparse
import json
import re
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import eu_oil_bulletin  # noqa: E402
import france_fuel  # noqa: E402
from intl_fuel_batches import batches  # noqa: E402

ENDPOINT = "https://market-api.nordl.dev/import/fuel"
FR_URL = "https://donnees.roulez-eco.fr/opendata/instantane"
EU_PAGE = "https://energy.ec.europa.eu/data-and-analysis/weekly-oil-bulletin_en"
UA = {"User-Agent": "nordl-energy-fuel-collector"}


def fetch(source, dest, opener=urllib.request.urlopen):
    """Download the current source file; returns (path, retrieved_at UTC)."""
    url = FR_URL
    if source == "EU-WOB":
        with opener(urllib.request.Request(EU_PAGE, headers=UA), timeout=60) as r:
            page = r.read().decode("utf-8", "replace")
        links = re.findall(r'href="([^"]+Prices_History[^"]*\.xlsx)"', page)
        if len(set(links)) != 1:
            raise SystemExit("EU history link not found exactly once")
        url = urllib.parse.urljoin(EU_PAGE, links[0].replace("&amp;", "&"))
    with opener(urllib.request.Request(url, headers=UA), timeout=180) as r:
        raw = r.read(64 * 1024 * 1024 + 1)
    if not raw or len(raw) > 64 * 1024 * 1024:
        raise SystemExit("download size")
    retrieved = datetime.now(timezone.utc).replace(microsecond=0)
    dest.mkdir(parents=True, exist_ok=True)
    path = dest / (source + (".zip" if source == "FR-GOV" else ".xlsx"))
    path.write_bytes(raw)
    return path, retrieved


def archive_via_worker(source, raw, token, opener=urllib.request.urlopen):
    req = urllib.request.Request(ENDPOINT + "/archive?source=" + source, data=raw, method="POST", headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/octet-stream", **UA})
    try:
        with opener(req, timeout=300) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:200].decode("utf-8", "replace")


def normalize(source, path, retrieved_at):
    if source == "FR-GOV":
        return france_fuel.normalize(path.read_bytes(), price_scale=1, retrieved_at=retrieved_at)
    data = eu_oil_bulletin.normalize(path)
    # The Worker stores integer micro-units and rejects finer prices; round to exactly that precision.
    for r in data["observations"]:
        r["price"] = round(r["price"], 6)
    return data


def post(batch, token, opener=urllib.request.urlopen):
    body = json.dumps(batch, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": "nordl-energy-fuel-upload"})
    try:
        with opener(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:200].decode("utf-8", "replace")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", choices=("FR-GOV", "EU-WOB"))
    ap.add_argument("file", type=Path, nargs="?", help="downloaded source file (omit with --fetch)")
    ap.add_argument("--retrieved-at", help="UTC download time, e.g. 2026-12-18T21:55:00+00:00")
    ap.add_argument("--fetch", type=Path, metavar="DIR", help="download the current source file into DIR")
    ap.add_argument("--archive", choices=("worker", "r2"), default="worker",
                    help="store the raw file via the Worker route (default) or directly with the local wrangler login")
    ap.add_argument("--since", help="EU-WOB only: send observations on or after this date (YYYY-MM-DD)")
    ap.add_argument("--start", type=int, default=0, help="first batch index (resume)")
    ap.add_argument("--plan", action="store_true", help="parse and count only; no R2, no network")
    a = ap.parse_args()
    if a.fetch:
        a.file, retrieved = fetch(a.source, a.fetch)
        print("FETCH " + json.dumps({"source": a.source, "bytes": a.file.stat().st_size, "retrievedAt": retrieved.isoformat()}), flush=True)
    elif a.file and a.retrieved_at:
        retrieved = datetime.fromisoformat(a.retrieved_at)
    else:
        raise SystemExit("give a file with --retrieved-at, or --fetch DIR")
    if retrieved.tzinfo is None or retrieved.utcoffset().total_seconds() != 0:
        raise SystemExit("--retrieved-at must be UTC")
    stamp = retrieved.astimezone(timezone.utc).isoformat()
    raw = a.file.read_bytes()
    data = normalize(a.source, a.file, retrieved)
    if a.since:
        if a.source != "EU-WOB":
            raise SystemExit("--since is for EU-WOB")
        data["observations"] = [r for r in data["observations"] if r["date"] >= a.since]
        if not data["observations"]:
            print("DONE " + json.dumps({"source": a.source, "batches": 0, "accepted": 0, "note": "nothing on or after " + a.since}))
            return
    plan = list(batches(a.source, data, raw, stamp))
    rows = sum(len(b["observations"]) for b in plan)
    print("PLAN " + json.dumps({"source": a.source, "batches": len(plan), "observations": rows,
                                "stations": len(data.get("stations", [])), "sha256": plan[0]["sha256"]}), flush=True)
    if a.plan:
        return
    token = os.environ.get("FUEL_INGEST_TOKEN", "")
    if len(token) < 32:
        raise SystemExit("FUEL_INGEST_TOKEN missing")
    if a.archive == "worker":
        status, reply = archive_via_worker(a.source, raw, token)
        if status != 200 or reply.get("sha256") != plan[0]["sha256"]:
            raise SystemExit("archive via Worker failed: HTTP %s %s" % (status, reply))
        print("R2 " + json.dumps(reply), flush=True)
    else:
        r2 = subprocess.run(["node", str(HERE / "r2_fuel_archive.cjs"), a.source, str(a.file)], capture_output=True, text=True)
        if r2.returncode != 0:
            raise SystemExit("R2 archive step failed: " + r2.stderr.strip()[-300:])
        print(r2.stdout.strip().splitlines()[-1], flush=True)
    accepted, started = 0, time.time()
    for i in range(a.start, len(plan)):
        status, reply = post(plan[i], token)
        if status != 200:
            raise SystemExit("batch %d stopped: HTTP %s %s (resume with --start %d)" % (i, status, reply, i))
        accepted += reply.get("accepted", 0)
        if i % 200 == 0 or i == len(plan) - 1:
            print("BATCH %d/%d accepted=%d %.0fs" % (i + 1, len(plan), accepted, time.time() - started), flush=True)
    print("DONE " + json.dumps({"source": a.source, "batches": len(plan) - a.start, "accepted": accepted}), flush=True)


if __name__ == "__main__":
    main()
