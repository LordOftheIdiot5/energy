"""Transparent Norwegian fuel model using dated EIA, Norges Bank and SSB inputs."""
from __future__ import annotations
from datetime import date, timedelta
import math
import re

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
  if date.fromisoformat(row["from"])<=d<=date.fromisoformat(row["to"]):
   return row[kind]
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

def _latest_market_input(rows,unit,source,source_url,as_of=None):
 if not rows:
  return None
 values=_series(rows)
 if not values:
  return None
 latest=max(values)
 if as_of and latest>str(as_of):
  raise ValueError("Future market input")
 return {"value":values[latest],"date":latest,"unit":unit,"source":source,"sourceUrl":source_url}

def _nearest_at_or_before(values,day):
 eligible=[d for d in values if d<=day]
 return max(eligible) if eligible else None

def _ssb_sample_week(month):
 """SSB fuel prices are sampled in the calendar week containing the 15th."""
 if not isinstance(month,str):
  return None
 m=re.fullmatch(r"(\d{4})M(0[1-9]|1[0-2])",month)
 if not m:
  return None
 anchor=date(int(m.group(1)),int(m.group(2)),15)
 start=anchor-timedelta(days=anchor.weekday())
 end=start+timedelta(days=6)
 return start.isoformat(),end.isoformat()

def _ssb_week_comparison(kind,prices,fx,observed):
 """Compare the EIA proxy with SSB only over SSB's actual sample week."""
 empty={
  "weekStart":None,"weekEnd":None,"matchedDays":0,
  "modelledNokPerLitre":None,"residualNokPerLitre":None,
  "status":"ssb_not_available"
 }
 if not _finite(observed.get("value")):
  return empty
 week=_ssb_sample_week(observed.get("month"))
 if not week:
  return {**empty,"status":"invalid_ssb_month"}
 start,end=week
 days=sorted(d for d in set(prices)&set(fx) if start<=d<=end)
 if len(days)<3:
  return {**empty,"weekStart":start,"weekEnd":end,"matchedDays":len(days),
          "status":"insufficient_matched_market_days"}
 totals=[]
 try:
  for day in days:
   duty=tax_rates(kind,day)
   product=prices[day]/GALLONS_PER_LITRE*fx[day]
   totals.append((product+duty["road"]+duty["co2"])*(1+VAT))
 except ValueError:
  return {**empty,"weekStart":start,"weekEnd":end,"matchedDays":len(days),
          "status":"no_verified_tax_schedule"}
 modelled=sum(totals)/len(totals)
 residual=modelled-float(observed["value"])
 return {
  "weekStart":start,"weekEnd":end,"matchedDays":len(days),
  "modelledNokPerLitre":round(modelled,4),
  "residualNokPerLitre":round(residual,4),
  "status":"matched_week_proxy"
 }

def calculate_fuel(eia_history,fx_history,ssb=None,as_of=None):
 """EIA USD/gal spot proxy × Norges Bank USD/NOK; SSB is a dated retail anchor."""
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
  target=(date.fromisoformat(latest)-timedelta(days=90)).isoformat()
  prior=_nearest_at_or_before(set(prices)&set(fx),target)
  product_move=currency_move=None
  if prior:
   old_product=prices[prior]/GALLONS_PER_LITRE*fx[prior]
   same_fx=prices[latest]/GALLONS_PER_LITRE*fx[prior]
   product_move=same_fx-old_product
   currency_move=product-same_fx
  observed=(ssb or {}).get(kind,{})
  comparison=_ssb_week_comparison(kind,prices,fx,observed)
  residual=comparison["residualNokPerLitre"]
  result.append({
   "key":kind,"label":label,"benchmark":benchmark,"sourceUrl":source_url,
   "sourceLicense":"U.S. EIA; attribution required","reportedPeriod":latest,
   "usdPerGallon":prices[latest],"usdNok":fx[latest],
   "productNokPerLitre":round(product,4),"roadDutyNokPerLitre":road,
   "co2DutyNokPerLitre":co2,"vatNokPerLitre":round(vat,4),
   "modelledTotalNokPerLitre":round(total,4),
   "taxSharePct":round((road+co2+vat)/total*100,2),
   "productMove90d":round(product_move,4) if product_move is not None else None,
   "currencyMove90d":round(currency_move,4) if currency_move is not None else None,
   "ssbObservedNokPerLitre":observed.get("value"),"ssbMonth":observed.get("month"),
   "ssbComparisonWeekStart":comparison["weekStart"],
   "ssbComparisonWeekEnd":comparison["weekEnd"],
   "ssbComparisonMatchedDays":comparison["matchedDays"],
   "ssbComparisonModelledNokPerLitre":comparison["modelledNokPerLitre"],
   "ssbComparisonResidualNokPerLitre":residual,
   "ssbComparisonStatus":comparison["status"],
   "gapVsSsbNokPerLitre":residual,
   "status":"modelled benchmark, not observed pump price",
   "productNok":round(product,2),"roadTax":road,"co2Tax":co2,"vat":round(vat,2),
   "modelledTotal":round(total,2),"taxShare":round((road+co2+vat)/total*100,1),
   "productMove":round(product_move,2) if product_move is not None else 0,
   "currencyMove":round(currency_move,2) if currency_move is not None else 0,
   "observedNok":observed.get("value"),"observedMonth":observed.get("month"),
   "gapNok":round(residual,2) if residual is not None else None
  })
 market_inputs={}
 market_specs=[
  ("brentUsdBarrel","OIL-BRENT","USD/barrel","U.S. EIA","https://www.eia.gov/dnav/pet/hist/RBRTED.htm"),
  ("gasolineUsdGallon","FUEL-GASOLINE","USD/gallon","U.S. EIA","https://www.eia.gov/dnav/pet/hist/eer_epmru_pf4_y35ny_dpgD.htm"),
  ("heatingOilUsdGallon","FUEL-HEATING-OIL","USD/gallon","U.S. EIA","https://www.eia.gov/dnav/pet/hist/EER_EPD2F_PF4_Y35NY_DPGd.htm"),
  ("henryHubUsdMmbtu","GAS-HENRY-HUB","USD/MMBtu","U.S. EIA","https://www.eia.gov/dnav/ng/hist/rngwhhdD.htm"),
 ]
 for name,key,unit,source,url in market_specs:
  item=_latest_market_input(eia_history.get(key,[]),unit,source,url,as_of)
  if item:market_inputs[name]=item
 fx_item=_latest_market_input(fx_history,"NOK per USD","Norges Bank","https://data.norges-bank.no/api/data/EXR/B.USD.NOK.SP",as_of)
 if fx_item:market_inputs["usdNok"]=fx_item
 return {
  "schema_version":1,"generatedFor":str(as_of or date.today()),
  "provider":"Nordl calculation; EIA + Norges Bank + SSB",
  "taxSchedule":"Norway 2026; Skatteetaten; temporary road-use duty relief represented by effective dates",
  "vatPct":25,
  "attribution":"EIA official spot series; Norges Bank daily middle exchange rates; Statistics Norway table 09654 (CC BY 4.0); Skatteetaten 2026 duty rates.",
  "ssbLicense":"CC BY 4.0",
  "sources":{
   "eia":"https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm",
   "fx":"https://data.norges-bank.no/api/data/EXR/B.USD.NOK.SP",
   "ssb":"https://www.ssb.no/en/statbank/table/09654",
   "tax":"https://www.skatteetaten.no/en/rates/mineral-product-tax/"
  },
  "note":"Latest value is an international refined-product benchmark converted at Norges Bank's daily middle rate with statutory duties and VAT; it is not a Norwegian pump quote. SSB comparison uses only matching market observations from the week containing the 15th. The residual also contains product-grade, geography and market-structure differences; it is not a measured distributor margin.",
  "fuels":result,"marketInputs":market_inputs
 }
