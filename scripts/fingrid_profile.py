"""Fingrid source contract. No I/O, credentials, scheduling or audience grants."""
from datetime import datetime, timedelta, timezone
import math

CORE = {192: "Electricity production", 193: "Electricity consumption", 181: "Wind power production", 191: "Hydro power production"}
EXTRA = {188: "Nuclear power production", 194: "Net import/export of electricity", 187: "Finland-Norway transmission", 183: "Activated peak load power"}
NAMES = {**CORE, **EXTRA}
KINDS = {i: "measured" for i in NAMES}
KINDS[193] = "operator_calculated"


def dataset_ids(profile):
    if profile == "core":
        return tuple(CORE)
    if profile == "expanded":
        return tuple(NAMES)
    if profile == "extra":
        return tuple(EXTRA)
    raise ValueError("Unknown Fingrid profile")


def validate_expanded(rows, dataset, start, end):
    """Validate normalized rows for one bounded request; never fill gaps."""
    if dataset not in NAMES or start.utcoffset() != timedelta(0) or end.utcoffset() != timedelta(0) or not start < end:
        raise ValueError("Invalid Fingrid request scope")
    unique = {}
    for row in rows:
        if row.get("datasetId") != dataset or row.get("id") != str(dataset) or row.get("name") != NAMES[dataset] or row.get("unit") != "MW":
            raise ValueError("Fingrid identity mismatch")
        a = datetime.fromisoformat(row["time"])
        z = datetime.fromisoformat(row["endTime"])
        v = row["value"]
        if a.utcoffset() != timedelta(0) or z.utcoffset() != timedelta(0) or a.timestamp() % 180 or z-a != timedelta(seconds=180) or a < start or z > end:
            raise ValueError("Invalid Fingrid interval")
        if type(v) not in (int, float) or not math.isfinite(v) or (dataset not in (187, 194) and v < 0):
            raise ValueError("Invalid Fingrid value")
        if a in unique and unique[a]["value"] != v:
            raise ValueError("Conflicting Fingrid duplicate")
        unique[a] = row
    return [unique[a] for a in sorted(unique)]
