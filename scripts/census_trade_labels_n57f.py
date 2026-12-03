"""Official Census Schedule C/D label lookup for import observations.
Current directory names, not historical geographic classifications.
"""
import argparse,datetime as dt,hashlib,json,re
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request,urlopen
ROOT=Path(__file__).resolve().parents[1]
SOURCES={"countries":"https://www.census.gov/foreign-trade/schedules/c/countrycodes.html","ports":"https://www.census.gov/foreign-trade/schedules/d/distcode.html"}
NOTICE="Current Census Schedule C country and Schedule D port descriptions. Customs ports include land and air facilities; these labels are not maritime routes or historical jurisdiction assertions. Unmatched codes remain unlabelled."
class Rows(HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=="tr":self.row=[];self.cell=None
        elif tag in ("td","th") and self.row is not None:self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ("td","th") and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()));self.cell=None
        elif tag=="tr" and self.row is not None:self.rows.append(self.row);self.row=None;self.cell=None
def parse(raw,kind):
    p=Rows();p.feed(raw.decode("utf-8-sig"));out={}
    for row in p.rows:
        if len(row)!=3:continue
        name,code,extra=row
        if not re.fullmatch(r"[0-9]{4}",code):continue
        if kind=="countries" and not re.fullmatch(r"[A-Z]{2}",extra):continue
        if kind=="ports" and extra.casefold()!="port":continue
        if not name or len(name)>160 or any(ord(c)<32 for c in name):raise ValueError("name bounds")
        if code in out and out[code]!=name:raise ValueError("conflicting directory code")
        out[code]=name
    return dict(sorted(out.items()))
def validate(d):
    if set(d)!={"schemaVersion","retrievedAt","sources","notice","countries","ports"} or d["schemaVersion"]!=1 or d["notice"]!=NOTICE:raise ValueError("schema")
    t=dt.datetime.fromisoformat(d["retrievedAt"])
    if t.tzinfo is None or t>dt.datetime.now(dt.timezone.utc)+dt.timedelta(minutes=5):raise ValueError("retrieval")
    if set(d["sources"])!=set(SOURCES):raise ValueError("sources")
    for kind,url in SOURCES.items():
        meta=d["sources"][kind];rows=d[kind]
        if set(meta)!={"url","sha256","bytes"} or meta["url"]!=url or not re.fullmatch(r"[a-f0-9]{64}",meta["sha256"]) or type(meta["bytes"]) is not int or not 0<meta["bytes"]<=4*1024*1024:raise ValueError("source provenance")
        if not isinstance(rows,dict) or not (150 if kind=="countries" else 250)<=len(rows)<=1500:raise ValueError("directory size")
        for code,name in rows.items():
            if not re.fullmatch(r"[0-9]{4}",code) or not isinstance(name,str) or not 0<len(name)<=160 or any(ord(c)<32 for c in name):raise ValueError("directory entry")
    if d["countries"].get("1220")!="Canada" or d["countries"].get("2010")!="Mexico" or d["ports"].get("0101","").upper()!="PORTLAND, ME":raise ValueError("directory sentinel")
    return True
def acquire(fetch=None):
    if fetch is None:
        def fetch(url):
            with urlopen(Request(url,headers={"User-Agent":"Nordl Energy public trade research (+https://energy.nordl.dev/)","Accept-Encoding":"identity"}),timeout=45) as r:
                if r.geturl()!=url or r.status!=200:raise ValueError("source response")
                raw=r.read(4*1024*1024+1)
            if not 0<len(raw)<=4*1024*1024:raise ValueError("source bound")
            return raw
    d={"schemaVersion":1,"retrievedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"sources":{},"notice":NOTICE}
    for kind,url in SOURCES.items():
        raw=fetch(url);d[kind]=parse(raw,kind);d["sources"][kind]={"url":url,"sha256":hashlib.sha256(raw).hexdigest(),"bytes":len(raw)}
    validate(d);return d
def coverage(d,imports):
    countries={r["countryCode"] for c in imports["categories"] for r in c["origins"]}
    ports={r["portCode"] for c in imports["categories"] for r in c["ports"]}
    return {k:{"total":len(ids),"matched":len(ids & d[k].keys()),"unmatched":sorted(ids-d[k].keys())} for k,ids in (("countries",countries),("ports",ports))}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--out",type=Path,required=True);a=p.parse_args()
    d=acquire();a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(d,ensure_ascii=False,indent=2)+"\n")
    print("CENSUS_LABELS "+json.dumps({"countries":len(d["countries"]),"ports":len(d["ports"]),"importCoverage":coverage(d,json.loads((ROOT/"data/equipment-port-imports-v1.json").read_text()))}),flush=True)
