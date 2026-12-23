"""Counts and reported capacity per stage from the UK Renewable Energy Planning Database (REPD).

The register is 4.7 MB, so the Energy projects page reads this small summary, written at build time from the
register that build_public_site.py has already validated. Records without a capacity are counted, never guessed.
"""
import math

STAGES = (
    ("Under construction", {"under construction"}),
    ("Operating", {"operational"}),
    ("Approved, not started", {"planning permission granted", "appeal granted", "secretary of state - granted",
                               "no application required"}),
    ("Waiting for a decision", {"planning application submitted", "appeal lodged"}),
)


def summary(doc):
    rows = doc["rows"]
    stages = []
    for label, statuses in STAGES:
        picked = [r for r in rows if str(r.get("status")).strip().lower() in statuses]
        mw = [r["reported_mw"] for r in picked
              if type(r.get("reported_mw")) in (int, float) and math.isfinite(r["reported_mw"]) and r["reported_mw"] >= 0]
        stages.append({"label": label, "records": len(picked), "withCapacity": len(mw), "reportedMw": round(sum(mw), 1)})
    if not all(s["records"] for s in stages):
        raise ValueError("REPD stage missing: the status names may have changed")
    return {"schemaVersion": 1, "release": doc["release"], "published": doc["published"], "source": doc["source"],
            "license": doc["license"], "attribution": doc["attribution"], "caveat": doc["caveat"],
            "records": len(rows), "stages": stages}
