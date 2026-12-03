"""N53: official BLS monthly transformer producer-price observations, no API key."""
import argparse, datetime as dt, json, math, re, urllib.request
from pathlib import Path
SERIES={
"WPU117409":{"label":"Power and distribution transformers, except parts","base":"Dec 1999=100"},
"PCU335311335311":{"label":"Electric power and specialty transformer manufacturing","base":"Jun 1981=100"},
}
API="https://api.bls.gov/publicAPI/v1/timeseries/data/"
def normalize(payload,today):
    if payload.get("status")!="REQUEST_SUCCEEDED":raise ValueError("BLS request failed")
    raw=payload["Results"]["series"]
    if len(raw)!=len(SERIES) or {s["seriesID"] for s in raw}!=set(SERIES):raise ValueError("series mismatch")
    out=[]
    for s in raw:
        sid=s["seriesID"];values={}
        for row in s["data"]:
            period=row["period"]
            if period=="M13":continue
            if not re.fullmatch(r"M(0[1-9]|1[0-2])",period):raise ValueError("period")
            year=int(row["year"]);month=int(period[1:]);d=dt.date(year,month,1)
            if d>=today.replace(day=1):raise ValueError("incomplete or future month")
            if row["value"] in ("-",".",""):continue
            v=float(row["value"])
            if not math.isfinite(v) or v<=0:raise ValueError("index")
            key=d.isoformat()
            if key in values:raise ValueError("duplicate period")
            values[key]={"period":key,"value":v,"preliminary":any("prelim" in (f.get("text") or "").lower() or f.get("code")=="P" for f in row.get("footnotes",[]) if f)}
        if not 13<=len(values)<=120:raise ValueError("insufficient or excessive history")
        rows=[values[k] for k in sorted(values)]
        latest=rows[-1];d=dt.date.fromisoformat(latest["period"])
        prior=values.get(d.replace(year=d.year-1).isoformat())
        if (today-d).days>180 or not prior:raise ValueError("stale or missing year comparison")
        out.append({"id":sid,**SERIES[sid],"source":"https://fred.stlouisfed.org/series/"+sid,"observations":rows,"latest":latest["period"],"yearOverYearPct":round((latest["value"]/prior["value"]-1)*100,3)})
    return {"schemaVersion":1,"retrievedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"source":API,"frequency":"monthly","seasonalAdjustment":"not seasonally adjusted","notice":"BLS producer price indexes, not transaction prices, shortages or volume. Distinct scopes and index bases; observations may be revised.","series":sorted(out,key=lambda x:x["id"])}
def acquire():
    today=dt.datetime.now(dt.timezone.utc).date()
    body=json.dumps({"seriesid":list(SERIES),"startyear":str(today.year-7),"endyear":str(today.year)}).encode()
    req=urllib.request.Request(API,data=body,headers={"Content-Type":"application/json","User-Agent":"Nordl Energy research"})
    with urllib.request.urlopen(req,timeout=45) as response:
        raw=response.read(2_000_001)
    if len(raw)>2_000_000:raise ValueError("response bound")
    return normalize(json.loads(raw),today)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--out",required=True,type=Path);a=p.parse_args()
    d=acquire();a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(d,indent=2)+"\n")
    print(json.dumps([{"id":s["id"],"latest":s["latest"],"value":s["observations"][-1]["value"],"rows":len(s["observations"]),"yoy":s["yearOverYearPct"]} for s in d["series"]]))
