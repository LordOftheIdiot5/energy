"""N53c: bounded, anonymous TED Search API review; notice metadata only."""
import argparse, datetime as dt, json, re, urllib.request
from pathlib import Path
API="https://api.ted.europa.eu/v3/notices/search"
DOC="https://docs.ted.europa.eu/api/latest/search.html"
CPV={
"31170000":"Transformers","31171000":"Liquid dielectric transformers","31172000":"Voltage transformers","31173000":"Instrument transformers","31174000":"Power supply transformers","31213200":"Distribution transformers","31151000":"Static converters","31214000":"Switchgear","31321300":"High-voltage cable","31321500":"Submarine cable"}
TYPES={"can-standard","cn-standard"}
FIELDS=["publication-number","publication-date","notice-type","notice-title","buyer-name","buyer-country","winner-name","winner-country","classification-cpv"]
def strings(value):
    out=[]
    def visit(v,depth):
        if depth>5:raise ValueError("nested field")
        if isinstance(v,str):
            if len(v)>4000:raise ValueError("long field")
            if v.strip() and v.strip() not in out:out.append(v.strip())
        elif isinstance(v,list):
            if len(v)>200:raise ValueError("field bound")
            for x in v:visit(x,depth+1)
        elif isinstance(v,dict):
            if len(v)>50:raise ValueError("language bound")
            for k,x in sorted(v.items(),key=lambda z:(z[0]!="eng",z[0])):visit(x,depth+1)
        elif v is not None:raise ValueError("unexpected field type")
    visit(value,0)
    return out
def one(row,key):
    v=strings(row.get(key))
    if len(v)!=1:raise ValueError("expected single "+key)
    return v[0]
def normalize(payload,start,end):
    total=payload["totalNoticeCount"]
    notices=payload["notices"]
    if type(total) is not int or total<0 or not isinstance(notices,list) or len(notices)>500 or total<len(notices):raise ValueError("response bounds")
    seen=set();rows=[];excluded=0
    for n in notices:
        ident=one(n,"publication-number")
        if not re.fullmatch(r"\d{1,8}-20\d{2}",ident):raise ValueError("invalid publication number "+repr(ident[:40]))
        if ident in seen:raise ValueError("duplicate publication number "+ident)
        seen.add(ident)
        date=one(n,"publication-date")[:10]
        if re.fullmatch(r"\d{8}",date):date=dt.datetime.strptime(date,"%Y%m%d").date().isoformat()
        d=dt.date.fromisoformat(date)
        if not start<=d<=end:raise ValueError("publication window")
        typ=one(n,"notice-type")
        if typ not in TYPES:raise ValueError("notice type")
        codes=sorted(set(strings(n.get("classification-cpv"))))
        matched=sorted(set(codes)&CPV.keys())
        if not matched:
            print("TED_CPV_MISMATCH",json.dumps({"publicationNumber":ident,"classificationCpv":codes[:100],"requested":list(CPV)}),flush=True)
            excluded+=1
            continue
        titles=strings(n.get("notice-title"))
        if not titles:raise ValueError("missing title")
        buyers=strings(n.get("buyer-name"))
        winners=strings(n.get("winner-name")) if typ=="can-standard" else []
        rows.append({"publicationNumber":ident,"publicationDate":d.isoformat(),"noticeType":typ,"title":titles[0],"matchedCpv":matched,"buyerNames":buyers,"buyerCountries":strings(n.get("buyer-country")),"reportedWinnerNames":winners,"reportedWinnerCountries":strings(n.get("winner-country")) if typ=="can-standard" else [],"source":"https://ted.europa.eu/en/notice/-/detail/"+ident})
    return {"totalMatchingNotices":total,"reviewedNotices":len(rows),"excludedUnverifiedCpv":excluded,"returnedNotices":len(notices),"truncated":total>len(notices),"rows":rows}
def acquire_review():
    end=dt.datetime.now(dt.timezone.utc).date()-dt.timedelta(days=1);start=end-dt.timedelta(days=29)
    query="classification-cpv IN ("+" ".join(CPV)+") AND notice-type IN (can-standard cn-standard) AND publication-date>="+start.strftime("%Y%m%d")+" AND publication-date<="+end.strftime("%Y%m%d")+" SORT BY publication-number DESC"
    notices=[];total=None
    for page in range(1,3):
        body={"query":query,"fields":FIELDS,"limit":250,"page":page,"scope":"ALL","paginationMode":"PAGE_NUMBER"}
        req=urllib.request.Request(API,data=json.dumps(body).encode(),headers={"Content-Type":"application/json","User-Agent":"Nordl public procurement research"})
        with urllib.request.urlopen(req,timeout=60) as response:
            raw=response.read(12_000_001)
        if len(raw)>12_000_000:raise ValueError("response limit")
        payload=json.loads(raw);count=payload["totalNoticeCount"];batch=payload["notices"]
        if type(count) is not int or count<0 or not isinstance(batch,list) or len(batch)>250:raise ValueError("page bounds")
        if total is None:total=count
        if total!=count or len(batch)!=min(250,max(0,total-len(notices))):raise ValueError("unstable pagination")
        notices.extend(batch)
        if len(notices)>=total:break
    result=normalize({"totalNoticeCount":total,"notices":notices},start,end)
    if not result["rows"]:raise ValueError("no actual notices in review window")
    return {"schemaVersion":1,"retrievedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"source":API,"documentation":DOC,"windowStart":start.isoformat(),"windowEnd":end.isoformat(),"codes":CPV,"query":query,"notice":"Bounded notice-level sample; hierarchy-expanded search results without exact reviewed CPV codes are excluded and counted. Not exhaustive awards or contract counts. Winner names are as reported in award notices, not verified issuer identities. No contract-value attribution or summation; lots, framework agreements and amendments require separate review.",**result}
PUBLIC_NOTICE="TED published notice metadata, filtered to exact reviewed CPV codes. Notice counts, not unique contracts, lots, values or supplier revenue. Titles, buyer and winner names and contact details are excluded from this public projection. Original notices remain available through source links."
RIGHTS="https://ted.europa.eu/en/legal-notice"
def project_public(d):
    fields=("schemaVersion","retrievedAt","source","documentation","windowStart","windowEnd","codes","totalMatchingNotices","returnedNotices","reviewedNotices","excludedUnverifiedCpv","truncated")
    out={k:d[k] for k in fields}
    out.update(notice=PUBLIC_NOTICE,rights=RIGHTS,rows=[])
    for r in d["rows"]:
        row={k:r[k] for k in ("publicationNumber","publicationDate","noticeType","matchedCpv","source")}
        row["buyerCountries"]=sorted({s for s in r["buyerCountries"] if re.fullmatch(r"[A-Z]{3}",s)})
        out["rows"].append(row)
    validate_public(out)
    return out
def validate_public(d):
    keys={"schemaVersion","retrievedAt","source","documentation","windowStart","windowEnd","codes","totalMatchingNotices","returnedNotices","reviewedNotices","excludedUnverifiedCpv","truncated","notice","rights","rows"}
    if set(d)!=keys or d["schemaVersion"]!=1 or d["source"]!=API or d["documentation"]!=DOC or d["codes"]!=CPV or d["rights"]!=RIGHTS or d["notice"]!=PUBLIC_NOTICE:raise ValueError("publication schema")
    stamp=dt.datetime.fromisoformat(d["retrievedAt"]);start=dt.date.fromisoformat(d["windowStart"]);end=dt.date.fromisoformat(d["windowEnd"])
    if stamp.tzinfo is None or stamp>dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=5) or end>=stamp.date() or (end-start).days!=29:raise ValueError("window provenance")
    total,returned,reviewed,excluded=(d[k] for k in ("totalMatchingNotices","returnedNotices","reviewedNotices","excludedUnverifiedCpv"))
    if not all(type(v) is int and v>=0 for v in (total,returned,reviewed,excluded)) or returned!=min(total,500) or returned!=reviewed+excluded or type(d["truncated"]) is not bool or d["truncated"]!=(total>returned) or not 0<reviewed<=500 or len(d["rows"])!=reviewed:raise ValueError("notice reconciliation")
    seen=set()
    for r in d["rows"]:
        if set(r)!={"publicationNumber","publicationDate","noticeType","matchedCpv","buyerCountries","source"}:raise ValueError("public notice fields")
        ident=r["publicationNumber"]
        if not re.fullmatch(r"\d{1,8}-20\d{2}",ident) or ident in seen or r["source"]!="https://ted.europa.eu/en/notice/-/detail/"+ident:raise ValueError("notice identity")
        seen.add(ident)
        if not start<=dt.date.fromisoformat(r["publicationDate"])<=end or r["noticeType"] not in TYPES:raise ValueError("notice scope")
        codes=r["matchedCpv"];countries=r["buyerCountries"]
        if not codes or sorted(set(codes))!=codes or not set(codes)<=CPV.keys() or sorted(set(countries))!=countries or not all(re.fullmatch(r"[A-Z]{3}",x) for x in countries):raise ValueError("classification or countries")
    return True
def acquire():
    return project_public(acquire_review())
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--out",required=True,type=Path);a=p.parse_args()
    d=acquire();a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(d,ensure_ascii=False,indent=2)+"\n")
    print(json.dumps({k:d[k] for k in ("windowStart","windowEnd","totalMatchingNotices","returnedNotices","reviewedNotices","excludedUnverifiedCpv","truncated")}))
    print("NOTICE_TYPES",json.dumps({t:sum(r["noticeType"]==t for r in d["rows"]) for t in TYPES}))
