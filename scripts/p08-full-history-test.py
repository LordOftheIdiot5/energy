import os,datetime
from nordl_market_export import export,client
from nordl_eia_reference import build
from nordl_eia_policy import project
d=export(client(os.environ.get("ENERGY_READ_TOKEN")))
expected={"FX-USD-NOK":("norges-bank","NOK per USD"),"FX-EUR-NOK":("norges-bank","NOK per EUR"),"FX-EUR-GBP":("ecb","GBP per EUR")}
for r in d["catalogue"]:
 if r["series_id"] in expected:
  source,unit=expected[r["series_id"]]
  assert r["source_id"]==source and r["unit"]==unit and r["frequency"]=="business_day","FX metadata mismatch"
for k,v in d["history"].items():
 assert len(v)>=2400 and v[-1]["observation_date"].startswith("2017-"),"Historical coverage below baseline"
 print(k,len(v),v[-1]["observation_date"],v[0]["observation_date"])
p=project(build(d,datetime.datetime.now(datetime.timezone.utc).date()))
assert project(p)==p
print("PASS five-series publication projection",sum(len(r["history"]) for r in p["series"]))
print("PASS total observations",sum(map(len,d["history"].values())))