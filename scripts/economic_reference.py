"""Shared economic reference data and forward point-weather archive."""
import json,math
from datetime import datetime,date
from pathlib import Path
from hydro_extended import write_json
URL="https://stocks.nordl.dev/data/economic-feeds.json"
KEYS={"eia:RBRTE","eia:RWTC"}
def refresh(directory,get_json,previous_fuel=None):
    import os,tempfile
    from nordl_market_export import export,client
    from nordl_eia_reference import build
    from nordl_eia_policy import project
    p=Path(directory)/"economic-reference-v1.json"
    token=os.environ.get("ENERGY_READ_TOKEN")
    if not token:raise ValueError("Missing Energy read credential; last-good retained")
    from fuel_economics import calculate_fuel
    observed=dict((previous_fuel or {}).get('observedRetail',{}))
    try:
        retail=export(client(token),["SSB-FUEL-PETROL95","SSB-FUEL-DIESEL"])
        for series,kind in (("SSB-FUEL-PETROL95","petrol"),("SSB-FUEL-DIESEL","diesel")):
            history=[{"month":r["observation_date"][:7].replace("-","M"),"value":r["value"]} for r in reversed(retail["history"][series]) if r["value"]>0]
            if history:
                old=observed.get(kind,{})
                merged={r["month"]:r for r in old.get("history",[]) if isinstance(r,dict)}
                if old.get("month") and old.get("value") is not None:merged[old["month"]]={"month":old["month"],"value":old["value"]}
                merged.update({r["month"]:r for r in history})
                history=[merged[m] for m in sorted(merged)][-120:]
                observed[kind]={**history[-1],"history":history}
    except Exception as exc:
        print("SSB fuel comparison unavailable:",type(exc).__name__,"; retaining last-good SSB anchors")
        for row in (previous_fuel or {}).get("fuels",[]):
            if row.get("key") in ("petrol","diesel") and row.get("observedNok") is not None and row.get("observedMonth"):
                observed.setdefault(row["key"],{"value":row["observedNok"],"month":row["observedMonth"]})
    try:
        d=export(client(token))
        candidate=project(build(d,date.today()))
        if p.exists():
            old=json.loads(p.read_text(encoding="utf-8"))
            new={r["key"]:r for r in candidate["series"]}
            for r in old["series"]:
                if r["key"] not in new:raise ValueError("Missing retained series")
                if not {x["date"] for x in r["history"]}<={x["date"] for x in new[r["key"]]["history"]}:raise ValueError("Historical coverage loss")
        try:
            fx_export=export(client(token),["FX-EUR-USD"])
            history={r["date"]:r for r in (old.get("eurUsd",{}).get("history",[]) if p.exists() else [])}
            history.update({r["observation_date"]:{"date":r["observation_date"],"value":r["value"]} for r in fx_export["history"]["FX-EUR-USD"]})
            candidate["eurUsd"]={"source":"ECB via Nordl Market Data","history":[history[k] for k in sorted(history)]}
        except Exception:
            if p.exists() and old.get("eurUsd"):candidate["eurUsd"]=old["eurUsd"]
        candidate=project(candidate)
        with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=p.parent,delete=False) as f:
            tmp=Path(f.name)
            json.dump(candidate,f,allow_nan=False,separators=(",",":"))
        try:os.replace(tmp,p)
        finally:tmp.unlink(missing_ok=True)
        fx=d['history'].get('FX-USD-NOK',[])
        fuel=calculate_fuel(d['history'],fx,observed)
    except Exception as exc:
        print('Benchmark refresh unavailable:',type(exc).__name__,'; retaining last-good model')
        fuel=dict(previous_fuel or {})
    fuel['observedRetail']=observed
    if observed:fuel['observedRetailSource']='SSB table 09654 via Nordl Market Data'
    return {'fuel':fuel}
def archive_weather(directory,payload):
    p=Path(directory)/"weather-vintages-v1.json"
    old=json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"schema_version":1,"source":"MET Norway; retrieved point forecasts, not original issue-time archive","rows":[]}
    day=payload["generated"][:10]
    if any(r["day"]==day for r in old["rows"]): return
    points={z:{k:v for k,v in row.items() if k in ("place","forecastStart","forecastEnd","precipCoverageHours","precipMm","coldPrecipMm","positiveDegreeHours","tempNow","windNow","sourceUpdatedAt","retrievedAt")} for z,row in payload["weather"].items() if isinstance(row,dict) and not row.get("stale") and row.get("forecastStart")}
    if points:
        old["rows"].append({"day":day,"retrieved_at":payload["generated"],"points":points})
        write_json(p,old)
