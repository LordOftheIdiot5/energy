"""NESO historic GB generation mix: bounded, corrected source-reported MW samples.

Do not infer half-hour energy or claim measured total solar. NESO applies
seasonal correction to missing/irregular values and clips negative net values.
"""
import argparse,hashlib,json,math,re
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlencode
from hydro_extended import write_json
RESOURCE="f93d1835-75bc-43e5-84ad-12472b180a98"
API="https://api.neso.energy/api/3/action/datastore_search"
URL=API+"?"+urlencode({"resource_id":RESOURCE,"limit":96,"sort":"DATETIME desc"})
SOURCE="https://www.neso.energy/data-portal/historic-generation-mix"
RIGHTS="https://www.neso.energy/data-portal/neso-open-licence"
ATTR="Supported by National Energy SO Open Data"
FIELDS=("WIND","WIND_EMB","SOLAR")
STEP=timedelta(minutes=30)
NAME="gb-renewable-mix-v1.json"
MAX=2_000_000
def utc(v):
    if not isinstance(v,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)?",v):raise ValueError("NESO timestamp")
    t=datetime.fromisoformat(v.replace("Z","+00:00"))
    # CKAN timestamps have no offset; the resource's DATETIME metadata expressly defines UTC.
    t=t.replace(tzinfo=timezone.utc) if t.tzinfo is None else t
    if t.utcoffset()!=timedelta(0) or t.minute not in (0,30) or t.second or t.microsecond:raise ValueError("NESO cadence")
    return t
def num(v):
    return v is None or type(v) in (int,float) and math.isfinite(v) and 0<=v<=2e6
def fetch():
    with urlopen(Request(URL,headers={"User-Agent":"Nordl Energy research (https://energy.nordl.dev/)","Accept":"application/json","Accept-Encoding":"identity"}),timeout=30) as r:
        if r.status!=200 or r.geturl()!=URL:raise ValueError("NESO response")
        raw=r.read(MAX+1)
    if not 0<len(raw)<=MAX:raise ValueError("NESO response size")
    return raw
def project(raw,now):
    if not 0<len(raw)<=MAX:raise ValueError("NESO size")
    d=json.loads(raw)
    if d.get("success") is not True:raise ValueError("NESO status")
    result=d["result"]
    if result.get("resource_id")!=RESOURCE or result.get("sort")!="DATETIME desc":raise ValueError("NESO resource")
    fs=result["fields"]
    fields={r["id"]:r["type"] for r in fs}
    if len(fields)!=len(fs) or fields.get("DATETIME")!="timestamp" or any(fields.get(k)!="numeric" for k in FIELDS):raise ValueError("NESO schema")
    utc_meta=next(r.get("info",{}).get("description","") for r in fs if r["id"]=="DATETIME")
    if "UTC" not in utc_meta:raise ValueError("NESO UTC semantics")
    # Fail closed if announced storage/solar schema changes land.
    if any(k not in {"_id","DATETIME","GAS","COAL","NUCLEAR","WIND","WIND_EMB","HYDRO","IMPORTS","BIOMASS","OTHER","SOLAR","STORAGE","GENERATION","CARBON_INTENSITY","LOW_CARBON","ZERO_CARBON","RENEWABLE","FOSSIL"} and not k.endswith("_perc") for k in fields):raise ValueError("NESO changed generation schema")
    records=result["records"]
    if not isinstance(records,list) or not 1<=len(records)<=96:raise ValueError("NESO records")
    samples={}
    for r in records:
        t=utc(r["DATETIME"]);v=[r[k] for k in FIELDS]
        if t>now+timedelta(minutes=2) or t in samples or not all(num(x) for x in v):raise ValueError("NESO invalid or duplicate sample")
        samples[t]=v
    latest=max(samples)
    rows=[{"timeUtc":t.isoformat(),**dict(zip(FIELDS,samples.get(t,[None]*len(FIELDS))))} for t in (latest-(47-i)*STEP for i in range(48))]
    out={"schemaVersion":1,"provider":"NESO","resourceId":RESOURCE,"sourceUrl":SOURCE,"licenseUrl":RIGHTS,"attribution":ATTR,"sourceSha256":hashlib.sha256(raw).hexdigest(),"collectedAt":now.isoformat(),"latestSourceTime":latest.isoformat(),"scope":"GB_source_reported_corrected_mix","units":"MW","fields":list(FIELDS),"rows":rows}
    validate(out,now)
    return out
def validate(d,now=None):
    now=now or datetime.now(timezone.utc)
    expected={"schemaVersion":1,"provider":"NESO","resourceId":RESOURCE,"sourceUrl":SOURCE,"licenseUrl":RIGHTS,"attribution":ATTR,"scope":"GB_source_reported_corrected_mix","units":"MW","fields":list(FIELDS)}
    if any(d.get(k)!=v for k,v in expected.items()) or not re.fullmatch(r"[a-f0-9]{64}",d.get("sourceSha256","")):raise ValueError("NESO provenance")
    latest=utc(d["latestSourceTime"])
    collected=datetime.fromisoformat(d["collectedAt"].replace("Z","+00:00"))
    if collected.utcoffset()!=timedelta(0) or collected>now+timedelta(minutes=2) or latest>collected+timedelta(minutes=2):raise ValueError("NESO vintage")
    rows=d["rows"]
    if not isinstance(rows,list) or len(rows)!=48:raise ValueError("NESO projection count")
    for i,r in enumerate(rows):
        if set(r)!={"timeUtc",*FIELDS} or utc(r["timeUtc"])!=latest-(47-i)*STEP or not all(num(r[k]) for k in FIELDS):raise ValueError("NESO projection schema")
    if not any(r[k] is not None for r in rows for k in FIELDS):raise ValueError("NESO empty projection")
    return True
def refresh(root,get=fetch,now=None):
    now=now or datetime.now(timezone.utc);p=Path(root)/NAME
    doc=project(get(),now)
    if p.exists():
        old=json.loads(p.read_text())
        validate(old,now)
        if utc(doc["latestSourceTime"])<utc(old["latestSourceTime"]):raise ValueError("NESO source time regressed")
    write_json(p,doc)
    print("NESO_GB_MIX "+json.dumps({"latest":doc["latestSourceTime"],"sourceSha256":doc["sourceSha256"],"reportedSamples":{k:sum(r[k] is not None for r in doc["rows"]) for k in FIELDS}}))
    return doc
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",type=Path,required=True);a=p.parse_args()
    a.root.mkdir(parents=True,exist_ok=True);refresh(a.root)
