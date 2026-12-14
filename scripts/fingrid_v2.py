"""C09a: build the eight-feed Fingrid projection (fingrid-v2) from the monthly archive.

Reads data/observations/fingrid/<previous month>.json and <current month>.json, picks the
newest completed 3-minute slot that the archive actually holds at the cutoff, and runs
fingrid_projection.project(). No network, no credentials, nothing written under data/.

Not published: the output is written only to --out (a temporary path in the hourly run)
and keeps publicAuthorized false. Publishing needs the owner's public-display OK
(nordl-platform docs/C09-FINGRID-PROJECTION-PLAN.md, gate 3).
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import argparse
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fingrid_projection import project, utc  # noqa: E402

STEP = 180


def months(cutoff):
    """Previous and current UTC month of the cutoff (the 480-slot window is 24 h)."""
    first = cutoff.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    prev = (first - timedelta(days=1)).strftime("%Y-%m")
    return [prev, cutoff.strftime("%Y-%m")]


def load(directory, cutoff):
    root = Path(directory) / "observations" / "fingrid"
    docs = []
    for month in months(cutoff):
        p = root / (month + ".json")
        if p.exists():
            docs.append(json.loads(p.read_text(encoding="utf-8")))
    return docs


def interval_end(docs, cutoff):
    """Newest slot end held in the archive and known at the cutoff; never past the cutoff."""
    limit = datetime.fromtimestamp(int(cutoff.timestamp()) // STEP * STEP, tz=timezone.utc)
    best = None
    for doc in docs:
        for r in doc.get("rows", []):
            z, known = utc(r["endTime"]), utc(r["firstRetrievedAt"])
            if known <= cutoff and z <= limit and (best is None or z > best):
                best = z
    if best is None:
        raise ValueError("No Fingrid observations known at cutoff")
    return best


def build(directory, known_at):
    cutoff = utc(known_at)
    docs = load(directory, cutoff)
    end = interval_end(docs, cutoff)
    return project(docs, interval_end=end.isoformat(), known_at=cutoff.isoformat())


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--data", default=str(Path(__file__).resolve().parents[1] / "data"))
    p.add_argument("--out", required=True)
    p.add_argument("--known-at")
    a = p.parse_args(argv)
    out = Path(a.out).resolve()
    data = Path(a.data).resolve()
    if out.is_relative_to(data):
        raise SystemExit("fingrid-v2 is not published yet; write it outside data/")
    known = a.known_at or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    doc = build(data, known)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print("fingrid-v2 (not published): intervalEnd", doc["intervalEnd"], "knownAt", doc["knownAt"], "bytes", out.stat().st_size)
    for f in doc["feeds"]:
        print(" ", f["datasetId"], f["status"], f["value"], f"{f['coverage']}/{f['expected']}")
    return doc


if __name__ == "__main__":
    main()
