"""Shared economic reference data and forward point-weather archive."""
import json,math
from datetime import datetime,date
from pathlib import Path
from hydro_extended import write_json
URL="https://stocks.nordl.dev/data/economic-feeds.json"
KEYS={"eia:RBRTE","eia:RWTC"}
def refresh(directory,get_json):
    import os,tempfile
    from nordl_market_export import export,client
    from nordl_eia_reference import build
    from nordl_eia_policy import project
    p=Path(directory)/"economic-reference-v1.json"
    token=os.environ.get("ENERGY_READ_TOKEN")
    if not token:raise ValueError("Missing Energy read credential; last-good retained")
    candidate=project(build(export(client(token)),date.today()))
    if p.exists():
        old=json.loads(p.read_text(encoding="utf-8"))
        new={r["key"]:r for r in candidate["series"]}
        for r in old["series"]:
            if r["key"] not in new:raise ValueError("Missing retained series")
            if not {x["date"] for x in r["history"]}<={x["date"] for x in new[r["key"]]["history"]}:raise ValueError("Historical coverage loss")
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=p.parent,delete=False) as f:
        tmp=Path(f.name)
        json.dump(candidate,f,allow_nan=False,separators=(",",":"))
    try:os.replace(tmp,p)
    finally:tmp.unlink(missing_ok=True)
def archive_weather(directory,payload):
    p=Path(directory)/"weather-vintages-v1.json"
    old=json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"schema_version":1,"source":"MET Norway; retrieved point forecasts, not original issue-time archive","rows":[]}
    day=payload["generated"][:10]
    if any(r["day"]==day for r in old["rows"]): return
    points={z:{k:v for k,v in row.items() if k in ("place","forecastStart","forecastEnd","precipCoverageHours","precipMm","coldPrecipMm","positiveDegreeHours","tempNow","windNow","sourceUpdatedAt","retrievedAt")} for z,row in payload["weather"].items() if isinstance(row,dict) and not row.get("stale") and row.get("forecastStart")}
    if points:
        old["rows"].append({"day":day,"retrieved_at":payload["generated"],"points":points})
        write_json(p,old)
