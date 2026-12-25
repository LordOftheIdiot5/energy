"""Append validated, rights-cleared records into monthly datasets."""
import hashlib,json
from pathlib import Path
from datetime import date,datetime,timezone
from hydro_extended import write_json
from urllib.parse import urlsplit
from price_rights import NORDIC,NORDIC_LICENSE,archived_price,nordic_source
from delivery_prices import bounds,number
CHARTS="https://api.energy-charts.info/price"
MISSED=Path(__file__).with_name("price_days_missed.json")
def archived_rows(directory,kind,day):
    path=Path(directory)/"archive"/kind/(day[:7]+".json")
    return json.loads(path.read_text())["rows"] if path.exists() else []
def partition(directory,kind,day,record,observed):
    month=date.fromisoformat(day).strftime("%Y-%m")
    parent=Path(directory)/"archive"/kind;parent.mkdir(parents=True,exist_ok=True)
    path=parent/(month+".json")
    data=json.loads(path.read_text()) if path.exists() else {"schema_version":1,"kind":kind,"month":month,"rows":[]}
    if data.get("schema_version")!=1 or data.get("kind")!=kind or data.get("month")!=month:raise ValueError("Invalid archive")
    sha=hashlib.sha256(json.dumps(record,sort_keys=True,separators=(",",":"),allow_nan=False).encode()).hexdigest()
    if any(r.get("sha256")==sha for r in data["rows"]):return False
    data["rows"].append({**record,"first_retrieved_at":observed,"sha256":sha})
    write_json(path,data);return True
def price_records(payload,stamp):
    """Every whole price day in energy.json that the archive may hold: (record, when fetched, only to fill a gap).
    Today's day of each zone first, then yesterday's, which the payload keeps with its own source."""
    rows=[r for r in payload.get("europe",[]) if not r.get("stale") and r.get("marketType")=="day_ahead"]
    for zone,r,gap_only in [(r.get("zone"),r,False) for r in rows]+[(r.get("zone"),r["previousDay"],True) for r in rows if isinstance(r.get("previousDay"),dict)]:
        if not r.get("complete"):continue
        record=price_record(zone,r.get("date"),r.get("intervalSeconds"),r.get("startsUtc"),[x*10 if number(x) else None for x in r.get("cents",[])],r.get("sourceUrl",CHARTS),r.get("priceSource"),r.get("licenseInfo"),r.get("rightsBasis"))
        if record:yield record,r.get("retrievedAt",stamp),gap_only
    # Norway's and Sweden's own feeds, by the hour, for the zones the European sources do not have.
    for z in payload.get("zones",[]):
        r=z.get("today") or {}
        if z.get("zone") not in NORDIC or z.get("stale") or not r.get("complete"):continue
        record=price_record(z["zone"],r.get("date"),3600,r.get("hourStartsUtc"),[x*1000 if number(x) else None for x in r.get("eur",[])],r.get("sourceUrl"),nordic_source(z["zone"]),NORDIC_LICENSE,None)
        if record:yield record,r.get("retrievedAt",stamp),False
def price_record(zone,day,step,starts,prices,source,name,license_info,basis):
    """One archive row, or None when the day is not whole or its source may not be kept."""
    if step not in (900,3600) or not name or not isinstance(starts,list) or len(starts)!=len(prices) or not all(number(x) for x in prices):return None
    a,b=bounds(date.fromisoformat(day))
    if len(prices)*step!=(b-a).total_seconds() or starts!=[datetime.fromtimestamp(a.timestamp()+i*step,timezone.utc).isoformat() for i in range(len(prices))]:return None
    record={"zone":zone,"delivery_date":day,"unit":"EUR/MWh","interval_seconds":step,"start_utc":starts[0],"prices":[round(x,3) for x in prices],"source":source,"attribution":name,"license":license_info}
    if basis:record["rights_basis"]=basis
    return record if archived_price(record) else None
def append_prices(directory,payload,stamp,missed=None):
    """Rows are only added. One source per zone and day: the first that gave the whole day. A correction from that source is added beside it."""
    added,backup=0,{}
    # missed: price_days_missed.json, whole days from the time Energy-Charts was down and the archive took no other source, read from this repository's own history.
    missed=json.loads(Path(missed).read_text(encoding="utf-8"))["rows"] if missed else []
    for record,observed,gap_only in [*price_records(payload,stamp),*((r["record"],r["first_retrieved_at"],True) for r in missed)]:
        zone,day=record["zone"],record["delivery_date"]
        if not archived_price(record):continue
        kept=[x["source"] for x in archived_rows(directory,"day-ahead",day) if x.get("zone")==zone and x.get("delivery_date")==day]
        if kept and (gap_only or any(urlsplit(x).netloc!=urlsplit(record["source"]).netloc for x in kept)):continue
        if partition(directory,"day-ahead",day,record,observed):
            added+=1
            if zone not in NORDIC and urlsplit(record["source"]).netloc!=urlsplit(CHARTS).netloc:backup.setdefault((day,record["attribution"]),[]).append(zone)
    for (day,name),zones in sorted(backup.items()):print(f"  price archive: {day} from a backup, {name}: {', '.join(zones)}")
    return added
def append(directory,payload,snow=None,missed=None):
    stamp=payload["generated"];datetime.fromisoformat(stamp)
    added=0
    added+=append_prices(directory,payload,stamp,missed)
    for r in (snow or {}).get("snow",[]):
        if not number(r.get("value_mm")) or r["value_mm"]<0 or r.get("stale") or not r.get("source","").startswith("https://gts.nve.no/api/GridTimeSeries/"):continue
        record={k:r[k] for k in ("id","date","geometry","source_utm33","value_mm","source")}
        record.update({"unit":"mm water","attribution":"NVE / seNorge","license":"https://data.norge.no/nlod/"})
        added+=partition(directory,"snow-water",r["date"],record,r.get("retrievedAt",(snow or {}).get("generated",stamp)))
    # Archive only explicitly CC BY shared ENTSO-E load forecasts and physical flows.
    # Input points remain source-reported; A03 constant curves are not expanded.
    shared_path=Path(directory)/"entsoe-open.json"
    if shared_path.exists():
        from shared_energy import validate_shared
        shared=validate_shared(json.loads(shared_path.read_text()))
        allowed_zones=set("NO1 NO2 NO3 NO4 NO5 SE1 SE2 SE3 SE4 DK1 DK2 FI DE-LU FR NL".split())
        for s in shared["series"]:
            if s.get("status")!="ok" or not s.get("points"):continue
            if s["kind"]=="day_ahead_load_forecast" and s.get("zone") not in allowed_zones:continue
            if s["kind"]=="physical_flow" and (s.get("from") not in allowed_zones or s.get("to") not in allowed_zones):continue
            day=datetime.fromisoformat(s["startUtc"].replace("Z","+00:00")).date().isoformat()
            record={k:s[k] for k in ("id","kind","article","startUtc","endUtc","unit","points")}
            for k in ("zone","from","to"):
                if k in s:record[k]=s[k]
            record.update({"source":shared["sourceUrl"],"attribution":"ENTSO-E Transparency Platform; normalized by Stockwatch / Nordl","license":shared["licenseUrl"],"note":"Explicit reported points, not complete interval coverage or observed load forecast actuals."})
            added+=partition(directory,"entsoe-series",day,record,shared["generated"])
    # Keep changed MET snapshots, not repeated cached runs; source validity
    # and model update time are preserved separately from retrieval time.
    for zone,w in payload.get("weather",{}).items():
        if w.get("stale") or not w.get("sourceUpdatedAt") or not w.get("forecastStart"):continue
        if zone not in ("NO1","NO2","NO3","NO4","NO5","SE1","SE2","SE3","SE4"):continue
        try:day=datetime.fromisoformat(w["sourceUpdatedAt"].replace("Z","+00:00")).date().isoformat()
        except (ValueError,TypeError):continue
        record={k:w[k] for k in ("place","sourceUpdatedAt","forecastStart","forecastEnd","tempNow","windNow","windPoint","windFromDegrees","windValidAt","windVectorSource","windVectorLicense","tempMin","tempMax","windMean","hours","heatingDegreeHours","precipCoverageHours","precipMm","coldPrecipMm","positiveDegreeHours") if k in w}
        record.update({"zone":zone,"source":"https://api.met.no/weatherapi/locationforecast/2.0/","attribution":"MET Norway; Nordl derived point summaries","license":"https://creativecommons.org/licenses/by/4.0/","note":"Modelled point forecast, not observed weather; precipitation/heat proxies are Nordl calculations."})
        added+=partition(directory,"weather-forecast",day,record,w.get("retrievedAt",stamp))
    # GIE Transparency Platforms expressly permit repackaging with attribution.
    for row in (payload.get("gasStorage") or {}).get("countries",[]):
        if row.get("stale") or not number(row.get("fullPct")) or not 0<=row["fullPct"]<=100 or not number(row.get("twh")) or row["twh"]<0:continue
        if row.get("code") not in ("EU","DE","FR","IT","NL","AT"):continue
        try:day=date.fromisoformat(row["date"]).isoformat()
        except (ValueError,TypeError,KeyError):continue
        record={k:row[k] for k in ("code","name","fullPct","twh","date")}
        record["changePct"]=row.get("changePct") if number(row.get("changePct")) else None
        record.update({"source":"https://agsi.gie.eu/","attribution":"GIE AGSI","license":"https://iip.gie.eu/data-usage","note":"Reported gas-day country/European aggregate; TWh and percentage normalized by Nordl."})
        added+=partition(directory,"gas-storage",day,record,stamp)
    root=Path(directory)/"archive";manifest=[]
    for path in sorted(root.glob("*/*.json")):
        d=json.loads(path.read_text());manifest.append({"kind":d["kind"],"month":d["month"],"rows":len(d["rows"]),"path":str(path.relative_to(directory)),"sha256":hashlib.sha256(path.read_bytes()).hexdigest()})
    root.mkdir(parents=True,exist_ok=True)
    write_json(root/"index-v1.json",{"schema_version":1,"generated":stamp,"notice":"Own versioned collection of cleared open-source observations; revisions retained. day-ahead prices from Energinet or ENTSO-E where Energy-Charts gave none, and from Hva koster strommen and Elpriset just nu for their zones, each row with its source; GIE AGSI included with mandatory attribution; GB, Yahoo and unchecked sources excluded.","partitions":manifest})
    print("Open history:",added,"new unique records;",len(manifest),"partitions")
    return added
