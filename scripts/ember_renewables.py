"""Ember CC BY 4.0: separate annual and monthly source series, no country/region sums."""
import csv,hashlib,io,json,math,re,argparse
from collections import defaultdict
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
from email.utils import parsedate_to_datetime
from hydro_extended import write_json
BASE="https://files.ember-energy.org/public-downloads/generation/outputs/"
SOURCES={k:BASE+"release_generation_"+k+"_global.csv" for k in ("yearly","monthly")}
PAGES={k:"https://ember-energy.org/data/"+k+"-electricity-data/" for k in SOURCES}
LICENSE="https://creativecommons.org/licenses/by/4.0/"
ATTR="Ember, Yearly and Monthly Electricity Data, adapted by Nordl"
NAME="ember-renewables-v1.json"
MAX=100_000_000
FUELS=("Solar","Wind")
def number(v,cap=None):
    if v=="":return None
    n=float(v)
    if not math.isfinite(n) or (cap is not None and not 0<=n<=cap) or abs(n)>1e8:raise ValueError("invalid numeric source")
    return n
def period(v,kind,now):
    if kind=="yearly":
        if not re.fullmatch(r"[0-9]{4}",v) or not 1900<=int(v)<=now.year:raise ValueError("year")
        return v if int(v)<now.year else None
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-01",v):raise ValueError("month")
    d=datetime.strptime(v,"%Y-%m-%d")
    if d.year<1900 or (d.year,d.month)>(now.year,now.month):raise ValueError("month range")
    return v[:7] if (d.year,d.month)<(now.year,now.month) else None
def acquire(kind):
    url=SOURCES[kind]
    with urlopen(Request(url,headers={"User-Agent":"Nordl energy research (https://energy.nordl.dev/)","Accept-Encoding":"identity"}),timeout=90) as r:
        if r.status!=200 or urlsplit(r.geturl()).hostname not in ("files.ember-energy.org","storage.googleapis.com"):raise ValueError("unexpected source")
        raw=r.read(MAX+1);modified=r.headers.get("Last-Modified")
    if not 0<len(raw)<=MAX or not modified:raise ValueError("source size/vintage")
    return raw,modified
def project(kind,raw,modified,now):
    if not 0<len(raw)<=MAX:raise ValueError("size")
    mt=parsedate_to_datetime(modified).astimezone(timezone.utc)
    if mt>now+timedelta(minutes=2):raise ValueError("future source vintage")
    reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig"),newline=""))
    pcol="Year" if kind=="yearly" else "Date"
    required={"Area","ISO 3 code",pcol,"Area type","Electricity source","Is aggregated source","Generation (TWh)","Share of generation (%)","Continent"}
    if kind=="yearly":required.add("Capacity (GW)")
    if not reader.fieldnames or len(reader.fieldnames)!=len(set(reader.fieldnames)) or not required.issubset(reader.fieldnames):raise ValueError("source schema")
    groups={};seen=set();total=0
    for r in reader:
        total+=1
        if total>1_500_000 or None in r:raise ValueError("source row bound")
        fuel=r["Electricity source"]
        if fuel not in FUELS:continue
        if r["Is aggregated source"]!="False" or r["Area type"] not in ("Country or economy","Region"):raise ValueError("source scope")
        name,code,typ,continent=(r[k] for k in ("Area","ISO 3 code","Area type","Continent"))
        if not name or len(name)>200 or (code and not re.fullmatch(r"[A-Z0-9]{3}",code)):raise ValueError("area identity")
        key=(typ,name,code);g=groups.setdefault(key,{"name":name,"code":code,"type":typ,"continent":continent,"periods":{}})
        if g["continent"]!=continent:raise ValueError("area classification")
        p=period(r[pcol],kind,now)
        if p is None:continue
        identity=(key,p,fuel)
        if identity in seen:raise ValueError("duplicate period fuel")
        seen.add(identity)
        value={"twh":number(r["Generation (TWh)"]),"share":number(r["Share of generation (%)"])}
        if kind=="yearly":value["gw"]=number(r["Capacity (GW)"],1e7)
        g["periods"].setdefault(p,{})[fuel]=value
    result=[]
    for g in groups.values():
        ps=g.pop("periods")
        # Use the same calendar windows for all geographies; retain nulls for missing fields.
        if kind=="yearly":lower=str(now.year-15)
        else:
            index=now.year*12+now.month-1-36
            lower=f"{index//12:04d}-{index%12+1:02d}"
        g["rows"]=[{"period":p,"solar":ps[p].get("Solar"),"wind":ps[p].get("Wind")} for p in sorted(ps) if p>=lower]
        if g["rows"]:result.append(g)
    if len(result)<(150 if kind=="yearly" else 60):raise ValueError("insufficient coverage")
    return {"source":PAGES[kind],"download":SOURCES[kind],"sourceModified":mt.isoformat(),"sourceSha256":hashlib.sha256(raw).hexdigest(),"sourceRows":total,"geographies":sorted(result,key=lambda g:(g["type"],g["name"],g["code"]))}
def validate(d,now=None):
    now=now or datetime.now(timezone.utc)
    if d.get("schemaVersion")!=1 or d.get("license")!=LICENSE or d.get("attribution")!=ATTR or d.get("scope")!="source_reported_annual_monthly_not_live":raise ValueError("provenance")
    collected=datetime.fromisoformat(d["collectedAt"])
    if collected.utcoffset()!=timedelta(0) or collected>now+timedelta(minutes=2):raise ValueError("collection vintage")
    for kind in SOURCES:
        x=d[kind]
        if x["source"]!=PAGES[kind] or x["download"]!=SOURCES[kind] or not re.fullmatch(r"[a-f0-9]{64}",x["sourceSha256"]):raise ValueError("source identity")
        m=datetime.fromisoformat(x["sourceModified"])
        if m.utcoffset()!=timedelta(0) or m>collected+timedelta(minutes=2):raise ValueError("source vintage")
        if type(x["sourceRows"]) is not int or not 1000<=x["sourceRows"]<=1_500_000 or not (150 if kind=="yearly" else 60)<=len(x["geographies"])<=300:raise ValueError("coverage")
        keys=set()
        for g in x["geographies"]:
            k=(g["type"],g["name"],g["code"])
            if k in keys or g["type"] not in ("Country or economy","Region") or not g["name"] or not isinstance(g["continent"],str) or (g["code"] and not re.fullmatch(r"[A-Z0-9]{3}",g["code"])):raise ValueError("geography")
            keys.add(k);previous=""
            if not 1<=len(g["rows"])<=(15 if kind=="yearly" else 36):raise ValueError("period count")
            for r in g["rows"]:
                p=r["period"]
                if p<=previous or period(p if kind=="yearly" else p+"-01",kind,now)!=p:raise ValueError("period alignment")
                previous=p
                for fuel in ("solar","wind"):
                    v=r[fuel]
                    if v is None:continue
                    if set(v)!=({"twh","share","gw"} if kind=="yearly" else {"twh","share"}):raise ValueError("metric scope")
                    for key,n in v.items():
                        if n is not None and (type(n) not in (int,float) or not math.isfinite(n) or abs(n)>1e8 or key=="gw" and not 0<=n<=1e7):raise ValueError("metric")
    return True
def refresh(root,get=acquire,now=None,force=False):
    now=now or datetime.now(timezone.utc);p=Path(root)/NAME
    old=None
    if p.exists():
        old=json.loads(p.read_text());validate(old,now)
        if not force and now-datetime.fromisoformat(old["collectedAt"])<timedelta(days=3):
            print("Ember renewable series: existing source check <72h");return old
    doc={"schemaVersion":1,"license":LICENSE,"attribution":ATTR,"scope":"source_reported_annual_monthly_not_live","collectedAt":now.isoformat()}
    for kind in SOURCES:
        raw,modified=get(kind);doc[kind]=project(kind,raw,modified,now)
        if old and doc[kind]["sourceModified"]<old[kind]["sourceModified"]:raise ValueError("source vintage regressed")
    validate(doc,now);write_json(p,doc)
    print("EMBER_RENEWABLES "+json.dumps({kind:{"sourceModified":doc[kind]["sourceModified"],"sourceRows":doc[kind]["sourceRows"],"geographies":{t:sum(g["type"]==t for g in doc[kind]["geographies"]) for t in ("Country or economy","Region")},"sha256":doc[kind]["sourceSha256"]} for kind in SOURCES}),flush=True)
    return doc
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--root",type=Path,required=True);a=p.parse_args()
    a.root.mkdir(parents=True,exist_ok=True);refresh(a.root,force=True)
