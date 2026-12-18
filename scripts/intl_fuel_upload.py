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
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import eu_oil_bulletin  # noqa: E402
import france_fuel  # noqa: E402
from intl_fuel_batches import batches  # noqa: E402

ENDPOINT = "https://market-api.nordl.dev/import/fuel"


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
    ap.add_argument("file", type=Path)
    ap.add_argument("--retrieved-at", required=True, help="UTC download time, e.g. 2026-12-18T21:55:00+00:00")
    ap.add_argument("--start", type=int, default=0, help="first batch index (resume)")
    ap.add_argument("--plan", action="store_true", help="parse and count only; no R2, no network")
    a = ap.parse_args()
    retrieved = datetime.fromisoformat(a.retrieved_at)
    if retrieved.tzinfo is None or retrieved.utcoffset().total_seconds() != 0:
        raise SystemExit("--retrieved-at must be UTC")
    stamp = retrieved.astimezone(timezone.utc).isoformat()
    raw = a.file.read_bytes()
    data = normalize(a.source, a.file, retrieved)
    plan = list(batches(a.source, data, raw, stamp))
    rows = sum(len(b["observations"]) for b in plan)
    print("PLAN " + json.dumps({"source": a.source, "batches": len(plan), "observations": rows,
                                "stations": len(data.get("stations", [])), "sha256": plan[0]["sha256"]}), flush=True)
    if a.plan:
        return
    token = os.environ.get("FUEL_INGEST_TOKEN", "")
    if len(token) < 32:
        raise SystemExit("FUEL_INGEST_TOKEN missing")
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
