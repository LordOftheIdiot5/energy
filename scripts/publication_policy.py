"""V90.1 public snapshot projection; never modifies the source payload.
Used by the public collector and allowlisted Pages artifact. Historical Git
objects are outside this forward publication gate. Unknown fields fail closed.
"""
import argparse,json,math
from datetime import date,datetime
from pathlib import Path
from urllib.parse import urlsplit
from live_mix import DENMARK
from price_rights import displayable
from local_prices import project as project_local_prices
from shared_energy import validate_shared

DAY_FIELDS=("date","complete","intervalSeconds","startsUtc","cents","min","max","mean","priceSource","licenseInfo","rightsBasis","sourceUrl","retrievedAt")
PRICE_FIELDS=("date","complete","marketType","intervalSeconds","startsUtc","cents","points","min","max","mean","zone","name","country","unit","priceSource","licenseInfo","rightsBasis","sourceUrl","retrievedAt","stale")
WEATHER_FIELDS=("place","tempNow","windNow","windPoint","windFromDegrees","windValidAt","windVectorSource","windVectorLicense","tempMin","tempMax","windMean","heatingDegreeHours","hours","forecastStart","forecastEnd","precipCoverageHours","precipMm","coldPrecipMm","positiveDegreeHours","method","sourceUpdatedAt","retrievedAt","stale")
GAS_FIELDS=("code","name","fullPct","changePct","twh","date","stale")
EIA_KEYS={"eia:RBRTE","eia:RWTC"}
SHARED_ZONES=set("NO1 NO2 NO3 NO4 NO5 SE1 SE2 SE3 SE4 DK1 DK2 FI DE-LU FR NL".split())
def fields(row,keys):
    return {k:row[k] for k in keys if k in row}
def approved_url(url,host):
    if not isinstance(url,str):return False
    p=urlsplit(url)
    return p.scheme=="https" and p.netloc==host
NORDIC_PROVIDERS={"NO":("Hva koster strømmen","www.hvakosterstrommen.no","strompris-api","NOK",5),"SE":("Elpriset just nu","www.elprisetjustnu.se","elpris-api","SEK",4)}
def reference_zones(rows):
    out=[];seen=set()
    for r in rows:
        country=r.get("country");spec=NORDIC_PROVIDERS.get(country)
        if not spec:continue
        label,host,terms,currency,n=spec;zone=r.get("zone")
        if zone not in {country+str(i) for i in range(1,n+1)} or zone in seen or r.get("currency")!=currency:continue
        def valid(day):
            if not isinstance(day,dict) or day.get("complete") is not True or not approved_url(day.get("sourceUrl"),host):return False
            try:
                dt=date.fromisoformat(day["date"])
                expected=f"/api/v1/prices/{dt.year}/{dt.month:02d}-{dt.day:02d}_{zone}.json"
                if urlsplit(day["sourceUrl"]).path!=expected:return False
                count=len(day["local"])
                return count in (23,24,25) and all(len(day[k])==count for k in ("eur","hours","hourStartsUtc","hourLabels")) and all(type(v) in (int,float) and math.isfinite(v) for k in ("local","eur") for v in day[k])
            except (KeyError,TypeError,ValueError):return False
        if not valid(r.get("today")):continue
        seen.add(zone)
        row=fields(r,("zone","country","label","currency","today","tomorrow","stale","cheapest1","cheapest3","peakHour","spread"))
        if not valid(row.get("tomorrow")):row["tomorrow"]=None
        row.update(displaySource=label,termsUrl=f"https://{host}/{terms}",reuseStatus="provider_public_display_upstream_review")
        out.append(row)
    return out
GRID_MIX=("hydro","wind","solar","thermal","nuclear","other","consumption")
def _mw(v):
    return isinstance(v,(int,float)) and not isinstance(v,bool) and v==v and 0<=v<=1_000_000
def _stamp(t):
    try:return isinstance(t,str) and len(t)<=32 and datetime.fromisoformat(t.replace("Z","+00:00")).tzinfo is not None
    except ValueError:return False
def project_grid(g):
    """Statnett generation mix and cross-border flows (open operational data): known fields only."""
    if not isinstance(g,dict) or g.get("sourceUrl")!="https://driftsdata.statnett.no/" or not isinstance(g.get("checkedAt"),str):return {}
    mix={k:round(g["mix"][k]) for k in GRID_MIX if isinstance(g.get("mix"),dict) and _mw(g["mix"].get(k))}
    gen=g.get("generation")
    if not _mw(gen) or not gen:return {}
    by={cc:{k:round(v) for k,v in row.items() if k in GRID_MIX and _mw(v)} for cc,row in (g.get("byCountry") or {}).items() if isinstance(cc,str) and len(cc)==2 and cc.isalpha() and cc.isupper() and isinstance(row,dict)}
    # when each country's production last changed; countries that stand still are kept apart (live_mix.py)
    since={cc:t for cc,t in (g.get("since") or {}).items() if cc in by and _stamp(t)}
    held={cc:{**{k:round(v) for k,v in row.items() if k in GRID_MIX and _mw(v)},"since":row["since"]} for cc,row in (g.get("withheld") or {}).items()
          if isinstance(cc,str) and len(cc)==2 and cc.isalpha() and cc.isupper() and isinstance(row,dict) and _stamp(row.get("since"))}
    dk=g.get("denmark")
    dk={**DENMARK,"measuredAt":dk["measuredAt"]} if isinstance(dk,dict) and dk.get("sourceUrl")==DENMARK["sourceUrl"] and _stamp(dk.get("measuredAt")) else None
    flows=[{"from":f["from"],"to":f["to"],"mw":round(f["mw"])} for f in (g.get("flows") or [])[:80]
           if isinstance(f,dict) and all(isinstance(f.get(k),str) and 2<=len(f[k])<=12 and f[k].replace("_","").isalnum() for k in ("from","to")) and _mw(f.get("mw"))]
    share=g.get("renewableShare")
    out={"mix":mix,"byCountry":by,"generation":round(gen),"renewableShare":share if isinstance(share,(int,float)) and 0<=share<=100 else None,
         "flows":flows,"source":"Statnett driftsdata","sourceUrl":"https://driftsdata.statnett.no/","checkedAt":g["checkedAt"]}
    doubt=[{"areas":f["areas"],"mw":round(f["mw"]),"comparedWith":f["comparedWith"]} for f in (g.get("flowsUnconfirmed") or [])[:80]
           if isinstance(f,dict) and isinstance(f.get("areas"),list) and len(f["areas"])==2 and all(isinstance(a,str) and 2<=len(a)<=12 and a.replace("_","").isalnum() for a in f["areas"])
           and _mw(f.get("mw")) and f.get("comparedWith") in ("Energinet","Energy-Charts")]
    if doubt:out["flowsUnconfirmed"]=doubt
    if since:out["since"]=since
    if held:out["withheld"]=held
    if dk:out["denmark"]=dk
    if g.get("stale") is True:out["stale"]=True
    return out

def _project_fuel_model(f):
    """Allow only the transparent EIA × Norges Bank model and SSB anchor."""
    if not isinstance(f,dict) or f.get("provider")!="Nordl calculation; EIA + Norges Bank + SSB":
        return {}
    sources=f.get("sources") or {}
    approved={
      "eia":"https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm",
      "fx":"https://data.norges-bank.no/api/data/EXR/B.USD.NOK.SP",
      "ssb":"https://www.ssb.no/en/statbank/table/09654",
      "tax":"https://www.skatteetaten.no/en/rates/mineral-product-tax/"}
    if sources!=approved or f.get("vatPct")!=25 or len(f.get("fuels",[]))!=2:
        return {}
    expected={"petrol","diesel"};rows=[]
    eia_urls={"petrol":"https://www.eia.gov/dnav/pet/hist/eer_epmru_pf4_y35ny_dpgD.htm",
              "diesel":"https://www.eia.gov/dnav/pet/hist/EER_EPD2F_PF4_Y35NY_DPGd.htm"}
    fields_ok=("key","label","benchmark","sourceUrl","sourceLicense","reportedPeriod","usdPerGallon","usdNok","productNokPerLitre",
      "roadDutyNokPerLitre","co2DutyNokPerLitre","vatNokPerLitre","modelledTotalNokPerLitre",
      "taxSharePct","productMove90d","currencyMove90d","ssbObservedNokPerLitre","ssbMonth","ssbComparisonWeekStart","ssbComparisonWeekEnd","ssbComparisonMatchedDays","ssbComparisonModelledNokPerLitre","ssbComparisonResidualNokPerLitre","ssbComparisonStatus",
      "gapVsSsbNokPerLitre","status","productNok","roadTax","co2Tax","vat","modelledTotal",
      "taxShare","productMove","currencyMove","observedNok","observedMonth","gapNok")
    for r in f["fuels"]:
        if r.get("key") not in expected or r.get("status")!="modelled benchmark, not observed pump price":
            return {}
        if r.get("sourceUrl")!=eia_urls[r["key"]] or r.get("sourceLicense")!="U.S. EIA; attribution required":return {}
        if any(not isinstance(r.get(k),str) or not r[k] for k in ("label","benchmark","reportedPeriod")):
            return {}
        for k in ("usdPerGallon","usdNok","productNokPerLitre","roadDutyNokPerLitre","co2DutyNokPerLitre","vatNokPerLitre","modelledTotalNokPerLitre","taxSharePct"):
            if type(r.get(k)) not in (int,float) or not math.isfinite(r[k]):return {}
        if r.get("ssbComparisonStatus") not in ("matched_week_proxy","insufficient_matched_market_days","no_verified_tax_schedule","invalid_ssb_month","ssb_not_available"):
            return {}
        matched=r.get("ssbComparisonMatchedDays")
        if type(matched) is not int or not 0<=matched<=7:return {}
        for k in ("ssbComparisonWeekStart","ssbComparisonWeekEnd"):
            if r.get(k) is not None:
                try:date.fromisoformat(r[k])
                except (TypeError,ValueError):return {}
        for k in ("ssbComparisonModelledNokPerLitre","ssbComparisonResidualNokPerLitre","gapVsSsbNokPerLitre"):
            if r.get(k) is not None and (type(r[k]) not in (int,float) or not math.isfinite(r[k])):return {}
        if r["ssbComparisonStatus"]=="matched_week_proxy":
            if matched<3 or not r.get("ssbComparisonWeekStart") or not r.get("ssbComparisonWeekEnd") or r.get("ssbComparisonModelledNokPerLitre") is None or r.get("ssbComparisonResidualNokPerLitre") is None:
                return {}
        elif r.get("ssbComparisonModelledNokPerLitre") is not None or r.get("ssbComparisonResidualNokPerLitre") is not None:
            return {}
        row={k:r.get(k) for k in fields_ok if k in r}
        estimate=r.get("retailEstimateNokPerLitre")
        months=r.get("retailCalibrationMonths")
        through=r.get("retailCalibrationThrough")
        if type(estimate) in (int,float) and math.isfinite(estimate) and estimate>0 and type(months) is int and 4<=months<=120 and isinstance(through,str):
            try:
                cutoff=date.fromisoformat(through.replace("M","-")+"-01")
                if cutoff<date.fromisoformat(r["reportedPeriod"]):
                    row.update(retailEstimateNokPerLitre=estimate,retailCalibrationMonths=months,retailCalibrationThrough=through)
            except ValueError:pass
        rows.append(row)
    if {r["key"] for r in rows}!=expected:return {}
    return {"schema_version":1,"generatedFor":f.get("generatedFor"),"provider":f["provider"],
      "taxSchedule":f.get("taxSchedule"),"vatPct":25,"attribution":f.get("attribution"),"ssbLicense":"CC BY 4.0","sources":approved,"note":f.get("note"),"fuels":rows}

def project_fuel(f):
    model=_project_fuel_model(f)
    observed={}
    if not isinstance(f,dict) or f.get("observedRetailSource")!="SSB table 09654 via Nordl Market Data":return model
    retail=f.get("observedRetail")
    if not isinstance(retail,dict):return model
    for kind in ("petrol","diesel"):
        item=retail.get(kind,{})
        if not isinstance(item,dict):continue
        history=item.get("history") or [{"month":item.get("month"),"value":item.get("value")}]
        if not isinstance(history,list) or len(history)>120:continue
        clean={}
        for row in history:
            if not isinstance(row,dict):continue
            month,value=row.get("month"),row.get("value")
            try:
                day=date.fromisoformat(month.replace("M","-")+"-01")
                if month!=day.strftime("%YM%m") or day>date.today():continue
            except (AttributeError,ValueError,TypeError):continue
            if type(value) in (int,float) and math.isfinite(value) and 0<value<100:
                clean[month]=value
        if clean:
            rows=[{"month":m,"value":clean[m]} for m in sorted(clean)]
            observed[kind]={**rows[-1],"history":rows}
    if observed:
        model["observedRetail"]=observed
        model["observedRetailSource"]="SSB table 09654 via Nordl Market Data"
    return model

def project_snapshot(d):
    local=project_local_prices(d.get("localPrices"))   # Ukraine and Moldova in their own money, never among the euro prices
    prices=[]
    for r in d.get("europe",[]):
        if r.get("marketType")=="day_ahead" and r.get("complete") is True and displayable(r.get("zone"),r) and r.get("unit")=="eurocent/kWh":
            row=fields(r,PRICE_FIELDS)
            # Yesterday (24-hour playback) and tomorrow (so the map has a price at midnight), each on its own source's terms.
            for k in ("previousDay","nextDay"):
                day=r.get(k)
                if displayable(r.get("zone"),day) and day.get("complete") is True:row[k]=fields(day,DAY_FIELDS)
            prices.append(row)
    gas=d.get("gasStorage") or {}
    # Retain the supported renderer schema, not unapproved values or derivatives.
    return {"generated":d["generated"],"zones":reference_zones(d.get("zones",[])),"europe":prices,
        **({"localPrices":local} if local else {}),
        "marketIndex":None,"market":{},"grid":project_grid(d.get("grid")),"fuel":project_fuel(d.get("fuel")),"france":{},
        "commodities":[],"news":[],
        "reservoirs":fields(d.get("reservoirs") or {},("year","week","zones","national","stale")),
        "weather":{z:fields(w,WEATHER_FIELDS) for z,w in d.get("weather",{}).items() if z in SHARED_ZONES and isinstance(w,dict) and w.get("sourceUpdatedAt")},
        "gasStorage":{"source":"GIE AGSI","countries":[fields(r,GAS_FIELDS) for r in gas.get("countries",[])] if gas.get("source")=="GIE AGSI" else [],"status":gas.get("status","unavailable") if gas.get("source")=="GIE AGSI" else "unavailable"},
        "publication":{"policy":"v90.1_open_projection","sources":{"reservoirs":"NVE / NLOD","weather":"MET Norway / CC BY 4.0","gasStorage":"GIE AGSI / attribution required","grid":"Statnett driftsdata / open operational data",**({"gridDenmark":"Energinet / Energi Data Service, free reuse with credit"} if (d.get("grid") or {}).get("denmark") else {}),"nordicPrices":"Provider-authorized public reference display; upstream commercial dataset rights pending",**({"localPrices":"; ".join(p["source"]+": "+p["licence"] for p in local.values())} if local else {})},"unavailable":{"marketIndex":"https://bmrs.elexon.co.uk/","market":"https://finance.yahoo.com/","commodities":"https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm"}}}
def project_economic(d):
    if {r.get('key') for r in d.get('series',[])} != EIA_KEYS:
        from nordl_eia_policy import project
        return project(d)
    rows=[]
    for r in d.get("series",[]):
        if r.get("key") in EIA_KEYS and r.get("provider")=="eia" and approved_url(r.get("sourceUrl"),"www.eia.gov") and "U.S. Energy Information Administration" in r.get("license",""):
            row=fields(r,("key","provider","label","unit","country","frequency","period","value","sourceUrl","license","observedAt"))
            row["history"]=[fields(x,("date","value")) for x in r.get("history",[])]
            rows.append(row)
    if {r["key"] for r in rows}!=EIA_KEYS or len(rows)!=len(EIA_KEYS):raise ValueError("Missing approved EIA series")
    return {"generated":d["generated"],"notice":"Public-domain EIA petroleum spot observations; dated, not futures or live quotes. Source: U.S. Energy Information Administration.","series":rows}
def project_shared(d):
    d=validate_shared(d)
    series=[]
    for r in d["series"]:
        if r["kind"]=="day_ahead_load_forecast" and r.get("zone") not in SHARED_ZONES:continue
        if r["kind"]=="physical_flow" and (r.get("from") not in SHARED_ZONES or r.get("to") not in SHARED_ZONES):continue
        series.append(r)
    return {**d,"series":series}
def write_projection(root,out):
    if out.resolve()==root.resolve() or out.resolve().is_relative_to(root.resolve()):
        raise ValueError("Use separate staging directory outside source data")
    out.mkdir(parents=True,exist_ok=True)
    for file,project in (("energy.json",project_snapshot),("economic-reference-v1.json",project_economic),("entsoe-open.json",project_shared)):
        d=json.loads((root/file).read_text(encoding="utf-8"))
        (out/file).write_text(json.dumps(project(d),ensure_ascii=False,allow_nan=False,indent=1)+"\n",encoding="utf-8")
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--data",type=Path,default=Path(__file__).resolve().parents[1]/"data")
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    write_projection(a.data,a.out)
