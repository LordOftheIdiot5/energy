"""Candidate reference projection; not wired into public publishing."""
from datetime import date
import math
SPECS={"OIL-BRENT":("Brent spot","USD/barrel","RBRTED.htm"),"OIL-WTI":("WTI spot","USD/barrel","RWTCd.htm"),"GAS-HENRY-HUB":("Henry Hub spot","USD/MMBtu","rngwhhdD.htm"),"FUEL-HEATING-OIL":("Heating oil spot","USD/gallon","EER_EPD2F_PF4_Y35NY_DPGd.htm"),"FUEL-GASOLINE":("Gasoline spot","USD/gallon","eer_epmru_pf4_y35ny_dpgD.htm")}
def project(catalogue,history,today):
 rows=[]
 for key,(label,unit,path) in SPECS.items():
  m=catalogue.get(key,{})
  url="https://www.eia.gov/dnav/"+("ng" if key=="GAS-HENRY-HUB" else "pet")+"/hist/"+path
  if m.get("source_id")!="eia" or m.get("unit")!=unit or m.get("source_url")!=url or m.get("frequency")!="business_day":continue
  points={}
  for r in history.get(key,[]):
   if r.get("series_id")!=key:raise ValueError("Identity mismatch")
   d=date.fromisoformat(r["observation_date"]);v=r["value"]
   if d>today or type(v) not in (int,float) or not math.isfinite(v):raise ValueError("Invalid observation")
   if d in points and points[d]!=v:raise ValueError("Conflicting observation")
   points[d]=v
  if not points:continue
  ordered=sorted(points.items())
  rows.append(dict(key=key,provider="eia",label=label,unit=unit,country="US" if key!="OIL-BRENT" else "GB",frequency="business_day",period=ordered[-1][0].isoformat(),value=ordered[-1][1],sourceUrl=url,history=[dict(date=d.isoformat(),value=v) for d,v in ordered]))
 return {"status":"private-review","series":rows}