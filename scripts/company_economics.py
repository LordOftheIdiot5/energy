"""Physical energy-margin models. Inputs must carry provider/date/rights provenance."""
from __future__ import annotations
import math
def _valid(x):
 return type(x) in (int,float) and math.isfinite(x)
def _check(inputs,keys):
 for k in keys:
  if not _valid(inputs.get(k)) or (k!="powerEurMwh" and inputs[k]<=0):raise ValueError("Missing or invalid input: "+k)
 meta=inputs.get("provenance")
 if not isinstance(meta,dict) or not meta.get("provider") or not meta.get("observedAt") or not meta.get("license"):
  raise ValueError("Market input provenance required")
 return meta
def calculate(inputs):
 """Return only physically defined spreads; no company forecasts or share-price claims."""
 out=[];power=inputs.get("powerEurMwh")
 if power is not None and not _valid(power):raise ValueError("Invalid power price")
 if all(k in inputs for k in ("aluminiumUsdTonne","powerEurMwh","eurUsd")):
  meta=_check(inputs,("aluminiumUsdTonne","powerEurMwh","eurUsd"))
  elec=inputs["powerEurMwh"]*inputs["eurUsd"]*14.0
  out.append({"key":"aluminium-smelter","name":"Indicative aluminium smelter contribution","value":round(inputs["aluminiumUsdTonne"]-elec,2),"unit":"USD/tonne","parts":[{"label":"Aluminium benchmark","value":inputs["aluminiumUsdTonne"],"unit":"USD/tonne"},{"label":"Electricity at 14 MWh/tonne","value":-round(elec,2),"unit":"USD/tonne"}],"assumption":"14 MWh per tonne; excludes alumina, carbon, labour, premiums, hedges and contract power.","provenance":meta})
 if all(k in inputs for k in ("powerEurMwh","ttfEurMwh","ccgtEfficiency")):
  _check(inputs,("powerEurMwh","ttfEurMwh","ccgtEfficiency"))
  eff=inputs["ccgtEfficiency"]
  if not 0.3<=eff<=0.75:raise ValueError("CCGT efficiency outside reviewed 30–75% range")
  fuel=inputs["ttfEurMwh"]/eff
  carbon=inputs.get("carbonEurTonne",0)
  if not _valid(carbon) or carbon<0:raise ValueError("Invalid carbon price")
  carbon_cost=carbon*0.202/eff
  out.append({"key":"gas-spark-spread","name":"Gas CCGT clean spark spread","value":round(inputs["powerEurMwh"]-fuel-carbon_cost,2),"unit":"EUR/MWh electric","parts":[{"label":"Power","value":inputs["powerEurMwh"],"unit":"EUR/MWh"},{"label":"Gas fuel at stated efficiency","value":-round(fuel,2),"unit":"EUR/MWh"},{"label":"Carbon at 0.202 t/MWh thermal (illustrative LHV)","value":-round(carbon_cost,2),"unit":"EUR/MWh"}],"assumption":f"CCGT efficiency {eff:.0%}; excludes start costs, balancing, transport and hedging.","provenance":inputs["provenance"]})
 if all(k in inputs for k in ("crudeUsdBarrel","gasolineUsdGallon","heatingOilUsdGallon")):
  _check(inputs,("crudeUsdBarrel","gasolineUsdGallon","heatingOilUsdGallon"))
  petrol=inputs["gasolineUsdGallon"]*42;distillate=inputs["heatingOilUsdGallon"]*42
  product=(2*petrol+distillate)/3
  out.append({"key":"refining-321","name":"Indicative 3:2:1 refining crack","value":round(product-inputs["crudeUsdBarrel"],2),"unit":"USD/barrel","parts":[{"label":"Two gasoline + one distillate","value":round(product,2),"unit":"USD/barrel"},{"label":"Crude benchmark","value":-inputs["crudeUsdBarrel"],"unit":"USD/barrel"}],"assumption":"Benchmark proxy only; excludes refinery yield, energy, freight, quality differentials and operating costs.","provenance":inputs["provenance"]})
 return {"schema_version":1,"status":"indicative physical benchmark models","margins":out,"notice":"Not issuer earnings, forecasts or traded spreads. Each calculation is conditional on source coverage and disclosed assumptions."}