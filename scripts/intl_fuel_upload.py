"""Operator upload of one international fuel source file to the Market Data Worker (F04).

1. Normalize with the existing offline parsers (france_fuel / eu_oil_bulletin).
2. Store the raw file in the private archive bucket (scripts/r2_fuel_archive.cjs, create-only, byte readback);
   the Worker refuses batches whose raw file is not archived with a matching sha256.
3. POST bounded batches (scripts/intl_fuel_batches.py, 100 rows) to /import/fuel with FUEL_INGEST_TOKEN.
   Credit only matching acknowledgements. Stop on any error for operator reconciliation.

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
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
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
            _report(source, "fetch", "invalid_link", stop=True)
        url = urllib.parse.urljoin(EU_PAGE, links[0].replace("&amp;", "&"))
    with opener(urllib.request.Request(url, headers=UA), timeout=180) as r:
        raw = r.read(64 * 1024 * 1024 + 1)
    if not raw or len(raw) > 64 * 1024 * 1024:
        _report(source, "fetch", "invalid_size", stop=True)
    retrieved = datetime.now(timezone.utc).replace(microsecond=0)
    dest.mkdir(parents=True, exist_ok=True)
    path = dest / (source + (".zip" if source == "FR-GOV" else ".xlsx"))
    path.write_bytes(raw)
    return path, retrieved


def _unique_fields(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate receipt field")
    return result


def _receipt(raw):
    if len(raw) > 4096:
        return None
    try:
        doc = json.loads(raw, object_pairs_hook=_unique_fields)
    except (ValueError, RecursionError):
        return None
    return doc if isinstance(doc, dict) else None


def _request(req, opener, timeout):
    try:
        with opener(req, timeout=timeout) as response:
            return response.status, _receipt(response.read(4097)) if response.status == 200 else None
    except urllib.error.HTTPError as exc:
        exc.close()
        return exc.code, None


def _report(source, stage, status, *, stop=False, **counts):
    # Stage and status are local constants or validated HTTP codes. Never echo a response.
    message = json.dumps(dict(source=source, stage=stage, status=status, **counts))
    if stop:
        raise SystemExit(message) from None
    print(message, flush=True)


def _failure(status):
    if type(status) is int and 400 <= status <= 599:
        return status
    return "invalid_receipt"


def archive_via_worker(source, raw, token, opener=urllib.request.urlopen):
    req = urllib.request.Request(ENDPOINT + "/archive?source=" + source, data=raw, method="POST", headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/octet-stream", **UA})
    return _request(req, opener, 300)


def normalize(source, path, retrieved_at):
    if source == "FR-GOV":
        return france_fuel.normalize(path.read_bytes(), price_scale=1, retrieved_at=retrieved_at)
    import eu_oil_bulletin
    data = eu_oil_bulletin.normalize(path)
    # The Worker stores integer micro-units and rejects finer prices; round to exactly that precision.
    for r in data["observations"]:
        r["price"] = round(r["price"], 6)
    return data


def post(batch, token, opener=urllib.request.urlopen):
    body = json.dumps(batch, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": "nordl-energy-fuel-upload"})
    return _request(req, opener, 60)


class UploadParser(argparse.ArgumentParser):
    def error(self, message):
        # argparse normally echoes an invalid argument, which may contain a path.
        _report("unknown", "plan", "invalid_arguments", stop=True)


def main():
    ap = UploadParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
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
    if a.start < 0:
        _report(a.source, "plan", "invalid_offset", stop=True)
    try:
        run(a)
    except Exception:
        # Transport and parser exceptions can contain source data or local paths.
        _report(a.source, "prepare", "failed", stop=True)


def run(a):
    if a.fetch:
        a.file, retrieved = fetch(a.source, a.fetch)
        _report(a.source, "fetch", "received", bytes=a.file.stat().st_size)
    elif a.file and a.retrieved_at:
        retrieved = datetime.fromisoformat(a.retrieved_at)
    else:
        _report(a.source, "plan", "missing_input", stop=True)
    if retrieved.tzinfo is None or retrieved.utcoffset().total_seconds() != 0:
        _report(a.source, "plan", "invalid_time", stop=True)
    stamp = retrieved.astimezone(timezone.utc).isoformat()
    raw = a.file.read_bytes()
    data = normalize(a.source, a.file, retrieved)
    if a.since:
        if a.source != "EU-WOB":
            _report(a.source, "plan", "invalid_filter", stop=True)
        data["observations"] = [r for r in data["observations"] if r["date"] >= a.since]
        if not data["observations"]:
            if a.start:
                _report(a.source, "plan", "invalid_offset", stop=True)
            _report(a.source, "done", "empty", batches=0, accepted=0)
            return
    plan = list(batches(a.source, data, raw, stamp))
    if a.start >= len(plan):
        _report(a.source, "plan", "invalid_offset", stop=True, batches=len(plan))
    rows = sum(len(b["observations"]) for b in plan)
    _report(a.source, "plan", "ready", batches=len(plan), observations=rows,
            stations=len(data.get("stations", [])), skipped=a.start)
    if a.plan:
        return
    token = os.environ.get("FUEL_INGEST_TOKEN", "")
    if len(token) < 32:
        _report(a.source, "prepare", "missing_credentials", stop=True)
    try:
        if a.archive == "worker":
            status, reply = archive_via_worker(a.source, raw, token)
        else:
            r2 = subprocess.run(["node", str(HERE / "r2_fuel_archive.cjs"), a.source, str(a.file)],
                                capture_output=True, text=True)
            line = r2.stdout.strip().splitlines()[-1] if r2.stdout.strip() else ""
            status = 200 if r2.returncode == 0 else None
            reply = _receipt(line[3:]) if line.startswith("R2 ") else None
    except Exception:
        _report(a.source, "archive", "failed", stop=True)
    if (status != 200 or not isinstance(reply, dict) or reply.get("sha256") != plan[0]["sha256"]
            or type(reply.get("bytes")) is not int or reply["bytes"] != len(raw)
            or reply.get("status") not in ("created", "already_present")):
        _report(a.source, "archive", _failure(status), stop=True)
    _report(a.source, "archive", "verified", bytes=len(raw))
    accepted = 0
    for i in range(a.start, len(plan)):
        batch = plan[i]
        size = len(batch["observations"])
        try:
            status, reply = post(batch, token)
        except Exception:
            _report(a.source, "batch", "failed", stop=True, index=i, expected=size, accepted=accepted)
        if (status != 200 or not isinstance(reply, dict) or reply.get("sha256") != batch["sha256"]
                or type(reply.get("accepted")) is not int or reply["accepted"] != size):
            _report(a.source, "batch", _failure(status), stop=True, index=i, expected=size, accepted=accepted)
        accepted += size
        if i % 200 == 0 or i == len(plan) - 1:
            _report(a.source, "batch", "verified", index=i, accepted=accepted)
    _report(a.source, "done", "verified", batches=len(plan) - a.start, accepted=accepted)


if __name__ == "__main__":
    main()
