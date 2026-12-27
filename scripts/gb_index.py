"""Great Britain's market index from Elexon, in pounds per MWh, and the European Central Bank's euro rate.

The index (APXMIDP) is the average of short-term trades for each half-hour. It is not a day-ahead auction price like the other areas have,
so it is stored on its own and never among them. The file holds pounds and the rate with its date; whoever wants euros divides, and only while
the rate is at most 7 days old (gb-index.js). No rate means pounds only.
"""
import re
from datetime import date, datetime, timedelta, timezone

ELEXON = "https://data.elexon.co.uk/bmrs/api/v1/balancing/pricing/market-index"
ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
CREDIT = "Contains BMRS data © Elexon Limited copyright and database right"
NOTE = "Index of short-term trades, not a day-ahead price"
HALF, KEEP, OLD_RATE = timedelta(minutes=30), 48, timedelta(days=7)


def real(v):
    return type(v) in (int, float) and v == v and abs(v) < 1e5


def stamp(t):
    return datetime.fromisoformat(t.replace("Z", "+00:00")).astimezone(timezone.utc)


def half_hours(rows, now):
    """The last 24 hours, oldest first. Elexon lists a second provider that reports zero, and a half-hour without trades has no price: both are left out."""
    out = {}
    for r in rows:
        if r.get("dataProvider") != "APXMIDP" or not real(r.get("price")) or not real(r.get("volume")) or r["volume"] <= 0:
            continue
        t = stamp(r["startTime"])
        if t.minute in (0, 30) and not t.second and now - KEEP * HALF <= t < now:
            out[t] = round(float(r["price"]), 2)
    return [{"startUtc": t.strftime("%Y-%m-%dT%H:%M:%SZ"), "gbpMwh": out[t]} for t in sorted(out)]


def ecb_rate(xml, today):
    """Pounds for one euro, with the day it is from; None when it is missing or older than 7 days."""
    day, rate = re.search(r"time=['\"]([0-9-]{10})['\"]", xml), re.search(r"currency=['\"]GBP['\"] rate=['\"]([0-9.]+)['\"]", xml)
    return usable({"gbpPerEur": float(rate[1]), "date": day[1], "sourceUrl": ECB} if day and rate else None, today)


def usable(rate, today):
    try:
        ok = .3 < rate["gbpPerEur"] < 3 and timedelta(0) <= today - date.fromisoformat(rate["date"]) <= OLD_RATE and rate["sourceUrl"] == ECB
        return {k: rate[k] for k in ("gbpPerEur", "date", "sourceUrl")} if ok else None
    except (KeyError, TypeError, ValueError):
        return None


def collect(previous, get, get_json, now=None):
    now = now or datetime.now(timezone.utc)
    previous = previous if isinstance(previous, dict) else {}
    ask = f"{ELEXON}?from={now - KEEP * HALF:%Y-%m-%dT%H:%MZ}&to={now:%Y-%m-%dT%H:%MZ}&dataProviders=APXMIDP&format=json"
    try:
        rows, got = half_hours(get_json(ask)["data"], now), now.replace(microsecond=0).isoformat()
        if not rows:
            raise ValueError("no half-hours")
    except Exception as e:
        print(f"  ! GB index: {type(e).__name__}: {e}")
        # what we had, with its own times, for as long as it is inside the 24 hours
        rows, got = [r for r in previous.get("halfHours") or [] if stamp(r["startUtc"]) >= now - KEEP * HALF], previous.get("retrievedAt")
        if not rows:
            return None
    try:
        rate = ecb_rate(get(ECB), now.date())
    except Exception as e:
        print(f"  ! ECB rate: {type(e).__name__}: {e}")
        rate = None
    return {"zone": "GB", "name": "Great Britain", "marketType": "market_index", "note": NOTE, "unit": "GBP/MWh", "halfHours": rows, "ecb": rate or usable(previous.get("ecb"), now.date()),
            "source": CREDIT, "sourceUrl": "https://bmrs.elexon.co.uk/", "retrievedAt": got}


def project(m):
    """What may be published: exactly these fields, from exactly these two sources. Anything else gives None."""
    try:
        if m["zone"] != "GB" or m["marketType"] != "market_index" or m["unit"] != "GBP/MWh" or m["source"] != CREDIT or m["sourceUrl"] != "https://bmrs.elexon.co.uk/":
            return None
        got, rows = stamp(m["retrievedAt"]), [{"startUtc": r["startUtc"], "gbpMwh": r["gbpMwh"]} for r in m["halfHours"]]
        times = [stamp(r["startUtc"]) for r in rows]
        if not rows or len(rows) > KEEP or times != sorted(set(times)) or times[-1] > got or not all(real(r["gbpMwh"]) for r in rows):
            return None
        return {"zone": "GB", "name": "Great Britain", "marketType": "market_index", "note": NOTE, "unit": "GBP/MWh", "halfHours": rows, "ecb": usable(m.get("ecb"), got.date()),
                "source": CREDIT, "sourceUrl": "https://bmrs.elexon.co.uk/", "retrievedAt": m["retrievedAt"]}
    except (KeyError, TypeError, ValueError, AttributeError):
        return None
