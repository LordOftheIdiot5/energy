"""Energi Data Service DayAheadPrices -> the same delivery-day row as Energy-Charts.

Only zones in price_rights.EDS_ZONES. The response is reshaped into Energy-Charts'
unix_seconds/price arrays and passed through delivery_prices.european_day, so the
complete-Oslo-day, cadence, gap and duplicate checks are identical for both sources.
"""
import json,re
from datetime import datetime,timezone
from urllib.parse import urlencode
from price_rights import EDS_AREAS,EDS_ZONES,EDS_HOST,EDS_PATH,EDS_LICENSE,EDS_SOURCE
from delivery_prices import bounds,european_day,number
STAMP=re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}")
MOST=len(EDS_AREAS)*100 # a 25-hour day at 15 minutes for every area
def url(day):
    """One request for all areas: Energinet refuses a quick series of requests (429)."""
    start,end=bounds(day)
    q={"start":start.strftime("%Y-%m-%dT%H:%M"),"end":end.strftime("%Y-%m-%dT%H:%M"),"timezone":"UTC",
       "filter":json.dumps({"PriceArea":sorted(EDS_AREAS.values())},separators=(",",":")),"columns":"TimeUTC,PriceArea,DayAheadPriceEUR","sort":"TimeUTC asc","limit":MOST+1}
    return f"https://{EDS_HOST}{EDS_PATH}?"+urlencode(q)
def arrays(doc,zone):
    """Strictly validated EDS records of one zone as Energy-Charts-shaped arrays (EUR/MWh)."""
    if zone not in EDS_ZONES:raise ValueError("EDS zone not allowlisted")
    if not isinstance(doc,dict) or doc.get("dataset")!="DayAheadPrices":raise ValueError("EDS dataset")
    records=doc.get("records")
    if not isinstance(records,list) or not 1<=len(records)<=MOST:raise ValueError("EDS records")
    ts,ps=[],[]
    for r in records:
        if not isinstance(r,dict) or r.get("PriceArea") not in EDS_AREAS.values():raise ValueError("EDS price area")
        if r["PriceArea"]!=EDS_AREAS[zone]:continue
        t=r.get("TimeUTC");p=r.get("DayAheadPriceEUR")
        if not isinstance(t,str) or not STAMP.fullmatch(t) or not number(p) or not -1000<=p<=10000:raise ValueError("EDS record")
        ts.append(int(datetime.fromisoformat(t).replace(tzinfo=timezone.utc).timestamp()));ps.append(p)
    return {"unix_seconds":ts,"price":ps}
def delivery_row(doc,zone,name,country,day,source_url,retrieved):
    row=european_day(arrays(doc,zone),day)
    return {**row,"zone":zone,"name":name,"country":country,"unit":"eurocent/kWh","priceSource":EDS_SOURCE,"licenseInfo":EDS_LICENSE,"sourceUrl":source_url,"retrievedAt":retrieved,"stale":False}
