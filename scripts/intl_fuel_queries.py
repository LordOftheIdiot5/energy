"""Bounded public aggregate queries for the offline international fuel pilot."""
from datetime import date
from intl_fuel_permissions import require_permission

def benchmark_history(c, region, fuel, start, end, tax_basis='inclusive', limit=520):
    require_permission(c,'EU-WOB','publish')
    if date.fromisoformat(start)>date.fromisoformat(end) or tax_basis not in ('inclusive','exclusive') or type(limit) is not int or not 1<=limit<=520:
        raise ValueError('Invalid query')
    rows=c.execute('SELECT observed_date,currency,unit,price_microunits FROM intl_fuel_benchmarks WHERE source_id=? AND region=? AND fuel=? AND tax_basis=? AND observed_date BETWEEN ? AND ? ORDER BY observed_date DESC LIMIT ?',('EU-WOB',region,fuel,tax_basis,start,end,limit)).fetchall()
    return [dict(date=d,currency=cur,unit=u,price=p/1000000,tax_basis=tax_basis,region=region,fuel=fuel,source_id='EU-WOB') for d,cur,u,p in reversed(rows)]


def station_summary(c, fuel, start, end):
    from datetime import datetime
    require_permission(c,'FR-GOV','publish')
    a,b=datetime.fromisoformat(start),datetime.fromisoformat(end)
    if a.tzinfo is None or b.tzinfo is None or a>b or (b-a).days>7 or a.utcoffset().total_seconds()!=0 or b.utcoffset().total_seconds()!=0:
        raise ValueError('Require bounded UTC interval')
    if fuel not in ('diesel','petrol95','petrol98','e10','e85','lpg'):raise ValueError('Unknown fuel')
    row=c.execute('WITH ranked AS (SELECT price_microunits, ROW_NUMBER() OVER (PARTITION BY station_id ORDER BY reported_at DESC) AS rn FROM intl_fuel_observations WHERE source_id=? AND fuel=? AND reported_at BETWEEN ? AND ?) SELECT COUNT(*),MIN(price_microunits),AVG(price_microunits),MAX(price_microunits) FROM ranked WHERE rn=1',('FR-GOV',fuel,a.isoformat(),b.isoformat())).fetchone()
    return dict(source_id='FR-GOV',fuel=fuel,currency='EUR',unit='litre',stations=row[0],minimum=None if not row[0] else row[1]/1000000,mean=None if not row[0] else row[2]/1000000,maximum=None if not row[0] else row[3]/1000000,notice='Unweighted reporting-station sample; not national retail average')
