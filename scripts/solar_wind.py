"""Renewables projection of separately validated, already public inventories."""
import json
import math
import hashlib
from collections import defaultdict
from pathlib import Path
from eia_publication import check as check_eia
from global_assets import validate as check_wri

def technology(value):
    v = str(value).strip().lower()
    if v in ("solar", "solar photovoltaic", "solar pv", "solar photovoltaics", "solar thermal", "solar thermal with energy storage", "solar thermal without energy storage"):
        return "Solar"
    if v in ("wind", "onshore wind", "offshore wind", "wind onshore", "wind offshore", "onshore wind turbine", "offshore wind turbine"):
        return "Wind"
    return None

def aggregate(rows, region, tech, status, capacity):
    groups = defaultdict(lambda: {"records": 0, "known_mw": 0.0, "missing_mw": 0})
    for row in rows:
        t = technology(row.get(tech))
        if not t:
            continue
        key = (row.get(region) or "Not reported", t, row.get(status) or "Not classified" if status else "Historical reference")
        g = groups[key]
        g["records"] += 1
        mw = row.get(capacity)
        if mw is None:
            g["missing_mw"] += 1
        elif type(mw) not in (int,float) or not math.isfinite(mw) or mw < 0:
            raise ValueError("Invalid reported renewable capacity")
        else:
            g["known_mw"] += mw
    if not groups:
        raise ValueError("Empty renewable source")
    return [dict(region=k[0], technology=k[1], status=k[2], **g) for k,g in sorted(groups.items())]

def project(data_dir):
    root = Path(data_dir)
    def load(name):
        return json.loads((root/name).read_text(encoding="utf-8"))
    wri = check_wri(load("global-plants-wri-v130.json"))
    eia = load("eia860m-generators-v1.json")
    check_eia(eia)
    uk = load("uk-repd-projects-v1.json")
    # UK REPD is validated by build_public_site before this projection.
    if uk.get("release") != "2026-10" or uk.get("source_sha256") != "48e76c49f33a1090e78108d1ea9bfe689b35963ea3be1bb4f6516d038a5ff862":
        raise ValueError("Unapproved REPD release")
    return {"schema_version":1,"sources":[
        {"id":"wri","label":"World · historical plant inventory","release":"2021 / v1.3.0","source":wri["source"],"rights":wri["license"],"attribution":wri["attribution"],"scope":"Historical mapped power plants; not current operating capacity. Geography = country.","default_status":"Historical reference","rows":aggregate(wri["rows"],"country_name","fuel",None,"capacity_mw")},
        {"id":"eia","label":"United States · generator inventory","release":eia["release"],"source":eia["source"],"rights":eia["rights"],"attribution":eia["attribution"],"scope":"Preliminary EIA mapped generator units, including Puerto Rico; inventory category is not independently verified operation. Geography = state/territory.","default_status":"operating","rows":aggregate(eia["rows"],"state","technology","inventory","nameplate_mw")},
        {"id":"repd","label":"Great Britain · project register","release":uk["release"],"source":uk["source"],"rights":uk["license"],"attribution":uk["attribution"],"scope":"Mapped DESNZ planning records by reported development status; capacity is not actual output. Geography = country.","default_status":"Operational" if any(r.get("status")=="Operational" and technology(r.get("technology")) for r in uk["rows"]) else "", "rows":aggregate(uk["rows"],"country","technology","status","reported_mw")}
    ]}

def places(data_dir,document,out):
    """Build per-geography partitions from the same approved mapped inventory.
    No extra data rights or cross-source deduplication are assumed."""
    root=Path(data_dir)
    def load(name):return json.loads((root/name).read_text(encoding="utf-8"))
    wri=check_wri(load("global-plants-wri-v130.json"))
    eia=load("eia860m-generators-v1.json");check_eia(eia)
    uk=load("uk-repd-projects-v1.json")
    configs=[
      ("wri",wri["rows"],"country_name","fuel",None,"capacity_mw","name","geometry"),
      ("eia",eia["rows"],"state","technology","inventory","nameplate_mw","plant","coordinates"),
      ("repd",uk["rows"],"country","technology","status","reported_mw","name","geometry"),
    ]
    out.mkdir(parents=True,exist_ok=True)
    for ident,raw,region,tech,status,mw,name,geo in configs:
        s=next(x for x in document["sources"] if x["id"]==ident)
        groups=defaultdict(list)
        for r in raw:
            t=technology(r.get(tech))
            if not t:continue
            g=r.get(region) or "Not reported"
            point=r[geo]
            if len(point)!=2 or not all(type(v) in (int,float) and math.isfinite(v) for v in point) or abs(point[0])>180 or abs(point[1])>90 or not r.get(name) or not r.get("id"):raise ValueError("Invalid place")
            groups[g].append({"id":r["id"],"name":r[name],"technology":t,"status":(r.get(status) or "Not classified") if status else "Historical reference","mw":r.get(mw),"coordinates":point})
        s["geographies"]=[]
        for g,rows in sorted(groups.items()):
            # Reconcile the exact records and quantities with the published aggregates.
            actual=aggregate(rows,"region","technology","status","mw")
            # All place rows omit the redundant region field; compare per-group metrics.
            expected=[r for r in s["rows"] if r["region"]==g]
            key=lambda r:(r["technology"],r["status"],r["records"],r["missing_mw"],round(r["known_mw"],6))
            if sorted(map(key,actual))!=sorted(map(key,expected)) or len({r["id"] for r in rows})!=len(rows):raise ValueError("Place inventory mismatch")
            slug=ident+"-"+hashlib.sha256(g.encode()).hexdigest()[:16]+".json"
            doc={"schema_version":1,"source_id":ident,"region":g,"release":s["release"],"rows":sorted(rows,key=lambda r:(r["name"].casefold(),r["id"]))}
            raw_bytes=(json.dumps(doc,ensure_ascii=False,allow_nan=False,separators=(",",":"))+"\\n").encode()
            (out/slug).write_bytes(raw_bytes)
            s["geographies"].append({"region":g,"path":"data/renewable-places/"+slug,"records":len(rows)})
    return document

def stage(data_dir,out):
    d=places(data_dir,project(data_dir),Path(out).parent/"renewable-places")
    Path(out).write_text(json.dumps(d,ensure_ascii=False,allow_nan=False,separators=(",",":"))+"\n",encoding="utf-8")
