"""Read-only v2 projection of existing Fingrid revision archives; no I/O."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
from fingrid_profile import NAMES, KINDS, validate_expanded

STEP = timedelta(minutes=3)
LICENCE = "https://creativecommons.org/licenses/by/4.0/"
FIELDS = {"id", "datasetId", "name", "unit", "time", "endTime", "value"}


def utc(value):
    t = datetime.fromisoformat(value)
    if t.utcoffset() != timedelta(0):
        raise ValueError("UTC required")
    return t


def revision(row):
    return hashlib.sha256(json.dumps(row, sort_keys=True, allow_nan=False).encode()).hexdigest()


def project(archives, *, interval_end, known_at):
    """Use only revisions known at cutoff, with a fixed common interval.

    The caller supplies reviewed archive documents and an explicit UTC cutoff.
    This does not establish raw-provider provenance, storage or access rights.
    """
    end, cutoff = utc(interval_end), utc(known_at)
    if end > cutoff or end.timestamp() % 180:
        raise ValueError("Uncompleted or unaligned interval")
    start = end - STEP * 480
    selected, seen = {}, {}
    for doc in archives:
        month = doc.get("month", "")
        if (doc.get("schema_version") != 1 or doc.get("provider") != "fingrid"
                or doc.get("license") != LICENCE or doc.get("attribution") != "Fingrid / data.fingrid.fi"
                or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month) or not isinstance(doc.get("rows"), list)):
            raise ValueError("Invalid archive envelope")
        for r in doc["rows"]:
            if set(r) != FIELDS | {"revision", "firstRetrievedAt"}:
                raise ValueError("Invalid revision fields")
            raw = {k: r[k] for k in FIELDS}
            a, z, known = utc(r["time"]), utc(r["endTime"]), utc(r["firstRetrievedAt"])
            if a.strftime("%Y-%m") != month or known < z or revision(raw) != r["revision"]:
                raise ValueError("Archive identity, vintage or hash mismatch")
            i = r["datasetId"]
            validate_expanded([raw], i, a, z)
            digest = r["revision"]
            if digest in seen and seen[digest] != known:
                raise ValueError("Conflicting first retrieval")
            seen[digest] = known
            if not start <= a < end or known > cutoff:
                continue
            key = (i, a)
            by_time = selected.setdefault(key, {})
            if known in by_time and by_time[known]["revision"] != digest:
                raise ValueError("Ambiguous revision vintage")
            by_time[known] = r
    feeds = []
    age = (cutoff - end).total_seconds()
    for i, name in NAMES.items():
        def point(a):
            versions = selected.get((i, a), {})
            r = versions[max(versions)] if versions else None
            return {"time": a.isoformat(), "value": r["value"] if r else None,
                    "revision": r["revision"] if r else None,
                    "knownAt": r["firstRetrievedAt"] if r else None}
        points = [point(start + STEP * n) for n in range(480)]
        latest = points[-1]
        status = "missing" if latest["value"] is None else "recent" if age <= 600 else "delayed" if age <= 4500 else "stale"
        feeds.append({"datasetId": i, "name": name, "kind": KINDS[i], "unit": "MW",
                      "scope": "FIN-NOR" if i == 187 else "FIN", "source": f"https://data.fingrid.fi/en/datasets/{i}",
                      "status": status, "value": latest["value"] if status in ("recent", "delayed") else None,
                      "revision": latest["revision"], "knownAt": latest["knownAt"],
                      "coverage": sum(p["value"] is not None for p in points), "expected": 480, "points": points})
    return {"schema_version": 2, "provider": "fingrid", "license": LICENCE,
            "attribution": "Fingrid / data.fingrid.fi", "intervalEnd": end.isoformat(),
            "knownAt": cutoff.isoformat(), "feeds": feeds, "publicAuthorized": False,
            "aggregateAuthorized": False}
