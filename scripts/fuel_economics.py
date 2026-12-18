"""Transparent Norwegian fuel model using dated EIA, Norges Bank and SSB inputs."""
from __future__ import annotations
from datetime import date
import math

GALLONS_PER_LITRE=3.785411784
VAT=0.25
TAX_SCHEDULE=[
 {"from":"2026-01-01","to":"2026-03-31","petrol":{"road":3.77,"co2":3.80},"diesel":{"road":2.28,"co2":4.42}},
 {"from":"2026-04-01","to":"2026-04-30","petrol":{"road":0.0,"co2":3.80},"diesel":{"road":0.0,"co2":4.42}},
 {"from":"2026-05-01","to":"2026-08-31","petrol":{"road":0.0,"co2":3.80},"diesel":{"road":0.0,"co2":3.09}},
 {"from":"2026-09-01","to":"2026-12-31","petrol":{"road":3.77,"co2":3.80},"diesel":{"road":2.28,"co2":3.09}},
]

def _finite(v):
 return type(v) in (int,float) and math.isfinite(v)
def tax_rates(kind,day):
 d=date.fromisoformat(day) if isinstance(day,str) else day
 for row in TAX_SCHEDULE:
  if date.fromisoformat(row["from"])<=d<=date.fromisoformat(row["to"]):return row[kind]
 raise ValueError("No verified tax schedule for date")
def _series(rows):
 out={}
 for r in rows:
  day=r.get("date",r.get("observation_date"))
  if not isinstance(day,str):raise ValueError("Missing observation date")
  d=date.fromisoformat(day)
  v=r["value"]
  if not _finite(v) or v<=0:raise ValueError("Invalid market observation")
  if d.isoformat() in out:raise ValueError("Duplicate market date")
  out[d.isoformat()]=float(v)
 return out
def _nearest_at_or_before(values,day):
 eligible=[d for d in values if d<=day]
 return max(eligible) if eligible else None
def calculate_fuel(eia_history,fx_history,ssb=None,as_of=None):
 """EIA USD/gal spot proxy × Norges Bank USD/NOK; SSB is observed retail comparison."""
 fx=_series(fx_history)
 result=[]
 specs=[("petrol","FUEL-GASOLINE","Motor gasoline (95)","EIA New York Harbor conventional gasoline spot","https://www.eia.gov/dnav/pet/hist/eer_epmru_pf4_y35ny_dpgD.htm"),
        ("diesel","FUEL-HEATING-OIL","Diesel proxy (heating oil)","EIA New York Harbor No.2 heating-oil spot; not Norwegian diesel wholesale","https://www.eia.gov/dnav/pet/hist/EER_EPD2F_PF4_Y35NY_DPGd.htm")]
 for kind,key,label,benchmark,source_url in specs:
  prices=_series(eia_history.get(key,[]))
  common=sorted(set(prices)&set(fx))
  if not common:continue
  latest=common[-1]
  if as_of and latest>str(as_of):raise ValueError("Future observation")
  duty=tax_rates(kind,latest)
  product=prices[latest]/GALLONS_PER_LITRE*fx[latest]
  road=duty["road"];co2=duty["co2"];vat=(product+road+co2)*VAT;total=product+road+co2+vat
  target=(date.fromisoformat(latest)-__import__("datetime").timedelta(days=90)).isoformat()
  prior=_nearest_at_or_before(set(prices)&set(fx),target)
  product_move=currency_move=None
  if prior:
   old_product=prices[prior]/GALLONS_PER_LITRE*fx[prior]
   same_fx=prices[latest]/GALLONS_PER_LITRE*fx[prior]
   product_move=same_fx-old_product
   currency_move=product-same_fx
  observed=(ssb or {}).get(kind,{})
  result.append({"key":kind,"label":label,"benchmark":benchmark,"sourceUrl":source_url,"sourceLicense":"U.S. EIA; attribution required","reportedPeriod":latest,
   "usdPerGallon":prices[latest],"usdNok":fx[latest],"productNokPerLitre":round(product,4),
   "roadDutyNokPerLitre":road,"co2DutyNokPerLitre":co2,"vatNokPerLitre":round(vat,4),
   "modelledTotalNokPerLitre":round(total,4),"taxSharePct":round((road+co2+vat)/total*100,2),
   "productMove90d":round(product_move,4) if product_move is not None else None,
   "currencyMove90d":round(currency_move,4) if currency_move is not None else None,
   "ssbObservedNokPerLitre":observed.get("value"),"ssbMonth":observed.get("month"),
   "gapVsSsbNokPerLitre":round(total-observed["value"],4) if _finite(observed.get("value")) else None,
   "status":"modelled benchmark, not observed pump price",
   "key":kind,"productNok":round(product,2),"roadTax":road,"co2Tax":co2,"vat":round(vat,2),
   "modelledTotal":round(total,2),"taxShare":round((road+co2+vat)/total*100,1),
   "productMove":round(product_move,2) if product_move is not None else 0,
   "currencyMove":round(currency_move,2) if currency_move is not None else 0,
   "observedNok":observed.get("value"),"observedMonth":observed.get("month"),
   "gapNok":round(total-observed["value"],2) if _finite(observed.get("value")) else None})
 return {"schema_version":1,"generatedFor":str(as_of or date.today()),"provider":"Nordl calculation; EIA + Norges Bank + SSB",
  "taxSchedule":"Norway 2026; Skatteetaten; temporary road-use duty relief represented by effective dates",
  "vatPct":25,"attribution":"EIA official spot series; Norges Bank daily middle exchange rates; Statistics Norway table 09654 (CC BY 4.0); Skatteetaten 2026 duty rates.","ssbLicense":"CC BY 4.0","sources":{"eia":"https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm","fx":"https://data.norges-bank.no/api/data/EXR/B.USD.NOK.SP","ssb":"https://www.ssb.no/en/statbank/table/09654","tax":"https://www.skatteetaten.no/en/rates/mineral-product-tax/"},"note":"International refined-product benchmark converted at Norges Bank daily middle rate; includes statutory duties and VAT. Not a Norwegian wholesale or forecourt quote.",
  "fuels":result}