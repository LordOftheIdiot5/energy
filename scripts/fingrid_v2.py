"""C09a: build the eight-feed Fingrid projection (fingrid-v2) from the monthly archive.

Reads data/observations/fingrid/<previous month>.json and <current month>.json, picks the
newest completed 3-minute slot that the archive actually holds at the cutoff, and runs
fingrid_projection.project(). No network, no credentials, nothing written under data/.

Published (owner OK 2026-12-14, C09 gate 3) only through publish(), which build_public_site.py
calls for each site build. Nothing is ever written under data/ or committed. The CLI builds an
unpublished copy (publicAuthorized false) for checks.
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


NOTES = {
    "183": "Activated peak-load power. Fingrid: includes peak-load reserve activations and trial runs during the winter period.",
    "187": "Fingrid: positive = transmission from Finland to Norway; negative = from Norway to Finland.",
    "193": "Operator-calculated by Fingrid, not a direct measurement.",
    "194": "Fingrid's dataset page does not state the sign. Checked on 2026-12-14: values track production minus "
           "consumption (within about 40 MW), so negative values correspond to net import into Finland.",
}


def publish(directory, out, known_at=None):
    """Owner public-display OK, 2026-12-14 (C09 gate 3): write the public copy into the site build only.

    Never written under data/. A projection that cannot be built is skipped (Live falls back to v1).
    """
    known = known_at or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    try:
        doc = build(directory, known)
    except (ValueError, KeyError, OSError) as e:
        print("fingrid-v2: not published this build:", type(e).__name__, e)
        return None
    doc = {**doc, "publicAuthorized": True, "notes": NOTES,
           "authorization": "Owner public-display OK 2026-12-14 (nordl-platform C09 gate 3)"}
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print("fingrid-v2 published to site build: intervalEnd", doc["intervalEnd"], "bytes", out.stat().st_size)
    return doc


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--data", default=str(Path(__file__).resolve().parents[1] / "data"))
    p.add_argument("--out", required=True)
    p.add_argument("--known-at")
    a = p.parse_args(argv)
    out = Path(a.out).resolve()
    data = Path(a.data).resolve()
    if out.is_relative_to(data):
        raise SystemExit("fingrid-v2 is never written under data/; the site build publishes it")
    known = a.known_at or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    doc = build(data, known)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print("fingrid-v2 (check copy): intervalEnd", doc["intervalEnd"], "knownAt", doc["knownAt"], "bytes", out.stat().st_size)
    for f in doc["feeds"]:
        print(" ", f["datasetId"], f["status"], f["value"], f"{f['coverage']}/{f['expected']}")
    return doc


if __name__ == "__main__":
    main()
