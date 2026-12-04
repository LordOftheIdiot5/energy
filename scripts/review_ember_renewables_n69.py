"""Read-only Ember official new-format CSV review. No publication or raw artifact."""
import csv,hashlib,io,json,re
from collections import Counter,defaultdict
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
from datetime import datetime,timezone
BASE="https://files.ember-energy.org/public-downloads/generation/outputs/"
FILES={"yearly":BASE+"release_generation_yearly_global.csv","monthly":BASE+"release_generation_monthly_global.csv"}
MAX=100_000_000
def review(kind,url):
    with urlopen(Request(url,headers={"User-Agent":"Nordl Energy research (https://energy.nordl.dev/)","Accept-Encoding":"identity"}),timeout=90) as r:
        if r.status!=200 or urlsplit(r.geturl()).hostname not in ("files.ember-energy.org","storage.googleapis.com"):raise ValueError("unexpected source")
        raw=r.read(MAX+1);modified=r.headers.get("Last-Modified")
    if not 0<len(raw)<=MAX:raise ValueError("source size")
    reader=csv.DictReader(io.StringIO(raw.decode("utf-8-sig"),newline=""))
    headers=reader.fieldnames
    if not headers or len(headers)!=len(set(headers)) or not {"Area","Electricity source","Generation (TWh)"}.issubset(headers):raise ValueError("changed headers: "+str(headers))
    print("EMBER_HEADER "+json.dumps({"kind":kind,"headers":headers,"sourceLastModified":modified,"sourceSha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}),flush=True)
    total=0;labels=Counter();geos=defaultdict(set);samples=[];types=defaultdict(set);nulls=Counter()
    for r in reader:
        total+=1
        if total>1_500_000 or None in r:raise ValueError("invalid or oversized csv")
        labels[r["Electricity source"]]+=1
        if r["Electricity source"].casefold() not in ("wind","solar"):continue
        for k in headers:
            if k in ("Area type","Area Type","Is aggregate","Is aggregated source","Year","Month","Date","Area code","ISO 3 code","Continent"):
                if k not in ("Year","Month","Date","Area code","ISO 3 code"):types[k].add(r[k])
            if not r[k]:nulls[k]+=1
        geos[r["Electricity source"]].add(r["Area"])
        if len(samples)<3:samples.append(r)
    if not geos or total<1000:raise ValueError("unexpected coverage")
    print("EMBER_REVIEW "+json.dumps({"kind":kind,"sourceRows":total,"sourceLabels":dict(labels),"geoCounts":{k:len(v) for k,v in geos.items()},"categories":{k:sorted(v)[:40] for k,v in types.items()},"nulls":dict(nulls),"samples":samples},ensure_ascii=False),flush=True)
if __name__=="__main__":
    for kind,url in FILES.items():review(kind,url)
