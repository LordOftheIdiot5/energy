import datetime as dt,math,re
from urllib.parse import urlsplit
NOTICE="Issuer-reported project milestones and future targets. Different capacities, dates and currencies cannot be added. No completed output, exact coordinates, orders or supplier contracts inferred."
HOSTS={"www.hitachienergy.com","americas.hammondpowersolutions.com","investors.nkt.com","nahp.ls-electric.com","www.clevelandcliffs.com","www.siemens-energy.com"}
STATUSES={"announced","groundbreaking_reported","lease_signed","expansion_in_progress"}
UNITS={"USDm","CADm","CADm_per_year","multiple","multiple_lower_bound","percent_upper_bound"}
def validate(d):
    if set(d)!={"schemaVersion","reviewed","notice","rows"} or d["schemaVersion"]!=1 or d["notice"]!=NOTICE:raise ValueError("schema")
    reviewed=dt.date.fromisoformat(d["reviewed"])
    if reviewed>dt.date.today() or not 1<=len(d["rows"])<=500:raise ValueError("scope")
    seen=set()
    for r in d["rows"]:
        if set(r)!={"id","company","listingId","location","country","equipment","status","reported","target","source","metrics","note"} or not re.fullmatch(r"[a-z0-9-]{1,60}",r["id"]) or r["id"] in seen:raise ValueError("identity")
        seen.add(r["id"])
        if not (re.fullmatch(r"grid:[A-Z0-9]{4}:[A-Za-z0-9.]+",r["listingId"]) or r["listingId"]=="NKT.CO"):raise ValueError("listing")
        if r["status"] not in STATUSES or not re.fullmatch(r"[A-Z]{2}",r["country"]) or dt.date.fromisoformat(r["reported"])>reviewed:raise ValueError("status/date")
        if r["target"] is not None and not re.fullmatch(r"20[0-9]{2}(-Q[1-4]|-early)?",r["target"]):raise ValueError("target")
        u=urlsplit(r["source"])
        if u.scheme!="https" or u.netloc not in HOSTS or u.fragment or u.query:raise ValueError("source")
        for key in ("company","location","equipment","note"):
            if not isinstance(r[key],str) or not 0<len(r[key])<=600:raise ValueError("label")
        if len(r["metrics"])>8:raise ValueError("metrics")
        for label,value,unit in r["metrics"]:
            if not isinstance(label,str) or not 0<len(label)<=100 or type(value) not in (int,float) or not math.isfinite(value) or value<=0 or unit not in UNITS:raise ValueError("metric")
    return True
