"""Candidate five-series publication gate; existing two-series policy unchanged."""
import datetime,math
SPECS={
"eia:RBRTE":("USD/barrel","pet/hist/RBRTED.htm"),
"eia:RWTC":("USD/barrel","pet/hist/RWTCd.htm"),
"eia:RNGWHHD":("USD/MMBtu","ng/hist/rngwhhdD.htm"),
"eia:HEATING-OIL":("USD/gallon","pet/hist/EER_EPD2F_PF4_Y35NY_DPGd.htm"),
"eia:GASOLINE":("USD/gallon","pet/hist/eer_epmru_pf4_y35ny_dpgD.htm")}
FIELDS=("key","provider","label","unit","country","frequency","period","value","sourceUrl","license","observedAt")
def project(d):
 today=datetime.datetime.now(datetime.timezone.utc).date()
 stamp=datetime.datetime.fromisoformat(d["generated"].replace("Z","+00:00"))
 if stamp.tzinfo is None:raise ValueError("Missing timezone")
 rows=d["series"]
 if len(rows)!=5 or {r["key"] for r in rows}!=set(SPECS):raise ValueError("Series set")
 out=[]
 for r in rows:
  unit,path=SPECS[r["key"]]
  if r["provider"]!="eia" or r["unit"]!=unit or r["sourceUrl"]!="https://www.eia.gov/dnav/"+path or r["frequency"]!="business_day" or r["license"]!="Source: U.S. Energy Information Administration (EIA); attribution required":raise ValueError("Provenance")
  retrieved=datetime.datetime.fromisoformat(r["observedAt"].replace("Z","+00:00"))
  if retrieved.tzinfo is None or retrieved>stamp:raise ValueError("Retrieval timestamp")
  h=[];last=None
  for x in r["history"]:
   day=datetime.date.fromisoformat(x["date"]);v=x["value"]
   if day>today or (last is not None and day<=last) or type(v) not in (int,float) or not math.isfinite(v):raise ValueError("History")
   last=day;h.append({"date":day.isoformat(),"value":v})
  if not h or r["period"]!=h[-1]["date"] or r["value"]!=h[-1]["value"]:raise ValueError("Latest mismatch")
  out.append({**{k:r[k] for k in FIELDS},"history":h})
 result={"generated":d["generated"],"notice":"Official EIA spot observations; dated, not futures or live quotes.","series":out}
 fx=d.get("eurUsd")
 if fx is not None:
  if fx.get("source")!="ECB via Nordl Market Data":raise ValueError("FX provenance")
  history=[];last=None
  for x in fx["history"]:
   day=datetime.date.fromisoformat(x["date"]);v=x["value"]
   if day>today or (last is not None and day<=last) or type(v) not in (int,float) or not math.isfinite(v) or v<=0:raise ValueError("FX history")
   history.append({"date":day.isoformat(),"value":v});last=day
  if not history or len(history)>10000:raise ValueError("FX coverage")
  result["eurUsd"]={"source":fx["source"],"history":history}
 return result