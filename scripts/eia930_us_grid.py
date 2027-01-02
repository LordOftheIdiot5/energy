"""N48a: bounded, keyless EIA-930 balancing-authority operating-grid snapshot.
EIA public-domain source; raw reported values, not imputed/adjusted. No national
total or inference of data-centre load, capacity shortage, price, or reliability.
UTC hour-ending intervals; signed interchange is retained as reported by EIA.
"""
import argparse,csv,hashlib,io,json,math,re
from collections import defaultdict,Counter
from datetime import datetime,date,timedelta,timezone
from pathlib import Path
from urllib.request import Request,urlopen
ROOT=Path(__file__).resolve().parents[1]
BASE="https://www.eia.gov/electricity/gridmonitor/sixMonthFiles/"
SOURCE="https://www.eia.gov/electricity/930-content/about.html"
RIGHTS="https://www.eia.gov/about/copyrights_reuse.php"
MAX_BYTES=256*1024*1024
MAX_ROWS=750000
CORE={"CISO":"California ISO","ERCO":"ERCOT","ISNE":"ISO New England","MISO":"Midcontinent ISO","NYIS":"New York ISO","PJM":"PJM Interconnection","SWPP":"Southwest Power Pool"}
COLS={"ba":"Balancing Authority","region":"Region","time":"UTC Time at End of Hour","demandMW":"Demand (MW)","forecastMW":"Demand Forecast (MW)","generationMW":"Net Generation (MW)","interchangeMW":"Total Interchange (MW)"}
def url_for(day):
    return BASE+f"EIA930_BALANCE_{day.year}_{'Jan_Jun' if day.month<=6 else 'Jul_Dec'}.csv"
def fetch(url):
    if not re.fullmatch(re.escape(BASE)+r"EIA930_BALANCE_\d{4}_(?:Jan_Jun|Jul_Dec)\.csv",url):raise ValueError("source URL")
    with urlopen(Request(url,headers={"User-Agent":"Nordl Energy research (+https://energy.nordl.dev/)","Accept-Encoding":"identity"}),timeout=90) as r:
        if r.status!=200 or r.geturl()!=url:raise ValueError("source response")
        raw=r.read(MAX_BYTES+1)
    if not 0<len(raw)<=MAX_BYTES:raise ValueError("source size")
    return raw
def time_utc(text):
    s=text.strip()
    for fmt in ("%m/%d/%Y %H:%M:%S","%m/%d/%Y %H:%M","%m/%d/%Y %I:%M:%S %p","%m/%d/%Y %I:%M %p","%Y-%m-%d %H:%M:%S","%Y-%m-%d %H:%M","%Y-%m-%dT%H:%M:%SZ","%Y-%m-%dT%H:%M:%S","%Y-%m-%d %H:%M:%S+00:00","%Y-%m-%dT%H:%M:%S+00:00","%Y-%m-%dT%H:%M:%S.000Z"):
        try:d=datetime.strptime(s,fmt).replace(tzinfo=timezone.utc);break
        except ValueError:pass
    else:raise ValueError("UTC time schema: "+repr(s[:80]))
    if d.minute or d.second:raise ValueError("not hour ending")
    return d
def value(s):
    s=s.strip()
    if s in {"","NA","N/A","NaN","null","-"}:return None
    if not re.fullmatch(r"[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?",s):raise ValueError("numeric schema")
    n=float(s.replace(",",""))
    if not math.isfinite(n) or abs(n)>2e6:raise ValueError("numeric bounds")
    return int(n) if n.is_integer() else n
def earlier_url(now,window_days=14):
    """EIA starts a new file on 1 January and 1 July. For the first weeks the days we show also stand in the file before; None when one file is enough."""
    url=url_for(now.date()-timedelta(days=window_days+2))
    return url if url!=url_for(now.date()-timedelta(days=1)) else None
def join(earlier,raw,now,window_days=14):
    """The last days of the earlier file, then the whole current file. Rows are taken as they are; only columns that both files have are kept."""
    readers=[csv.DictReader(io.StringIO(x.decode("utf-8-sig"),newline="")) for x in (earlier,raw)]
    heads=[r.fieldnames or [] for r in readers]
    for h in heads:
        if len(set(h))!=len(h) or not set(COLS.values())<=set(h):raise ValueError("EIA balance header mismatch: "+json.dumps(h))
    fields=[h for h in heads[1] if h in heads[0]]
    out=io.StringIO(newline="");w=csv.writer(out,lineterminator="\n");w.writerow(fields)
    begin=datetime.combine(now.date()-timedelta(days=window_days+2),datetime.min.time(),timezone.utc)
    for n,reader in enumerate(readers):
        for i,r in enumerate(reader,1):
            if i>MAX_ROWS:raise ValueError("row cap")
            if None in r or any(r[k] is None for k in fields):raise ValueError("row width")
            if n or time_utc(r[COLS["time"]])>begin:w.writerow([r[k] for k in fields])
    return out.getvalue().encode("utf-8")
def normalize(raw,now,window_days=14):
    reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig"),newline=""))
    headers=reader.fieldnames or []
    if len(set(headers))!=len(headers) or not set(COLS.values())<=set(headers):
        raise ValueError("EIA balance header mismatch: "+json.dumps(headers))
    grouped=defaultdict(dict);count=Counter();first=last=None
    begin=now.date()-timedelta(days=window_days+2)
    for i,r in enumerate(reader,1):
        if i>MAX_ROWS:raise ValueError("row cap")
        if None in r or any(r[k] is None for k in COLS.values()):raise ValueError("row width")
        ba=r[COLS["ba"]].strip();region=r[COLS["region"]].strip()
        if not re.fullmatch(r"[A-Z0-9]{2,8}",ba):raise ValueError("BA code")
        dt=time_utc(r[COLS["time"]]); first=min(first,dt) if first else dt;last=max(last,dt) if last else dt
        if dt>now or (dt-timedelta(microseconds=1)).date()<begin:continue
        row={k:value(r[col]) for k,col in COLS.items() if k.endswith("MW")}
        if row["demandMW"] is not None and row["demandMW"]<=0:row["demandMW"]=None;count["nonpositiveDemand"]+=1
        if row["forecastMW"] is not None and row["forecastMW"]<=0:row["forecastMW"]=None
        day=(dt-timedelta(microseconds=1)).date()
        if day>=now.date():continue
        key=(ba,day);hour=dt.isoformat()
        item={"hourEndingUtc":hour,"region":region,**row}
        old=grouped[key].get(hour)
        if old is not None and old!=item:raise ValueError("conflicting duplicate BA hour")
        if old is not None:count["identicalDuplicates"]+=1
        grouped[key][hour]=item
    return grouped,dict(count),i if 'i' in locals() else 0,first,last
def summarize(raw,now,source_url):
    grouped,quality,rows,first,last=normalize(raw,now)
    complete={}
    for (ba,day),byhour in grouped.items():
        arr=sorted(byhour.values(),key=lambda x:x["hourEndingUtc"])
        if len(arr)!=24 or any(r["demandMW"] is None or r["generationMW"] is None for r in arr):continue
        if len({r["region"] for r in arr})!=1:continue
        # The 24 unique UTC hour endings are required; no missing hour fill.
        start=datetime.combine(day,datetime.min.time(),timezone.utc)
        if [r["hourEndingUtc"] for r in arr]!=[(start+timedelta(hours=h)).isoformat() for h in range(1,25)]:continue
        def total(k):return round(sum(r[k] for r in arr),3) if all(r[k] is not None for r in arr) else None
        forecast=total("forecastMW"); interchange=total("interchangeMW")
        peak=max(arr,key=lambda r:r["demandMW"])
        complete[(ba,day)]={"date":str(day),"region":arr[0]["region"],"hours":24,
            "demandMWh":total("demandMW"),"generationMWh":total("generationMW"),
            "forecastMWh":forecast,"interchangeMWhReportedSign":interchange,
            "peakDemandMW":peak["demandMW"],"peakHourEndingUtc":peak["hourEndingUtc"],
            "forecastErrorMWh":round(total("demandMW")-forecast,3) if forecast is not None else None,
            "hourly":arr}
    common=[d for d in {d for _,d in complete} if all((ba,d) in complete for ba in CORE)]
    if not common:raise ValueError("no aligned complete core day")
    day=max(common)
    if not 1<=(now.date()-day).days<=7:raise ValueError("source older than seven days")
    authorities=[]
    for ba in sorted({b for b,d in complete if d==day}):
        rec=complete[(ba,day)]
        daily=[{k:v for k,v in x.items() if k!="hourly"} for (b,d),x in sorted(complete.items()) if b==ba and day-timedelta(days=13)<=d<=day]
        authorities.append({"code":ba,"name":CORE.get(ba,ba),"coreMarket":ba in CORE,**rec,"daily":daily})
    return {"schemaVersion":1,"source":"U.S. Energy Information Administration, Form EIA-930",
        "sourceUrl":source_url,"methodologyUrl":SOURCE,"rightsUrl":RIGHTS,"sourceSha256":hashlib.sha256(raw).hexdigest(),
        "retrievedAt":now.isoformat(),"sourceFirstHourEndingUtc":first.isoformat(),"sourceLastHourEndingUtc":last.isoformat(),
        "date":str(day),"sourceRows":rows,"authorityCount":len(authorities),"coreCount":len(CORE),
        "dataStatus":"preliminary_reported_values","units":{"hourly":"MW","dailyEnergy":"MWh"},
        "dayDefinition":"24 UTC hours ending 01:00 through 00:00 next day",
        "quality":quality,"authorities":authorities}

def validate_public(d):
    """Validate the bounded derived snapshot before the allowlisted site build."""
    x=d.get("earlierSource")            # only in the first weeks of a half-year, when the days also come from the file before
    if x is not None and (set(x)!={"url","sha256"} or x["url"]!=earlier_url(datetime.fromisoformat(d["retrievedAt"])) or not re.fullmatch(r"[0-9a-f]{64}",x["sha256"])):raise ValueError("US grid earlier source")
    if d.get("schemaVersion")!=1 or d.get("source")!="U.S. Energy Information Administration, Form EIA-930" or d.get("methodologyUrl")!=SOURCE or d.get("rightsUrl")!=RIGHTS or d.get("dataStatus")!="preliminary_reported_values" or d.get("units")!={"hourly":"MW","dailyEnergy":"MWh"} or not re.fullmatch(r"[a-f0-9]{64}",d.get("sourceSha256","")):raise ValueError("US grid provenance")
    day=date.fromisoformat(d["date"]);retrieved=datetime.fromisoformat(d["retrievedAt"])
    if retrieved.tzinfo is None or retrieved.utcoffset()!=timedelta(0) or not 1<=(retrieved.date()-day).days<=7 or d["sourceUrl"]!=url_for(retrieved.date()-timedelta(days=1)):raise ValueError("US grid date provenance")
    auth=d["authorities"]
    if not isinstance(auth,list) or not 7<=len(auth)<=100 or d["authorityCount"]!=len(auth) or d["coreCount"]!=7:raise ValueError("US grid coverage")
    codes=set()
    for r in auth:
        ba=r["code"]
        if ba in codes or not re.fullmatch(r"[A-Z0-9]{2,8}",ba) or r["name"]!=CORE.get(ba,ba) or r["coreMarket"]!=(ba in CORE) or r["date"]!=str(day) or r["hours"]!=24:raise ValueError("US grid identity")
        codes.add(ba)
        arr=r["hourly"];start=datetime.combine(day,datetime.min.time(),timezone.utc)
        if len(arr)!=24 or [x["hourEndingUtc"] for x in arr]!=[(start+timedelta(hours=h)).isoformat() for h in range(1,25)]:raise ValueError("US grid hour alignment")
        for x in arr:
            for k in ("demandMW","forecastMW","generationMW","interchangeMW"):
                v=x[k]
                if v is None and k in ("forecastMW","interchangeMW"):continue
                if type(v) not in (int,float) or not math.isfinite(v) or abs(v)>2e6 or k in ("demandMW","forecastMW") and v<=0:raise ValueError("US grid measurement")
        for k,out in (("demandMW","demandMWh"),("generationMW","generationMWh"),("forecastMW","forecastMWh"),("interchangeMW","interchangeMWhReportedSign")):
            v=round(sum(x[k] for x in arr),3) if all(x[k] is not None for x in arr) else None
            if r[out]!=v:raise ValueError("US grid inconsistent daily total")
        if r["peakDemandMW"]!=max(x["demandMW"] for x in arr):raise ValueError("US grid peak")
        daily=r["daily"];days=[date.fromisoformat(x["date"]) for x in daily]
        if not days or days!=sorted(set(days)) or days[-1]!=day or days[0]<day-timedelta(days=13):raise ValueError("US grid history scope")
        for x in daily:
            if x["hours"]!=24 or type(x["demandMWh"]) not in (int,float) or x["demandMWh"]<=0 or type(x["generationMWh"]) not in (int,float) or not all(math.isfinite(x[k]) for k in ("demandMWh","generationMWh","peakDemandMW")):raise ValueError("US grid history")
        if any(daily[-1][k]!=r[k] for k in ("demandMWh","generationMWh","forecastMWh","interchangeMWhReportedSign","peakDemandMW","forecastErrorMWh")):raise ValueError("US grid history mismatch")
    if not set(CORE)<=codes:raise ValueError("US grid incomplete core")
    validate_renewables(d)
    return True

def fuel_audit(raw,doc):
    """Report exact renewable columns and non-null coverage for the existing aligned day.
    Never classify storage variants as interchangeable, publish raw rows or change the grid snapshot."""
    reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig"),newline=""))
    headers=reader.fieldnames or []
    if len(set(headers))!=len(headers) or not set(COLS.values())<=set(headers):raise ValueError("fuel audit header")
    fields=[h for h in headers if re.search(r"\b(?:wind|solar)\b",h,re.I) and re.search(r"\bMW\b",h,re.I)]
    if not fields or len(fields)>40:raise ValueError("renewable columns missing or excessive")
    day=date.fromisoformat(doc["date"])
    start=datetime.combine(day,datetime.min.time(),timezone.utc)
    by_ba={r["code"]:{} for r in doc["authorities"]}
    for i,r in enumerate(reader,1):
        if i>MAX_ROWS:raise ValueError("fuel audit row cap")
        ba=r[COLS["ba"]].strip()
        if ba not in by_ba:continue
        dt=time_utc(r[COLS["time"]])
        if not start<dt<=start+timedelta(days=1):continue
        values=tuple(value(r[h]) for h in fields)
        prior=by_ba[ba].get(dt)
        if prior is not None and prior!=values:raise ValueError("conflicting fuel duplicate")
        by_ba[ba][dt]=values
    counts=[]
    for ba,rows in sorted(by_ba.items()):
        if set(rows)!={start+timedelta(hours=h) for h in range(1,25)}:raise ValueError("fuel audit misaligned")
        counts.append({"code":ba,"coreMarket":ba in CORE,"fields":[{"column":h,"reportedHours":sum(v[j] is not None for v in rows.values()),"zeroHours":sum(v[j]==0 for v in rows.values()),"negativeHours":sum(v[j] is not None and v[j]<0 for v in rows.values())} for j,h in enumerate(fields)]})
    return {"schemaVersion":1,"purpose":"source_schema_review_not_public_generation","sourceUrl":doc["sourceUrl"],"sourceSha256":doc["sourceSha256"],"retrievedAt":doc["retrievedAt"],"date":doc["date"],"columns":fields,"authorities":counts}


RENEWABLE_COLUMNS={
    "solarWithoutStorageMW":"Net Generation (MW) from Solar without Integrated Battery Storage",
    "solarWithStorageMW":"Net Generation (MW) from Solar with Integrated Battery Storage",
    "windWithoutStorageMW":"Net Generation (MW) from Wind without Integrated Battery Storage",
    "windWithStorageMW":"Net Generation (MW) from Wind with Integrated Battery Storage",
}
def renewable_projection(raw,doc):
    """Use only the four observed unadjusted EIA columns. Never combine storage classes."""
    reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig"),newline=""))
    headers=reader.fieldnames or []
    if len(set(headers))!=len(headers) or not set(RENEWABLE_COLUMNS.values())<=set(headers):raise ValueError("unapproved EIA renewable schema")
    day=date.fromisoformat(doc["date"])
    start=datetime.combine(day,datetime.min.time(),timezone.utc)
    times=[start+timedelta(hours=i) for i in range(1,25)]
    by_ba={r["code"]:{} for r in doc["authorities"]}
    for i,r in enumerate(reader,1):
        if i>MAX_ROWS:raise ValueError("renewable row cap")
        ba=r[COLS["ba"]].strip()
        if ba not in by_ba:continue
        dt=time_utc(r[COLS["time"]])
        if not start<dt<=times[-1]:continue
        row={k:value(r[v]) for k,v in RENEWABLE_COLUMNS.items()}
        prior=by_ba[ba].get(dt)
        if prior is not None and prior!=row:raise ValueError("conflicting renewable duplicate")
        by_ba[ba][dt]=row
    result=[]
    for a in doc["authorities"]:
        rows=by_ba[a["code"]]
        if set(rows)!=set(times):raise ValueError("renewable hourly alignment")
        result.append({"code":a["code"],"hourly":[{"hourEndingUtc":t.isoformat(),**rows[t]} for t in times]})
    for a in result:
        if a["code"] in CORE and not any(r["solarWithoutStorageMW"] is not None or r["windWithoutStorageMW"] is not None for r in a["hourly"]):raise ValueError("missing core renewable observations")
    return {"schemaVersion":1,"dataStatus":"preliminary_reported_values","units":"MW","columns":RENEWABLE_COLUMNS,"date":doc["date"],"sourceSha256":doc["sourceSha256"],"authorities":result}
def validate_renewables(d):
    r=d.get("renewableGeneration")
    if r is None:return
    if r.get("schemaVersion")!=1 or r.get("dataStatus")!="preliminary_reported_values" or r.get("units")!="MW" or r.get("columns")!=RENEWABLE_COLUMNS or r.get("date")!=d["date"] or r.get("sourceSha256")!=d["sourceSha256"]:raise ValueError("renewable source provenance")
    if not isinstance(r.get("authorities"),list) or [a["code"] for a in r["authorities"]]!=[a["code"] for a in d["authorities"]]:raise ValueError("renewable authority scope")
    for a,b in zip(r["authorities"],d["authorities"]):
        if len(a["hourly"])!=24 or [x["hourEndingUtc"] for x in a["hourly"]]!=[x["hourEndingUtc"] for x in b["hourly"]]:raise ValueError("renewable alignment")
        for x in a["hourly"]:
            if set(x)!={"hourEndingUtc",*RENEWABLE_COLUMNS}:raise ValueError("renewable schema")
            if any(v is not None and (type(v) not in (int,float) or not math.isfinite(v) or abs(v)>2e6) for k,v in x.items() if k!="hourEndingUtc"):raise ValueError("invalid renewable observation")
        if a["code"] in CORE and not any(x["solarWithoutStorageMW"] is not None or x["windWithoutStorageMW"] is not None for x in a["hourly"]):raise ValueError("missing core renewable observations")

def main():
    p=argparse.ArgumentParser();p.add_argument("--out",required=True);p.add_argument("--fuel-audit");a=p.parse_args()
    now=datetime.now(timezone.utc)
    url=url_for(now.date()-timedelta(days=1))
    raw=fetch(url);before=earlier_url(now);current=hashlib.sha256(raw).hexdigest();extra=None
    if before:
        earlier=fetch(before);extra={"url":before,"sha256":hashlib.sha256(earlier).hexdigest()};raw=join(earlier,raw,now)
    doc=summarize(raw,now,url);doc["sourceSha256"]=current      # the file EIA publishes, not our joined copy
    if extra:doc["earlierSource"]=extra
    validate_public(doc)
    try:
        doc['renewableGeneration']=renewable_projection(raw,doc)
        validate_public(doc)
    except ValueError as exc:
        doc.pop('renewableGeneration',None)
        if a.fuel_audit:raise
        print('EIA930_RENEWABLE_UNAVAILABLE '+str(exc),flush=True)
    out=Path(a.out);out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(doc,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n")
    if a.fuel_audit:
        report=fuel_audit(raw,doc)
        dest=Path(a.fuel_audit);dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_text(json.dumps(report,indent=2,allow_nan=False)+"\n")
        print("EIA930_FUEL_HEADERS "+json.dumps(report["columns"]))
        for r in report["authorities"]:
            if r["coreMarket"]:print("EIA930_FUEL_CORE "+json.dumps(r))
    print("EIA930_GRID "+json.dumps({k:doc[k] for k in ("date","sourceRows","authorityCount","coreCount","sourceFirstHourEndingUtc","sourceLastHourEndingUtc","sourceSha256")}))
    for r in doc["authorities"]:
        if r["coreMarket"]:print("EIA930_CORE "+json.dumps({k:r[k] for k in ("code","date","peakDemandMW","demandMWh","generationMWh","forecastErrorMWh")}))
if __name__=="__main__":main()
