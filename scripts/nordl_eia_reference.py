import json,sys,pathlib,datetime,importlib.util
p=pathlib.Path(__file__).parent
s=importlib.util.spec_from_file_location("projection",p/"nordl_eia_projection.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
KEYS={"OIL-BRENT":"eia:RBRTE","OIL-WTI":"eia:RWTC","GAS-HENRY-HUB":"eia:RNGWHHD","FUEL-HEATING-OIL":"eia:HEATING-OIL","FUEL-GASOLINE":"eia:GASOLINE"}
def build(data,today):
 cat={r["series_id"]:r for r in data["catalogue"]}
 result=m.project(cat,data["history"],today)
 if len(result["series"])!=5:raise ValueError("Missing exact source contract")
 for row in result["series"]:
  key=row["key"];history=data["history"][key]
  latest=max(history,key=lambda x:x["observation_date"])
  stamp=latest.get("retrieved_at")
  if not isinstance(stamp,str):raise ValueError("Missing retrieval provenance")
  datetime.datetime.fromisoformat(stamp.replace("Z","+00:00"))
  row.update(key=KEYS[key],observedAt=stamp,license="Source: U.S. Energy Information Administration (EIA); attribution required")
 return dict(generated=datetime.datetime.now(datetime.timezone.utc).isoformat(),notice="Dated official spot observations; not futures or live quotes.",series=result["series"])
