"""Hourly day-ahead prices for Ukraine and Moldova, from their market operators, in hryvnia and lei.

The European Central Bank has no rate for either currency, so the prices are stored on their own and never among the euro prices: no euro figure,
no ranking, no average, no colour on the euro scale. Neither operator's site states a licence for reuse; the owner decided on 27 Dec 2026 to show
the prices with credit to the operators. LICENCE says so beside the figures.

A day's prices are set once. An operator is asked only while today's or tomorrow's prices are missing, and at most every third hour. No sign-in,
one plain request each time. If a site refuses, its country has no price.
"""
import json
import re
import urllib.parse
import urllib.request
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

UTC, WAIT, TOMORROW_FROM = timezone.utc, timedelta(hours=3), 14     # both markets publish after noon, their own time
CLIENT = "energy-check"
OREE = "https://www.oree.com.ua/index.php/pricectr"
OPEM = "https://opem.md/tranzactionare-rezultate/rezultate-pzu"
# Hour 1 is 00:00 to 01:00 on the country's own clock. Moldova: OPEM's procedure for payments ("ore EET"). Ukraine: in April 2026 the
# lower price limit for 00:00-07:00 Kyiv time held for hours 1 to 7, and the higher one for 17:00-23:00 for hours 18 to 23.
PLACES = {
    "UA": {"name": "Ukraine", "currency": "UAH", "unit": "UAH/MWh", "timezone": "Europe/Kyiv", "source": "JSC Market Operator (oree.com.ua)",
           "sourceUrl": OREE, "licence": "We found no licence for reuse on the operator’s site, which says “All rights reserved”. Shown with credit."},
    "MD": {"name": "Moldova", "currency": "MDL", "unit": "MDL/MWh", "timezone": "Europe/Chisinau", "source": "OPEM (opem.md)",
           "sourceUrl": OPEM, "licence": "We found no licence for reuse on the operator’s site. Shown with credit."},
}


def request(url, form=None):
    data = urllib.parse.urlencode(form).encode() if form else None
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"User-Agent": CLIENT}), timeout=25) as r:
        return r.read()


def hours(place, day):
    """The day's hours in UTC on the country's own clock: 23 or 25 when it changes."""
    a, b = (datetime.combine(d, time.min, ZoneInfo(PLACES[place]["timezone"])).astimezone(UTC) for d in (day, day + timedelta(days=1)))
    return [a + timedelta(hours=i) for i in range(int((b - a) / timedelta(hours=1)))]


def real(v):
    return type(v) in (int, float) and v == v and abs(v) < 1e6


def ukraine(day, ask=request):
    """The operator's table for the month, one row per day. Returns that day's prices in order, or [] when it is not there yet."""
    page = json.loads(ask(OREE + "/data_view", {"date": f"{day:%m.%Y}", "market": "DAM", "zone": "IPS"}).decode("cp1251"))["content"]
    for row in re.findall(r"<tr.*?</tr>", page, flags=re.S):
        cells = [c.strip() for c in re.findall(r"<td[^>]*>([^<]*)</td>", row)]
        if cells and cells[0] == f"{day:%d.%m.%Y}":
            return [float(c) for c in cells[1:] if c]
    return []


def moldova(day, ask=request):
    """The operator's own XML file for one day."""
    page = ask(f"https://opem.md/tranzactionare-rezultate/RezultatePZU/export/xml?Data={day.isoformat()}&lang=ro").decode("utf-8")
    rows = {}
    for d in re.findall(r"<Detail>(.*?)</Detail>", page, flags=re.S):
        got = {k: v.strip() for k, v in re.findall(r"<(\w+)>([^<]*)</\1>", d)}
        if got["Date"] != day.isoformat() or int(got["Interval"]) in rows:
            raise ValueError("another day, or an hour twice")
        rows[int(got["Interval"])] = float(got["Price"])
    if sorted(rows) != list(range(1, len(rows) + 1)):
        raise ValueError("an hour is missing")
    return [rows[i] for i in sorted(rows)]


READ = {"UA": ukraine, "MD": moldova}


def whole(place, row):
    """That day as it may be published, or None: every hour there, no more and no fewer."""
    try:
        day = date.fromisoformat(row["date"])
        prices = row["prices"]
        got = datetime.fromisoformat(row["retrievedAt"])
        if got.tzinfo is None or len(prices) != len(hours(place, day)) or not all(real(p) for p in prices):
            return None
        return {"date": row["date"], "startUtc": f"{hours(place, day)[0]:%Y-%m-%dT%H:%M:%SZ}", "prices": prices, "retrievedAt": row["retrievedAt"]}
    except (KeyError, TypeError, ValueError):
        return None


def once(ask):
    """The same page is asked for only once in a run: Ukraine's table holds the whole month."""
    seen = {}

    def get(url, form=None):
        key = (url, tuple(sorted((form or {}).items())))
        if key not in seen:
            seen[key] = ask(url, form) if form else ask(url)
        return seen[key]
    return get


def collect(previous, now=None, ask=None):
    ask = once(ask or request)
    now = (now or datetime.now(UTC)).replace(microsecond=0)
    previous, out = previous if isinstance(previous, dict) else {}, {}
    for place, info in PLACES.items():
        old = previous.get(place) if isinstance(previous.get(place), dict) else {}
        local = now.astimezone(ZoneInfo(info["timezone"]))
        want = [local.date()] + ([local.date() + timedelta(days=1)] if local.hour >= TOMORROW_FROM else [])
        days = {r["date"]: r for r in (whole(place, r) for r in old.get("days") or []) if r and r["date"] >= local.date().isoformat()}
        missing, asked = [d for d in want if d.isoformat() not in days], old.get("askedAt")
        try:
            rest = timedelta(0) <= now - datetime.fromisoformat(asked) < WAIT
        except (TypeError, ValueError):
            rest = False
        if missing and not rest:
            asked = now.isoformat()
            for d in missing:
                try:
                    row = whole(place, {"date": d.isoformat(), "prices": READ[place](d, ask), "retrievedAt": asked})
                    if row:
                        days[row["date"]] = row
                    else:
                        print(f"  {info['name']}: no whole day for {d}")
                except Exception as e:      # one country down leaves the other
                    print(f"  ! {info['name']} {d}: {type(e).__name__}: {str(e)[:80]}")
                    break                   # refused or unreadable: not a second request now
        out[place] = {"askedAt": asked, "days": [days[k] for k in sorted(days)]}
    return out


def project(m):
    """What may be published: whole days, with our own wording for name, unit, credit and licence. Never a euro figure."""
    out = {}
    for place, info in PLACES.items():
        got = m.get(place) if isinstance(m, dict) else None
        if not isinstance(got, dict):
            continue
        days = [r for r in (whole(place, r) for r in got.get("days") or []) if r]
        asked = got.get("askedAt")
        if days or asked:
            out[place] = {**info, "marketType": "day_ahead", "askedAt": asked if isinstance(asked, str) and len(asked) < 40 else None, "days": days}
    return out
