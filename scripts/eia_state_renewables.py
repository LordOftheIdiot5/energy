"""EIA historical state totals: exact producer/fuel labels, source units and release status."""
import argparse,hashlib,io,json,math,zipfile
from collections import defaultdict
from datetime import datetime,timezone,timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
from hydro_extended import write_json
BASE="https://www.eia.gov/electricity/data/state/"
FILES={"annual":"annual_generation_state.xlsx","monthly":"generation_monthly.xlsx","capacity":"existcapacity_annual.xlsx"}
NAME="eia-state-renewables-v1.json"
STATES=set("AK AL AR AZ CA CO CT DC DE FL GA HI IA ID IL IN KS KY LA MA MD ME MI MN MO MS MT NC ND NE NH NJ NM NV NY OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY US-TOTAL".split())
FUELS={"Wind":"wind","Solar Thermal and Photovoltaic":"solar"}
PRODUCER="Total Electric Power Industry"
METRICS={"annual":["mwh"],"monthly":["mwh"],"capacity":["nameplateMw","summerMw"]}
HEADERS={"annual":["year","state","type of producer","energy source","generation (megawatthours)"],"monthly":["year","month","state","type of producer","energy source","generation (megawatthours)"],"capacity":["year","state code","producer type","fuel source","generators","facilities","nameplate capacity (megawatts)","summer capacity (megawatts)"]}
def acquire(kind):
    with urlopen(Request(BASE+FILES[kind],headers={"User-Agent":"Nordl Energy research (https://energy.nordl.dev/)","Accept-Encoding":"identity"}),timeout=90) as r:
        if r.status!=200 or urlsplit(r.geturl()).hostname not in ("www.eia.gov","eia.gov"):raise ValueError("source")
        raw=r.read(70_000_001);modified=r.headers.get("Last-Modified")
    if not 0<len(raw)<=70_000_000 or not modified:raise ValueError("source bound")
    return raw,modified
def metric(v,capacity=False):
    if v is None or v in ("","--","NA","N/A","Not Available"):return None
    if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or abs(v)>1e12 or capacity and v<0:raise ValueError("metric "+str(v))
    return v
def row_projection(kind,row,status,now):
    if kind=="monthly":
        year,month,state,producer,fuel,value=row[:6]
    elif kind=="capacity":
        year,state,producer,fuel,_,_,nameplate,summer=row[:8]
    else:
        year,state,producer,fuel,value=row[:5]
    if producer!=PRODUCER or fuel not in FUELS:return None
    state=str(state).strip().upper()
    if kind=="capacity" and state=="US":state="US-TOTAL" # observed EIA capacity aggregate alias
    if state not in STATES:raise ValueError("state "+state)
    if type(year) is not int or not 1990<=year<=(now.year if kind=="monthly" else now.year-1):raise ValueError("year")
    if kind=="monthly":
        if type(month) is not int or not 1<=month<=12 or (year,month)>=(now.year,now.month):raise ValueError("month")
        period=f"{year:04d}-{month:02d}"
    else:period=str(year)
    vals={"nameplateMw":metric(nameplate,True),"summerMw":metric(summer,True)} if kind=="capacity" else {"mwh":metric(value)}
    return state,period,FUELS[fuel],status,vals
def project(kind,raw,modified,now):
    from openpyxl import load_workbook
    mt=parsedate_to_datetime(modified).astimezone(timezone.utc)
    if mt>now+timedelta(minutes=2):raise ValueError("future source")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if sum(x.file_size for x in z.infolist())>600_000_000:raise ValueError("uncompressed bound")
    wb=load_workbook(io.BytesIO(raw),read_only=True,data_only=True)
    records={};periods=set();source_rows=0;recognized=0
    try:
        for ws in wb:
            if kind=="monthly" and not ("final" in ws.title.casefold() or "preliminary" in ws.title.casefold()):continue
            if kind!="monthly" and ws.title not in ("Net_Generation_1990-2025 Final","Existing Capacity"):continue
            status="Preliminary" if "preliminary" in ws.title.casefold() else "Final"
            header=False
            for i,row in enumerate(ws.iter_rows(values_only=True),1):
                source_rows+=1
                if source_rows>1_100_000:raise ValueError("row bound")
                if not header:
                    labels=[" ".join(str(x or "").casefold().split()) for x in row]
                    if labels[:len(HEADERS[kind])]==HEADERS[kind]:
                        header=True;recognized+=1
                    elif i>=30:raise ValueError("changed header "+ws.title)
                    continue
                if len(row)<len(HEADERS[kind]):continue
                result=row_projection(kind,row,status,now)
                if result is None:continue
                state,p,fuel,status,vals=result
                key=(state,p,fuel)
                if key in records:raise ValueError("duplicate "+str(key))
                records[key]=(status,vals);periods.add(p)
    finally:wb.close()
    if not recognized or len(records)<500 or not periods:raise ValueError("coverage")
    last=max(periods)
    if kind=="monthly":
        y,m=map(int,last.split("-"));idx=y*12+m-1
        window=[f"{n//12:04d}-{n%12+1:02d}" for n in range(idx-35,idx+1)]
    else:window=[str(y) for y in range(int(last)-14,int(last)+1)]
    groups={}
    for state in sorted(STATES):
        rows=[]
        for p in window:
            a=records.get((state,p,"solar"));b=records.get((state,p,"wind"))
            if a and b and a[0]!=b[0]:raise ValueError("status mismatch")
            rows.append({"period":p,"status":(a or b)[0] if a or b else None,"solar":a[1] if a else None,"wind":b[1] if b else None})
        if any(x["solar"] is not None or x["wind"] is not None for x in rows):groups[state]=rows
    return {"source":BASE+FILES[kind],"sourceModified":mt.isoformat(),"sourceSha256":hashlib.sha256(raw).hexdigest(),"sourceRows":source_rows,"selectedRows":len(records),"lastPeriod":last,"areas":groups}
def validate(d,now=None):
    now=now or datetime.now(timezone.utc)
    if d.get("schemaVersion")!=1 or d.get("scope")!="eia_total_electric_power_industry" or d.get("sourcePage")!=BASE:raise ValueError("provenance")
    collected=datetime.fromisoformat(d["collectedAt"])
    if collected.utcoffset()!=timedelta(0) or collected>now+timedelta(minutes=2):raise ValueError("time")
    for kind in FILES:
        x=d[kind]
        if x["source"]!=BASE+FILES[kind] or len(x["sourceSha256"])!=64 or any(c not in "0123456789abcdef" for c in x["sourceSha256"]):raise ValueError("source")
        mt=datetime.fromisoformat(x["sourceModified"])
        if mt.utcoffset()!=timedelta(0) or mt>collected+timedelta(minutes=2):raise ValueError("vintage")
        if not 500<=x["selectedRows"]<=x["sourceRows"]<=1_100_000 or not 35<=len(x["areas"])<=52:raise ValueError("coverage")
        window=None
        for state,rows in x["areas"].items():
            if state not in STATES or len(rows)!=(36 if kind=="monthly" else 15):raise ValueError("area")
            periods=[r["period"] for r in rows]
            if periods!=sorted(set(periods)) or periods[-1]!=x["lastPeriod"] or window is not None and window!=periods:raise ValueError("periods")
            window=periods
            for r in rows:
                if r["status"] not in (None,"Final","Preliminary") or kind!="monthly" and r["status"]=="Preliminary":raise ValueError("status")
                if (r["solar"] is None and r["wind"] is None)!=(r["status"] is None):raise ValueError("missing")
                for f in ("solar","wind"):
                    v=r[f]
                    if v is None:continue
                    if set(v)!=set(METRICS[kind]):raise ValueError("metrics")
                    for n in v.values():metric(n,kind=="capacity")
    return True
def refresh(root,get=acquire,now=None,force=False):
    now=now or datetime.now(timezone.utc);p=Path(root)/NAME
    old=None
    if p.exists():
        old=json.loads(p.read_text());validate(old,now)
        if not force and now-datetime.fromisoformat(old["collectedAt"])<timedelta(days=7):return old
    d={"schemaVersion":1,"scope":"eia_total_electric_power_industry","sourcePage":BASE,"collectedAt":now.isoformat()}
    for kind in FILES:
        raw,modified=get(kind);d[kind]=project(kind,raw,modified,now)
        if old and d[kind]["sourceModified"]<old[kind]["sourceModified"]:raise ValueError("source regression")
    validate(d,now);write_json(p,d)
    print("EIA_STATE_PROJECT "+json.dumps({k:{a:d[k][a] for a in ("sourceRows","selectedRows","lastPeriod","sourceSha256")}|{"areas":len(d[k]["areas"])} for k in FILES}),flush=True)
    return d
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",type=Path,required=True);a=p.parse_args();a.root.mkdir(parents=True,exist_ok=True);refresh(a.root,force=True)
