import json,urllib.request
URL="https://data.ssb.no/api/v0/no/table/09654"
CODES={"031":"petrol","035":"diesel"}
def collect(fetch=None,months=13):
 q={"query":[{"code":"PetroleumProd","selection":{"filter":"item","values":list(CODES)}},{"code":"Tid","selection":{"filter":"top","values":[str(months)]}}],"response":{"format":"json-stat2"}}
 if fetch is None:
  req=urllib.request.Request(URL,data=json.dumps(q).encode(),headers={"User-Agent":"Nordl-Energy/1.0 (energy.nordl.dev)","Content-Type":"application/json"})
  with urllib.request.urlopen(req,timeout=30) as r:d=json.loads(r.read())
 else:d=fetch(q)
 dim=d["dimension"];prod=list(dim["PetroleumProd"]["category"]["index"]);times=list(dim["Tid"]["category"]["index"]);values=d["value"]
 if len(values)!=len(prod)*len(times):raise ValueError("Unexpected SSB cell count")
 out={"source":"Statistics Norway table 09654","sourceUrl":"https://www.ssb.no/en/statbank/table/09654","license":"CC BY 4.0","byFuel":{}}
 for i,code in enumerate(prod):
  key=CODES.get(code)
  if key is None:continue
  vals=[values[i*len(times)+j] for j in range(len(times))]
  valid=[(times[j],v) for j,v in enumerate(vals) if type(v) in (int,float)]
  if valid:
   month,value=valid[-1]
   out["byFuel"][key]={"value":round(value,2),"month":month,"history":[{"month":m,"value":v} for m,v in valid]}
 if set(out["byFuel"])!={"petrol","diesel"}:raise ValueError("SSB did not return both fuel products")
 return out