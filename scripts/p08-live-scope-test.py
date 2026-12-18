import os,json,urllib.request,urllib.error
BASE="https://market-api.nordl.dev"
IDS=["OIL-BRENT","OIL-WTI","GAS-HENRY-HUB","FUEL-HEATING-OIL","FUEL-GASOLINE","FX-USD-NOK","FX-EUR-NOK","FX-EUR-GBP"]
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs): return None
def main():
 token=os.environ.get("ENERGY_READ_TOKEN")
 if not token: raise SystemExit("Missing service credential")
 opener=urllib.request.build_opener(NoRedirect())
 def check(path,status,method="GET",auth=True):
  req=urllib.request.Request(BASE+path,method=method,headers={"User-Agent":"Nordl-Energy-API/1.0","Accept":"application/json",**({"Authorization":"Bearer "+token} if auth else {})})
  try:
   with opener.open(req,timeout=15) as r: actual=r.status; body=r.read(1048577)
  except urllib.error.HTTPError as e:
   actual=e.code;body=b""
   print("Diagnostic:", actual, "content-type", e.headers.get("Content-Type"), "cf-ray", e.headers.get("CF-Ray"), "server", e.headers.get("Server"))
   raw=e.read(4096)
   try: print("Worker error:", json.loads(raw).get("error", "unknown"))
   except (ValueError,AttributeError): print("Non-JSON rejection; challenge marker:", b"challenge" in raw.lower(), "error 1010:", b"1010" in raw)
  if actual!=status: raise RuntimeError(f"Unexpected status {actual}, expected {status}: {path}")
  print(f"PASS {method} {path}: {actual}")
  return json.loads(body) if actual==200 else None
 from urllib.parse import urlencode
 rows=check("/api/v1/batch/latest?"+urlencode([("series",i) for i in IDS]),200)["items"]
 assert len(rows)==8 and {r["series_id"] for r in rows}==set(IDS)
 for i in IDS:
  rows=check("/api/v1/history?"+urlencode({"series":i,"limit":2}),200)["items"]
  assert len(rows)==2 and all(r["series_id"]==i for r in rows)
 check("/api/v1/catalogue",403)
 check("/api/v1/history?series=OTHER",403)
 check("/api/v1/batch/latest?series=OIL-BRENT&series=OTHER",403)
 check("/api/v1/history?series=OIL-BRENT",403,"POST")
 check("/collect",401,"POST")
 check("/api/v1/history?series=OIL-BRENT",401,auth=False)
if __name__=="__main__": main()