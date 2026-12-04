"""Guard a delayed or duplicate Nordic recovery dispatch against current repository data.

Snapshot vintage is the last successfully published source data, not proof of
the most recent attempted collection. Keep missing or stale series explicit.
"""
import argparse,json,math
from datetime import datetime,timezone,timedelta
from pathlib import Path
SPECS={"dk":("energinet-v1.json","energinet",("DK1","DK2"),("OnshoreWindPower","OffshoreWindPower","SolarPower")),
       "fi":("fingrid-v1.json","fingrid",("181",),("value",))}
LICENSE="https://creativecommons.org/licenses/by/4.0/"
def timestamp(s,now):
    t=datetime.fromisoformat(s.replace("Z","+00:00"))
    if t.utcoffset()!=timedelta(0) or t>now+timedelta(minutes=2):raise ValueError("invalid UTC vintage")
    return t
def needs_collection(doc,name,now):
    _,provider,ids,fields=SPECS[name]
    if doc.get("schema_version")!=1 or doc.get("provider")!=provider or doc.get("license")!=LICENSE:raise ValueError("invalid source")
    rows=doc["rows"]
    if not isinstance(rows,list) or len(rows)>20000:raise ValueError("invalid rows")
    generated=timestamp(doc["generated"],now)
    latest=[]
    for ident in ids:
        times=[]
        for r in rows:
            if r.get("id")!=ident:continue
            if name=="fi" and (r.get("datasetId")!=181 or r.get("unit")!="MW"):continue
            if not all(type(r.get(k)) in (int,float) and math.isfinite(r[k]) for k in fields):continue
            times.append(timestamp(r["endTime"],now))
        if not times:raise ValueError("missing source series")
        latest.append(max(times))
    return now-generated>=timedelta(minutes=120) and now-min(latest)>=timedelta(minutes=180)
def decide(root,now):
    result={}
    for name,(path,*_) in SPECS.items():
        try:
            p=root/path
            if p.stat().st_size>2_000_000:raise ValueError("snapshot size")
            result[name]=needs_collection(json.loads(p.read_text(encoding="utf-8")),name,now)
        except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError):
            result[name]=True
    return result
def main():
    p=argparse.ArgumentParser();p.add_argument("--root",type=Path,default=Path("data"));p.add_argument("--output",type=Path,required=True);a=p.parse_args()
    d=decide(a.root,datetime.now(timezone.utc))
    print("Nordic recovery collection needed:",d)
    with a.output.open("a",encoding="utf-8") as o:
        for name,needed in d.items():o.write(f"{name}={str(needed).lower()}\n")
if __name__=="__main__":main()
