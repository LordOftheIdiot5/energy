import os,sys
from datetime import date
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from nordl_market_export import export,client
from nordl_eia_reference import build
from fuel_economics import calculate_fuel
from ssb_fuel import collect
from publication_policy import project_fuel
token=os.environ.get("ENERGY_READ_TOKEN")
if not token:raise SystemExit("ENERGY_READ_TOKEN missing")
data=export(client(token))
ref=build(data,date.today())
assert len(ref["series"])==5
assert len(data["history"].get("FX-USD-NOK",[]))>=2000
ssb=collect()
fuel=calculate_fuel(data["history"],data["history"]["FX-USD-NOK"],ssb["byFuel"])
public=project_fuel(fuel)
assert {r["key"] for r in public["fuels"]}=={"petrol","diesel"}
for r in public["fuels"]:
 assert r["reportedPeriod"] and r["ssbObservedNokPerLitre"] is not None
 print(r["key"],"EIA",r["reportedPeriod"],"SSB",r["ssbMonth"],r["ssbObservedNokPerLitre"],"modelled",r["modelledTotalNokPerLitre"])
print("PASS live Market API (5 EIA + USD/NOK), SSB 09654, tax model and publication allowlist")
