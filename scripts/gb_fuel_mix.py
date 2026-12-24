"""Elexon Insights generation outturn by fuel (FUELHH summary), last 36 h.

Elexon gives the last 24 h; the half-hours before that are kept from our own last file.

Half-hourly average MW per fuel type as reported by Elexon BMRS. Scope is
transmission-metered generation: embedded (distribution-connected) solar and wind
are NOT included, so this is not total GB demand or a complete solar figure.
Interconnector rows (INT*) are reported imports. Licence: Elexon open data;
credit "Contains BMRS data (c) Elexon Limited copyright and database right".
The Elexon market index (EPEX/N2EX-derived) is deliberately not used here.
"""
import argparse,hashlib,json,math,re
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.request import Request,urlopen
from hydro_extended import write_json
URL="https://data.elexon.co.uk/bmrs/api/v1/generation/outturn/summary"
SOURCE="https://bmrs.elexon.co.uk/generation-by-fuel-type"
LICENSE="https://www.elexon.co.uk/bsc/data/kinnect-insights-solution/"
ATTR="Contains BMRS data © Elexon Limited copyright and database right"
NAME="gb-fuel-mix-v1.json"
SCOPE="GB_transmission_generation_outturn_by_fuel"
UNIT="MW"
FUELS=("BIOMASS","CCGT","COAL","NPSHYD","NUCLEAR","OCGT","OIL","OTHER","PS","WIND")
INTERCONNECTOR=re.compile(r"INT[A-Z0-9]{2,8}")
STEP=timedelta(minutes=30)
KEEP=timedelta(hours=36)
MAX_ROWS=80
MAX=1_000_000
def utc(v):
    if not isinstance(v,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z",v):raise ValueError("Elexon timestamp")
    t=datetime.fromisoformat(v.replace("Z","+00:00"))
    if t.minute not in (0,30):raise ValueError("Elexon cadence")
    return t
def fuel_ok(k):
    return isinstance(k,str) and (k in FUELS or bool(INTERCONNECTOR.fullmatch(k)))
def mw(k,v):
    # Imports/pumping may be reported negative for interconnectors and pumped storage only.
    low=-20000 if k=="PS" or INTERCONNECTOR.fullmatch(k) else 0
    return type(v) in (int,float) and math.isfinite(v) and low<=v<=60000
def fetch():
    with urlopen(Request(URL,headers={"User-Agent":"Nordl Energy research (https://energy.nordl.dev/)","Accept":"application/json","Accept-Encoding":"identity"}),timeout=30) as r:
        if r.status!=200 or r.geturl()!=URL:raise ValueError("Elexon response")
        raw=r.read(MAX+1)
    if not 0<len(raw)<=MAX:raise ValueError("Elexon response size")
    return raw
def project(raw,now):
    if not 0<len(raw)<=MAX:raise ValueError("Elexon size")
    d=json.loads(raw)
    if not isinstance(d,list) or not 1<=len(d)<=60:raise ValueError("Elexon envelope")
    rows={}
    for r in d:
        if not isinstance(r,dict) or set(r)!={"startTime","settlementPeriod","data"} or not isinstance(r["data"],list):raise ValueError("Elexon schema")
        t=utc(r["startTime"]);sp=r["settlementPeriod"]
        if type(sp) is not int or not 1<=sp<=50 or t>now or t in rows:raise ValueError("Elexon period")
        fuels={}
        for x in r["data"]:
            if not isinstance(x,dict) or set(x)!={"fuelType","generation"} or not fuel_ok(x["fuelType"]) or x["fuelType"] in fuels or not mw(x["fuelType"],x["generation"]):raise ValueError("Elexon fuel row")
            fuels[x["fuelType"]]=x["generation"]
        if not any(k in fuels for k in ("CCGT","WIND","NUCLEAR")):raise ValueError("Elexon incomplete period")
        rows[t]={"startUtc":t.isoformat().replace("+00:00","Z"),"settlementPeriod":sp,"fuels":dict(sorted(fuels.items()))}
    keys=sorted(rows)
    out={"schemaVersion":1,"provider":"Elexon Insights (BMRS)","dataset":"FUELHH generation outturn summary","sourceUrl":SOURCE,"apiUrl":URL,"licenseUrl":LICENSE,"attribution":ATTR,
         "sourceSha256":hashlib.sha256(raw).hexdigest(),"collectedAt":now.isoformat(),"latestSourceTime":rows[keys[-1]]["startUtc"],"scope":SCOPE,"units":UNIT,"intervalMinutes":30,
         "note":"Half-hour average MW by fuel, transmission-metered only: excludes embedded solar and most embedded wind. INT* rows are interconnector imports. A fuel absent from a period was not reported for it (unavailable, not zero).",
         "rows":[rows[k] for k in keys]}
    validate(out,now)
    return out
def validate(d,now=None):
    now=now or datetime.now(timezone.utc)
    expected={"schemaVersion":1,"provider":"Elexon Insights (BMRS)","dataset":"FUELHH generation outturn summary","sourceUrl":SOURCE,"apiUrl":URL,"licenseUrl":LICENSE,"attribution":ATTR,"scope":SCOPE,"units":UNIT,"intervalMinutes":30}
    if any(d.get(k)!=v for k,v in expected.items()) or not re.fullmatch(r"[a-f0-9]{64}",str(d.get("sourceSha256",""))):raise ValueError("Elexon provenance")
    collected=datetime.fromisoformat(str(d["collectedAt"]).replace("Z","+00:00"))
    if collected.utcoffset()!=timedelta(0) or collected>now+timedelta(minutes=2):raise ValueError("Elexon vintage")
    rows=d["rows"]
    if not isinstance(rows,list) or not 1<=len(rows)<=MAX_ROWS:raise ValueError("Elexon projection count")
    prev=None
    for r in rows:
        if set(r)!={"startUtc","settlementPeriod","fuels"} or not isinstance(r["fuels"],dict) or not r["fuels"]:raise ValueError("Elexon projection schema")
        t=utc(r["startUtc"])
        if (prev is not None and t<=prev) or t>collected or type(r["settlementPeriod"]) is not int or not all(fuel_ok(k) and mw(k,v) for k,v in r["fuels"].items()):raise ValueError("Elexon projection rows")
        prev=t
    if d.get("latestSourceTime")!=rows[-1]["startUtc"]:raise ValueError("Elexon latest time")
    return True
def refresh(root,get=fetch,now=None):
    now=now or datetime.now(timezone.utc);p=Path(root)/NAME
    doc=project(get(),now)
    if p.exists():
        old=json.loads(p.read_text())
        validate(old,now)
        if utc(doc["latestSourceTime"])<utc(old["latestSourceTime"]):raise ValueError("Elexon source time regressed")
        # Only half-hours older than everything in the answer: what Elexon still gives always comes from Elexon now.
        first=utc(doc["rows"][0]["startUtc"]);limit=utc(doc["latestSourceTime"])-KEEP
        earlier=[r for r in old["rows"] if limit<utc(r["startUtc"])<first]
        if earlier:
            doc["rows"]=earlier+doc["rows"]
            doc["note"]+=" Half-hours before "+doc["rows"][len(earlier)]["startUtc"]+" are kept from earlier answers; sourceSha256 is of the newest answer."
            validate(doc,now)
    write_json(p,doc)
    last=doc["rows"][-1]
    print("ELEXON_GB_FUEL "+json.dumps({"latest":doc["latestSourceTime"],"periods":len(doc["rows"]),"fuels":len(last["fuels"]),"sourceSha256":doc["sourceSha256"]}))
    return doc
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",type=Path,required=True);a=p.parse_args()
    a.root.mkdir(parents=True,exist_ok=True);refresh(a.root)
