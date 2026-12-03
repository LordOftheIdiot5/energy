"""N52 editorial source-linked facts: bounded exact scope, no live procurement claims."""
from datetime import date
from urllib.parse import urlsplit
import math
ALLOWED={"www.entsoe.eu","www.energy.gov","www.iea.org","www.siemens-energy.com","www.hitachienergy.com","www.gevernova.com","investors.nkt.com","koncar.hr","americas.hammondpowersolutions.com","www.clevelandcliffs.com","www.misoenergy.org","www.pib.gov.in","www.aemo.com.au","www.ieso.ca","www.statnett.no","www.neso.energy"}
KINDS={"planned_additions","approximate_planned_additions","lower_bound_planned_additions","projected_growth","historical_lead_time","historical_approximate_change","approximate_investment_requirement","approved_portfolio_estimate","planned_total","projected_total","planned_investment_range"}
EVENTS={"announced_investment","completed_acquisition","signed_contract","reported_period_end_backlog","announced_facility_lease","announced_capacity_project"}
def url(v):
    u=urlsplit(v)
    return u.scheme=="https" and u.netloc in ALLOWED and not u.username and bool(u.path)
def validate(d):
    if d.get("schemaVersion")!=1 or d.get("scope")!="editorial_source_linked_indicators" or not d.get("notice"):raise ValueError("editorial scope")
    reviewed=date.fromisoformat(d["reviewed"])
    if reviewed>date.today():raise ValueError("future review")
    sources=d["sources"]
    if not sources or not all(url(v) for v in sources.values()):raise ValueError("source URL")
    seen=set()
    if not 1<=len(d["indicators"])<=100 or not 1<=len(d["events"])<=100:raise ValueError("scope bound")
    for r in d["indicators"]:
        if r["id"] in seen or r["kind"] not in KINDS or r["source"] not in sources or not all(r.get(k) for k in ("region","equipment","unit","period","note")):raise ValueError("indicator scope")
        seen.add(r["id"])
        for k in ("value","upper","baseline","baselineUpper"):
            if k in r and (type(r[k]) not in (int,float) or not math.isfinite(r[k]) or r[k]<0):raise ValueError("measurement")
        if "upper" in r and r["upper"]<r["value"]:raise ValueError("range")
        if "published" in r and date.fromisoformat(r["published"])>reviewed:raise ValueError("future evidence")
    for r in d["events"]:
        if r["kind"] not in EVENTS or not url(r["source"]) or date.fromisoformat(r["date"])>reviewed or not all(r.get(k) for k in ("company","region","equipment","value","note")):raise ValueError("event scope")
    return True
