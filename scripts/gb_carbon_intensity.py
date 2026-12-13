"""NESO Carbon Intensity API: GB national carbon intensity, past 24 h + forward forecast.

Bounded, schema-checked half-hour periods in gCO2/kWh. Forecast and actual are kept
apart exactly as published: a missing actual stays null (never filled from the
forecast) and forward periods are forecasts only. CC BY 4.0, no key.
"""
import argparse,hashlib,json,math,re
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.request import Request,urlopen
from hydro_extended import write_json
API="https://api.carbonintensity.org.uk"
SOURCE="https://carbonintensity.org.uk/"
LICENSE="https://creativecommons.org/licenses/by/4.0/"
ATTR="Carbon Intensity API, National Energy System Operator (NESO), CC BY 4.0"
NAME="gb-carbon-intensity-v1.json"
SCOPE="GB_national_carbon_intensity"
UNIT="gCO2/kWh"
INDEX=("very low","low","moderate","high","very high")
STEP=timedelta(minutes=30)
MAX=500_000
MAX_ROWS=48+97
def floor(now):
    return now.astimezone(timezone.utc).replace(minute=0 if now.minute<30 else 30,second=0,microsecond=0)
def stamp(t):
    return t.strftime("%Y-%m-%dT%H:%MZ")
def urls(now):
    base=floor(now)
    return (f"{API}/intensity/{stamp(base)}/pt24h",f"{API}/intensity/{stamp(base)}/fw48h")
def utc(v):
    if not isinstance(v,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z",v):raise ValueError("Carbon intensity timestamp")
    t=datetime.fromisoformat(v.replace("Z","+00:00"))
    if t.minute not in (0,30):raise ValueError("Carbon intensity cadence")
    return t
def value(v):
    if v is None:return None
    if type(v) is not int or not 0<=v<=2000:raise ValueError("Carbon intensity value")
    return v
def fetch_one(url):
    with urlopen(Request(url,headers={"User-Agent":"Nordl Energy research (https://energy.nordl.dev/)","Accept":"application/json","Accept-Encoding":"identity"}),timeout=30) as r:
        if r.status!=200 or r.geturl()!=url:raise ValueError("Carbon intensity response")
        raw=r.read(MAX+1)
    if not 0<len(raw)<=MAX:raise ValueError("Carbon intensity response size")
    return raw
def fetch(now):
    return tuple(fetch_one(u) for u in urls(now))
def periods(raw):
    if not 0<len(raw)<=MAX:raise ValueError("Carbon intensity size")
    d=json.loads(raw)
    if not isinstance(d,dict) or set(d)!={"data"} or not isinstance(d["data"],list) or not 1<=len(d["data"])<=100:raise ValueError("Carbon intensity envelope")
    out=[]
    for r in d["data"]:
        if not isinstance(r,dict) or set(r)!={"from","to","intensity"} or not isinstance(r["intensity"],dict) or set(r["intensity"])!={"forecast","actual","index"}:raise ValueError("Carbon intensity schema")
        a,b=utc(r["from"]),utc(r["to"])
        if b-a!=STEP:raise ValueError("Carbon intensity interval")
        i=r["intensity"]
        if i["index"] not in INDEX:raise ValueError("Carbon intensity index")
        out.append({"fromUtc":a,"toUtc":b,"forecast":value(i["forecast"]),"actual":value(i["actual"]),"index":i["index"]})
    return out
def project(raws,now):
    past,ahead=(periods(r) for r in raws)
    merged={}
    for r in past+ahead:
        old=merged.get(r["fromUtc"])
        # The two windows overlap by one period at the boundary; identical copies only.
        if old is not None and old!=r:raise ValueError("Carbon intensity conflicting duplicate")
        merged[r["fromUtc"]]=r
    keys=sorted(merged)
    if any(b-a!=STEP for a,b in zip(keys,keys[1:])):raise ValueError("Carbon intensity gap")
    if len(keys)>MAX_ROWS:raise ValueError("Carbon intensity row count")
    current=next((k for k in keys if k<=now<k+STEP),None)
    if current is None:raise ValueError("Carbon intensity current period missing")
    if any(merged[k]["actual"] is not None for k in keys if k>now):raise ValueError("Carbon intensity actual in the future")
    rows=[{"fromUtc":stamp(k),"toUtc":stamp(k+STEP),"forecast":merged[k]["forecast"],"actual":merged[k]["actual"],"index":merged[k]["index"],
           "status":"past" if k+STEP<=now else "current" if k==current else "forecast"} for k in keys]
    sha=hashlib.sha256(b"\n".join(hashlib.sha256(r).digest() for r in raws)).hexdigest()
    out={"schemaVersion":1,"provider":"NESO Carbon Intensity API","sourceUrl":SOURCE,"apiUrls":list(urls(now)),"licenseUrl":LICENSE,"attribution":ATTR,"sourceSha256":sha,
         "collectedAt":now.isoformat(),"currentPeriodUtc":rows[keys.index(current)]["fromUtc"],"latestSourceTime":rows[-1]["fromUtc"],"scope":SCOPE,"units":UNIT,
         "note":"Half-hour national intensity. 'forecast' is NESO's forecast for the period; 'actual' is NESO's estimated outturn, null until published. Periods after the current one are forecasts only.",
         "rows":rows}
    validate(out,now)
    return out
def validate(d,now=None):
    now=now or datetime.now(timezone.utc)
    expected={"schemaVersion":1,"provider":"NESO Carbon Intensity API","sourceUrl":SOURCE,"licenseUrl":LICENSE,"attribution":ATTR,"scope":SCOPE,"units":UNIT}
    if any(d.get(k)!=v for k,v in expected.items()) or not re.fullmatch(r"[a-f0-9]{64}",str(d.get("sourceSha256",""))):raise ValueError("Carbon intensity provenance")
    if not isinstance(d.get("apiUrls"),list) or len(d["apiUrls"])!=2 or not all(isinstance(u,str) and u.startswith(API+"/intensity/") for u in d["apiUrls"]):raise ValueError("Carbon intensity api urls")
    collected=datetime.fromisoformat(str(d["collectedAt"]).replace("Z","+00:00"))
    if collected.utcoffset()!=timedelta(0) or collected>now+timedelta(minutes=2):raise ValueError("Carbon intensity vintage")
    current=utc(d["currentPeriodUtc"])
    if not isinstance(d.get("rows"),list) or not d["rows"] or d.get("latestSourceTime")!=d["rows"][-1].get("fromUtc"):raise ValueError("Carbon intensity latest source time")
    if not current<=collected<current+STEP:raise ValueError("Carbon intensity current period")
    rows=d["rows"]
    if not isinstance(rows,list) or not 1<=len(rows)<=MAX_ROWS:raise ValueError("Carbon intensity projection count")
    prev=None;seen_current=False
    for r in rows:
        if set(r)!={"fromUtc","toUtc","forecast","actual","index","status"}:raise ValueError("Carbon intensity projection schema")
        a,b=utc(r["fromUtc"]),utc(r["toUtc"]);value(r["forecast"]);value(r["actual"])
        if b-a!=STEP or (prev is not None and a!=prev+STEP) or r["index"] not in INDEX:raise ValueError("Carbon intensity projection periods")
        status="past" if b<=collected else "current" if a==current else "forecast"
        if r["status"]!=status or (status=="forecast" and r["actual"] is not None):raise ValueError("Carbon intensity status")
        seen_current|=status=="current";prev=a
    if not seen_current:raise ValueError("Carbon intensity current row")
    return True
def refresh(root,get=fetch,now=None):
    now=now or datetime.now(timezone.utc);p=Path(root)/NAME
    doc=project(get(now),now)
    if p.exists():
        old=json.loads(p.read_text())
        validate(old,now)
        if utc(doc["currentPeriodUtc"])<utc(old["currentPeriodUtc"]) or utc(doc["latestSourceTime"])<utc(old["latestSourceTime"]):raise ValueError("Carbon intensity source time regressed")
    write_json(p,doc)
    cur=next(r for r in doc["rows"] if r["status"]=="current")
    print("NESO_GB_CARBON "+json.dumps({"current":doc["currentPeriodUtc"],"forecast":cur["forecast"],"actual":cur["actual"],"rows":len(doc["rows"]),"sourceSha256":doc["sourceSha256"]}))
    return doc
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",type=Path,required=True);a=p.parse_args()
    a.root.mkdir(parents=True,exist_ok=True);refresh(a.root)
