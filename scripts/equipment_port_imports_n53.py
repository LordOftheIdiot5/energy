"""N53b: review Census monthly port imports, HS6 equipment categories; no API key."""
import argparse, datetime as dt, hashlib, json, re, tempfile, urllib.request, urllib.error, zipfile
from collections import defaultdict
from pathlib import Path
INDEX="https://www.census.gov/foreign-trade/data/dataproducts.html"
LAYOUT="https://www.census.gov/foreign-trade/reference/products/layouts/dporths6i.html"
CODES={"850421":"Liquid dielectric transformers <=650 kVA","850422":"Liquid dielectric transformers >650 to <=10,000 kVA","850423":"Liquid dielectric transformers >10,000 kVA","850431":"Other transformers <=1 kVA","850432":"Other transformers >1 to <=16 kVA","850433":"Other transformers >16 to <=500 kVA","850434":"Other transformers >500 kVA","850440":"Static converters (broad category; not HVDC-specific)"}
URL_RE=re.compile(r"https://www\.census\.gov/trade/downloads/(20\d{2})/Port/im_hs6_m/PORTHS6MM(\d{2})(0[1-9]|1[0-2])\.ZIP",re.I)
def select_links(html,today):
    eligible={}
    for m in URL_RE.finditer(html):
        year,yy,month=m.groups()
        if year[-2:]!=yy:continue
        d=dt.date(int(year),int(month),1)
        if d>=today.replace(day=1):continue
        eligible[d]=m.group()
    if not eligible:raise ValueError("no published month links")
    return sorted(eligible.items(),reverse=True)
def parse(lines,period):
    totals=defaultdict(lambda:[0,0,0,0]); countries=defaultdict(lambda:[0,0]);ports=defaultdict(lambda:[0,0]);seen=set();count=0;selected=0;excluded=0
    for raw in lines:
        row=raw.rstrip(b"\r\n")
        if not row:continue
        count+=1
        if count>8_000_000 or len(row)!=230:raise ValueError("unexpected record length or count")
        code=row[:6].decode("ascii")
        if code not in CODES:continue
        if row[14:20].decode("ascii")!=period.strftime("%Y%m"):raise ValueError("selected record date mismatch")
        country=row[6:10].decode("ascii");port=row[10:14].decode("ascii")
        if not re.fullmatch(r"\d{4}",country) or not re.fullmatch(r"\d{4}",port):raise ValueError("country/port identifier")
        if country=="0000" or port=="0000":
            excluded+=1;continue
        key=(code,country,port)
        if key in seen:raise ValueError("duplicate selected port/country record")
        seen.add(key)
        fields=[]
        for start in range(20,125,15):
            token=row[start:start+15].strip()
            if not token.isdigit():raise ValueError("invalid numeric field")
            fields.append(int(token))
        value,air,airwt,vessel,veswt,container,cntwt=fields
        if air+vessel>value or container>vessel or cntwt>veswt:raise ValueError("transport components exceed total")
        for i,v in enumerate((value,air,vessel,container)):totals[code][i]+=v
        for group,k in ((countries,(code,country)),(ports,(code,port))):
            group[k][0]+=value;group[k][1]+=1
        selected+=1
    if not selected or len(totals)!=len(CODES):raise ValueError("incomplete selected categories")
    return {"period":period.isoformat(),"sourceRows":count,"selectedRows":selected,"excludedAggregateRows":excluded,"categories":[{"hs6":k,"label":CODES[k],"reportedPortValueUSD":v[0],"airValueUSD":v[1],"vesselValueUSD":v[2],"containerizedVesselValueUSD":v[3],"origins":[{"countryCode":cc,"valueUSD":a[0],"records":a[1]} for (code,cc),a in sorted(countries.items()) if code==k],"ports":[{"portCode":p,"valueUSD":a[0],"records":a[1]} for (code,p),a in sorted(ports.items()) if code==k]} for k,v in sorted(totals.items())]}
def validate_public(d):
    expected={"schemaVersion","retrievedAt","source","layout","sourceSha256","sourceBytes","notice","period","sourceRows","selectedRows","excludedAggregateRows","categories"}
    if set(d)!=expected or d["schemaVersion"]!=1 or d["layout"]!=LAYOUT or not isinstance(d["notice"],str):raise ValueError("publication schema")
    period=dt.date.fromisoformat(d["period"]);stamp=dt.datetime.fromisoformat(d["retrievedAt"])
    if stamp.tzinfo is None or stamp>dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=5) or period.day!=1 or period>=stamp.date().replace(day=1):raise ValueError("period provenance")
    m=URL_RE.fullmatch(d["source"])
    if not m or m.groups()!=(str(period.year),period.strftime("%y"),period.strftime("%m")) or not re.fullmatch(r"[a-f0-9]{64}",d["sourceSha256"]):raise ValueError("source provenance")
    def uint(v):return type(v) is int and v>=0
    if not all(uint(d[k]) for k in ("sourceRows","selectedRows","excludedAggregateRows","sourceBytes")) or not 0<d["sourceBytes"]<=350_000_000 or not 0<d["selectedRows"]<=d["sourceRows"]<=8_000_000 or d["selectedRows"]+d["excludedAggregateRows"]>d["sourceRows"]:raise ValueError("source counts")
    rows=d["categories"]
    if len(rows)!=len(CODES) or {r["hs6"] for r in rows}!=set(CODES):raise ValueError("categories")
    n=0
    for r in rows:
        if set(r)!={"hs6","label","reportedPortValueUSD","airValueUSD","vesselValueUSD","containerizedVesselValueUSD","origins","ports"} or r["label"]!=CODES[r["hs6"]]:raise ValueError("category schema")
        v,a,s,c=(r[k] for k in ("reportedPortValueUSD","airValueUSD","vesselValueUSD","containerizedVesselValueUSD"))
        if not all(uint(x) for x in (v,a,s,c)) or a+s>v or c>s:raise ValueError("transport reconciliation")
        counts=[]
        for key,ident in (("origins","countryCode"),("ports","portCode")):
            group=r[key]
            if not isinstance(group,list) or not 1<=len(group)<=10000:raise ValueError("group bound")
            ids=set()
            for g in group:
                if set(g)!={ident,"valueUSD","records"} or not re.fullmatch(r"\d{4}",g[ident]) or g[ident]=="0000" or g[ident] in ids or not uint(g["valueUSD"]) or not uint(g["records"]) or not g["records"]:raise ValueError("group identity or value")
                ids.add(g[ident])
            if sum(g["valueUSD"] for g in group)!=v:raise ValueError("group value reconciliation")
            counts.append(sum(g["records"] for g in group))
        if counts[0]!=counts[1]:raise ValueError("group record reconciliation")
        n+=counts[0]
    if n!=d["selectedRows"]:raise ValueError("selected record reconciliation")
    return True

def acquire():
    ua={"User-Agent":"Nordl public statistics research"}
    with urllib.request.urlopen(urllib.request.Request(INDEX,headers=ua),timeout=30) as resp:
        html=resp.read(4_000_001)
    if len(html)>4_000_000:raise ValueError("index bound")
    links=select_links(html.decode("utf-8"),dt.datetime.now(dt.timezone.utc).date())
    h=hashlib.sha256()
    with tempfile.TemporaryFile() as temp:
        for period,url in links[:4]:
            print("CENSUS_PORT_CANDIDATE",period.isoformat(),url,flush=True)
            try:
                response=urllib.request.urlopen(urllib.request.Request(url,headers=ua),timeout=120)
                break
            except urllib.error.HTTPError as error:
                if error.code!=404:raise
                print("CENSUS_PORT_NOT_POSTED",period.isoformat(),flush=True)
        else:raise ValueError("No accessible file among four latest linked months")
        with response as resp:
            size=0
            while chunk:=resp.read(1024*1024):
                size+=len(chunk)
                if size>350_000_000:raise ValueError("compressed bound")
                h.update(chunk);temp.write(chunk)
        temp.seek(0)
        with zipfile.ZipFile(temp) as z:
            print("CENSUS_ARCHIVE_MEMBERS",json.dumps([{"name":i.filename,"bytes":i.file_size} for i in z.infolist()[:20]]),flush=True)
            expected={prefix+period.strftime("%y%m")+".TXT" for prefix in ("DPORTHS6I","PORTHS6MM")}
            members=[i for i in z.infolist() if Path(i.filename).name.upper() in expected]
            if len(members)!=1 or members[0].file_size>1_900_000_000:raise ValueError("archive member or bound")
            with z.open(members[0]) as stream:d=parse(stream,period)
    return {"schemaVersion":1,"retrievedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"source":url,"layout":LAYOUT,"sourceSha256":h.hexdigest(),"sourceBytes":size,"notice":"Census general imports by port of unlading and origin. Reported selected port/country records, not independently reconciled national totals; no importer or supplier identity. Containerized vessel value is a subset of vessel value. USD, not units or physical equipment capacity.",**d}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--out",required=True,type=Path);a=p.parse_args()
    d=acquire();validate_public(d);a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(d,indent=2)+"\n")
    print(json.dumps({k:d[k] for k in ("period","sourceRows","selectedRows","excludedAggregateRows","sourceBytes","sourceSha256")}))
    print(json.dumps([{k:r[k] for k in ("hs6","reportedPortValueUSD","vesselValueUSD")} for r in d["categories"]]))
