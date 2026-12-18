"""Private bounded server-side market export. No publication or collection."""
import os,json,urllib.request,urllib.parse,datetime,math,pathlib,importlib.util
BASE="https://market-api.nordl.dev"
IDS=["OIL-BRENT","OIL-WTI","GAS-HENRY-HUB","FUEL-HEATING-OIL","FUEL-GASOLINE","FX-USD-NOK","FX-EUR-NOK","FX-EUR-GBP"]
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
def client(token):
 if not token:raise ValueError("Missing read credential")
 opener=urllib.request.build_opener(NoRedirect())
 def read(path,params):
  req=urllib.request.Request(BASE+path+"?"+urllib.parse.urlencode(params),headers={"Authorization":"Bearer "+token,"User-Agent":"Nordl-Energy-API/1.0","Accept":"application/json"})
  with opener.open(req,timeout=15) as r:
   raw=r.read(1048577)
  if len(raw)>1048576:raise ValueError("Response too large")
  rows=json.loads(raw)["items"]
  if not isinstance(rows,list):raise ValueError("Invalid response")
  return rows
 return read
def export(read,ids=None):
 ids=IDS if ids is None else list(ids)
 params=[("series",i) for i in ids]
 cat=read("/api/v1/batch/latest",params)
 if len(cat)!=len(ids) or {r["series_id"] for r in cat}!=set(ids):raise ValueError("Incomplete catalogue")
 hist={}
 for i in ids:
  rows=[];seen=set();last=None
  for offset in range(0,10000,500):
   page=read("/api/v1/history",[("series",i),("limit",500),("offset",offset)])
   if len(page)>500:raise ValueError("Invalid page size")
   for r in page:
    d=datetime.date.fromisoformat(r["observation_date"]);v=r["value"]
    if r["series_id"]!=i or d in seen or (last is not None and d>=last) or d>datetime.datetime.now(datetime.timezone.utc).date() or type(v) not in (int,float) or not math.isfinite(v):raise ValueError("Invalid history")
    seen.add(d);last=d;rows.append(r)
   if len(page)<500:break
  else:raise ValueError("History exceeds bound")
  m=next(r for r in cat if r["series_id"]==i)
  if not rows or rows[0]["observation_date"]!=m["observation_date"] or rows[0]["value"]!=m["value"]:raise ValueError("Latest mismatch")
  hist[i]=rows
 after=read("/api/v1/batch/latest",params)
 if sorted(cat,key=lambda r:r["series_id"])!=sorted(after,key=lambda r:r["series_id"]):raise ValueError("Snapshot changed; retry next run")
 return {"catalogue":cat,"history":hist}
if __name__=="__main__":
 d=export(client(os.environ.get("ENERGY_READ_TOKEN")))
 print(json.dumps({k:len(v) for k,v in d["history"].items()}))