"""Gather everything that sets an energy price, into one file the page reads.

Sources, all keyless and public:

  spot        hvakosterstrommen.no (NO1-5) and elprisetjustnu.se (SE1-4),
              both over Nord Pool day-ahead. They return local currency AND
              EUR plus the exchange rate used, which is what lets the page
              separate "power got dearer" from "the krone got weaker".
  reservoirs  NVE, weekly fill per Norwegian price zone, back to 1995. The
              history is the point: a fill percentage on its own means
              nothing without the normal for that week of the year.
  commodities Yahoo, the same endpoint stockwatch already reads.

Nothing here needs a key, a quota or a registration, which is the only way a
page like this is still working in a year.
"""
from __future__ import annotations

import json
import os
import statistics
import time
import urllib.parse
import urllib.request
from flow_direction import FLOW_SIGN_TURNED, watch
from price_rights import OPEN_ZONES, EDS_ZONES, ATTRIBUTED_ZONES, ATTRIBUTED_SOURCE, RIGHTS_BASIS, permitted, attributed, eds_permitted, eur_mwh
from datetime import date, datetime, timedelta, timezone
from delivery_prices import nordic_day, european_day, bounds, LOCAL, number
from price_history import nordic_yesterday, europe_previous_day
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "energy.json"
UA = "Mozilla/5.0 (compatible; nordl-energy/1.0; +https://nordl.dev)"

# Norwegian zones are hourly, Swedish zones moved to 15-minute settlement and
# return 96 slots. Anything comparing them has to normalise or it silently
# plots four times too many points for half the map.
ZONES = [
    ("NO1", "NO", "Oslo & the south-east", "hvakosterstrommen.no", "NOK_per_kWh"),
    ("NO2", "NO", "Kristiansand & the south", "hvakosterstrommen.no", "NOK_per_kWh"),
    ("NO3", "NO", "Trondheim & the middle", "hvakosterstrommen.no", "NOK_per_kWh"),
    ("NO4", "NO", "Tromsø & the north", "hvakosterstrommen.no", "NOK_per_kWh"),
    ("NO5", "NO", "Bergen & the west", "hvakosterstrommen.no", "NOK_per_kWh"),
    ("SE1", "SE", "Luleå", "elprisetjustnu.se", "SEK_per_kWh"),
    ("SE2", "SE", "Sundsvall", "elprisetjustnu.se", "SEK_per_kWh"),
    ("SE3", "SE", "Stockholm", "elprisetjustnu.se", "SEK_per_kWh"),
    ("SE4", "SE", "Malmö", "elprisetjustnu.se", "SEK_per_kWh"),
]

# The rest of Europe, from Fraunhofer's energy-charts. Prices come as EUR/MWh
# against the Nordic feeds' local currency per kWh, but both convert to euro
# cents per kWh, so everything lands on one honest axis.
#
# Iceland is deliberately absent: an isolated grid with no day-ahead market,
# so there is no price to publish rather than a source we failed to find.
EUROPE_ZONES = [
    ("DK1", "Denmark west", "DK"), ("DK2", "Denmark east", "DK"),
    ("FI", "Finland", "FI"), ("DE-LU", "Germany", "DE"),
    ("NL", "Netherlands", "NL"), ("BE", "Belgium", "BE"),
    ("FR", "France", "FR"), ("AT", "Austria", "AT"),
    ("CH", "Switzerland", "CH"), ("ES", "Spain", "ES"),
    ("PL", "Poland", "PL"), ("IT-North", "Italy north", "IT"),
    ("NO2", "Southern Norway", "NO"), ("SE4", "Southern Sweden", "SE"),
]

# Zones Energy-Charts does not openly cover, from Energi Data Service
# (Energinet, free reuse incl. commercial with credit). Same row shape.
EDS_EUROPE_ZONES = [("SE3", "Central Sweden", "SE")]

# energy-charts throttles hard - a tight loop gets 429 after three or four
# calls - so requests are spaced and retried. A zone that still fails keeps
# its previous value rather than blanking, which would read as "free power".
EUROPE_GAP_SECONDS = 31

# NVE's EL areas map one-to-one onto the Norwegian price zones.
RESERVOIR_AREAS = {1: "NO1", 2: "NO2", 3: "NO3", 4: "NO4", 5: "NO5"}

COMMODITIES = [
    ("BZ=F", "Brent crude", "$/bbl", "oil"),
    ("CL=F", "WTI crude", "$/bbl", "oil"),
    ("TTF=F", "TTF gas", "€/MWh", "gas"),
    ("NG=F", "US gas (Henry Hub)", "$/MMBtu", "gas"),
    ("HO=F", "Heating oil", "$/gal", "refined"),
    ("RB=F", "Petrol (RBOB)", "$/gal", "refined"),
    ("EURNOK=X", "EUR/NOK", "", "fx"),
    ("USDNOK=X", "USD/NOK", "", "fx"),
    ("KRBN", "Carbon allowances", "", "transition"),
    ("URA", "Uranium miners", "", "transition"),
    ("FAN", "Wind", "", "transition"),
    ("TAN", "Solar", "", "transition"),
    ("NLR", "Nuclear", "", "transition"),
    ("BDRY", "Dry bulk freight", "", "transition"),
]


# One representative point per bidding zone. Weather is the only leading
# indicator available: temperature sets demand and wind sets supply, both
# before the market prices either. Everything else on the page is a
# measurement of something that has already happened.
ZONE_WEATHER = {
    "NO1": ("Oslo", 59.91, 10.75), "NO2": ("Kristiansand", 58.15, 8.00),
    "NO3": ("Trondheim", 63.43, 10.39), "NO4": ("Tromsø", 69.65, 18.96),
    "NO5": ("Bergen", 60.39, 5.32), "SE1": ("Luleå", 65.58, 22.15),
    "SE2": ("Sundsvall", 62.39, 17.31), "SE3": ("Stockholm", 59.33, 18.07),
    "SE4": ("Malmö", 55.60, 13.00),
}

# Below this, buildings start drawing heat. The gap is what actually drives
# winter demand, far more than the temperature reading on its own.
HEATING_BASE_C = 15.0


def get(url: str, timeout: int = 25) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def get_json(url: str, timeout: int = 25):
    return json.loads(get(url, timeout))


# ----------------------------------------------------------------- spot
def spot_day(zone: str, host: str, field: str, day: date) -> dict | None:
    url = (f"https://www.{host}/api/v1/prices/"
           f"{day.year}/{day.month:02d}-{day.day:02d}_{zone}.json")
    try:
        result=nordic_day(get_json(url),field,day)
        result.update({"sourceUrl":url,"retrievedAt":datetime.now(timezone.utc).isoformat()})
        return result
    except Exception as e:
        print(f"  ! {zone} {day}: {type(e).__name__}: {e}")
        return None


def window(values: list[float], size: int) -> dict | None:
    """Cheapest run of `size` consecutive hours. The actionable number."""
    if len(values) < size:
        return None
    best_at, best = 0, sum(values[:size])
    for i in range(1, len(values) - size + 1):
        run = sum(values[i:i + size])
        if run < best:
            best_at, best = i, run
    return {"start": best_at, "end": best_at + size,
            "mean": round(best / size, 4)}


def collect_spot(previous=None) -> list[dict]:
    previous={x["zone"]:x for x in (previous or [])}
    today = datetime.now(LOCAL).date()
    tomorrow = today + timedelta(days=1)
    out = []
    for zone, country, label, host, field in ZONES:
        day = spot_day(zone, host, field, today)
        if not day:
            print(f"  ! {zone}: no prices for today")
            old=previous.get(zone)
            if old and old.get("today",{}).get("local"):
                out.append({**old,"stale":True,"tomorrow":None})
            continue
        nxt = spot_day(zone, host, field, tomorrow)
        # yesterday: carried over from the previous run; asked from the source only when there is nothing to carry
        yday = nordic_yesterday(previous.get(zone), today) or spot_day(zone, host, field, today - timedelta(days=1))
        peak_at = day["local"].index(day["max"])
        out.append({
            "zone": zone, "country": country, "label": label,
            "currency": "NOK" if country == "NO" else "SEK",
            "today": day, "tomorrow": nxt, "yesterday": yday, "stale":False,
            "cheapest1": window(day["local"], 1),
            "cheapest3": window(day["local"], 3),
            "peakHour": peak_at,
            "spread": round(day["max"] - day["min"], 4),
        })
        print(f"  {zone}  {day['min']:.3f}-{day['max']:.3f}  "
              f"{day['resolution']} slots"
              + ("  +tomorrow" if nxt else ""))
    return out


# ----------------------------------------------------------- reservoirs
def collect_reservoirs() -> dict:
    """Fill per zone, against the median for this week of the year.

    A reservoir at 52% is meaningless alone. Against thirty years of the same
    week it is either a normal autumn or the reason this winter will hurt.
    """
    try:
        rows = get_json("https://biapi.nve.no/magasinstatistikk/api/"
                        "Magasinstatistikk/HentOffentligData", timeout=40)
    except Exception as e:
        print(f"  ! NVE unavailable: {e}")
        return {}

    try:
        from hydro_extended import hydro_backfill
        hydro_backfill(OUT.parent / "hydro-v1.json", rows, datetime.now(timezone.utc).isoformat())
    except Exception as e:
        print(f"  ! historical archive: {e}")

    el = [r for r in rows if r.get("omrType") == "EL"]
    if not el:
        return {}
    year = max(r["iso_aar"] for r in el)
    week = max(r["iso_uke"] for r in el if r["iso_aar"] == year)

    zones = {}
    for area, zone in RESERVOIR_AREAS.items():
        now = next((r for r in el if r["iso_aar"] == year
                    and r["iso_uke"] == week and r["omrnr"] == area), None)
        if not now:
            continue
        # Same week, every earlier year: the seasonal normal.
        history = [r["fyllingsgrad"] for r in el
                   if r["omrnr"] == area and r["iso_uke"] == week
                   and r["iso_aar"] < year and r.get("fyllingsgrad") is not None]
        normal = statistics.median(history) if history else None
        zones[zone] = {
            "fill": round(now["fyllingsgrad"], 4),
            "twh": round(now["fylling_TWh"], 2),
            "capacityTwh": round(now.get("kapasitet_TWh") or 0, 2),
            "change": round(now.get("endring_fyllingsgrad") or 0, 5),
            "normal": round(normal, 4) if normal is not None else None,
            "vsNormal": round(now["fyllingsgrad"] - normal, 4) if normal else None,
            "years": len(history),
        }
        print(f"  {zone}  fill {now['fyllingsgrad']*100:.1f}%"
              + (f"  normal {normal*100:.1f}%  "
                 f"({(now['fyllingsgrad']-normal)*100:+.1f} pts, {len(history)}y)"
                 if normal else ""))

    national = next((r for r in rows if r.get("omrType") == "NO"
                     and r["iso_aar"] == year and r["iso_uke"] == week), None)
    return {
        "year": year, "week": week, "zones": zones,
        "national": {
            "fill": round(national["fyllingsgrad"], 4),
            "twh": round(national["fylling_TWh"], 2),
        } if national else None,
    }


# ---------------------------------------------------------- commodities
def collect_commodities() -> list[dict]:
    out = []
    for sym, name, unit, group in COMMODITIES:
        url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
               f"{urllib.parse.quote(sym)}?range=6mo&interval=1d")
        try:
            payload = get_json(url)
            block = (payload.get("chart") or {}).get("result")[0]
            pairs=[(t,c) for t,c in zip(block.get("timestamp",[]),block["indicators"]["quote"][0]["close"]) if number(c) and number(t)]
            closes=[c for t,c in pairs]
        except Exception:
            print(f"  ! {sym}: no data")
            continue
        if len(closes) < 2:
            continue
        last, prev = closes[-1], closes[-2]
        first = closes[0]
        out.append({
            "symbol": sym, "name": name, "unit": unit, "group": group,
            "sourceTime":datetime.fromtimestamp(pairs[-1][0],timezone.utc).isoformat(),"retrievedAt":datetime.now(timezone.utc).isoformat(),"source":"Yahoo Finance historical chart (rights review)",
            "last": round(last, 4),
            "changePct": round((last / prev - 1) * 100, 2),
            "changeSixMonthPct": round((last / first - 1) * 100, 1),
            "low": round(min(closes), 4),
            "high": round(max(closes), 4),
            # Position in the six-month range: a price can be falling and
            # still be near the top of where it has been.
            "rangePos": round((last - min(closes)) /
                              (max(closes) - min(closes)) * 100, 1)
            if max(closes) > min(closes) else 50.0,
            "spark": [round(c, 4) for c in closes[-60:]],
        })
        print(f"  {sym:<10}{name:<22}{last:>10.3f}  {out[-1]['changePct']:+.2f}%")
    return out


# ---------------------------------------------------------- the rest of Europe
def _previous_europe() -> dict:
    """Last run's European prices, to fall back on when a zone is throttled."""
    try:
        old = json.loads(OUT.read_text(encoding="utf-8"))
        return {z["zone"]: z for z in (old.get("europe") or [])}
    except Exception:
        return {}


def _euro_zone(code: str, name: str, country: str) -> dict | None:
    shown = code in ATTRIBUTED_ZONES and code not in OPEN_ZONES  # owner decision 21 Dec 2026, see price_rights
    if code not in OPEN_ZONES and not shown:
        print(f"  ! {code}: Energy-Charts price reuse not permitted; omitted")
        return None
    day=datetime.now(LOCAL).date()
    start,end=bounds(day)
    url = f"https://api.energy-charts.info/price?bzn={code}&start={start.strftime('%Y-%m-%dT%H:%MZ')}&end={(end-timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%MZ')}"
    for attempt in range(2):
        try:
            d = get_json(url, timeout=25)
            break
        except Exception as e:
            if attempt:
                print(f"  ! {code}: {e}")
                return None
            retry = getattr(e,"headers",None)
            raw_wait = retry.get("Retry-After","") if retry else ""
            time.sleep(max(EUROPE_GAP_SECONDS * 2,int(raw_wait)) if raw_wait.isdigit() else EUROPE_GAP_SECONDS * 2)
    else:
        return None

    lic=d.get("license_info")
    if not eur_mwh(d.get("unit")) or not (permitted(code,lic) or (shown and isinstance(lic,str) and lic.strip())):
        print(f"  ! {code}: unverified price license or units; omitted")
        return None
    try:
        row=european_day(d,day)
    except ValueError as e:
        print(f"  ! {code}: {e}")
        return None
    if shown and not permitted(code,lic):
        return {**row,"zone":code,"name":name,"country":country,"unit":"eurocent/kWh","priceSource":ATTRIBUTED_SOURCE,"licenseInfo":lic,"rightsBasis":RIGHTS_BASIS,"sourceUrl":url,"retrievedAt":datetime.now(timezone.utc).isoformat(),"stale":False}
    return {**row,"zone":code,"name":name,"country":country,"unit":"eurocent/kWh","priceSource":"Energy-Charts.info / Bundesnetzagentur | SMARD.de","licenseInfo":d["license_info"],"sourceUrl":url,"retrievedAt":datetime.now(timezone.utc).isoformat(),"stale":False}


def _great_britain() -> dict | None:
    """GB separately: energy-charts does not carry it since Brexit.

    Elexon's market index is the real wholesale price in pounds. Octopus
    Agile was the easier source and the wrong one - a retail tariff carrying
    margin, standing charge and VAT would look like a market price while
    describing something else.
    """
    today = date.today()
    url = ("https://data.elexon.co.uk/bmrs/api/v1/balancing/pricing/market-index"
           f"?from={today.isoformat()}T00:00Z"
           f"&to={today.isoformat()}T23:59Z&format=json")
    try:
        rows = (get_json(url, timeout=25) or {}).get("data") or []
    except Exception as e:
        print(f"  ! GB: {e}")
        return None
    # Elexon publishes each settlement period under two data providers, and
    # the second reports zero. Taking both gave an alternating
    # [22.4, 0.0, 22.5, 0.0] series - Britain with free power every other
    # half-hour. APXMIDP is the standard market index reference.
    prices = [float(r["price"]) for r in rows
              if r.get("price") is not None
              and r.get("dataProvider") == "APXMIDP"
              and number(r["price"])]
    if not prices:
        return None

    # GBP/MWh -> EUR cents/kWh. Without the rate the number is not comparable
    # to anything else here, so no rate means no GB row.
    try:
        fx = get_json("https://query1.finance.yahoo.com/v8/finance/chart/"
                      "GBPEUR%3DX?range=5d&interval=1d")
        closes = [c for c in fx["chart"]["result"][0]["indicators"]["quote"][0]["close"]
                  if c is not None]
        rate = closes[-1]
    except Exception as e:
        print(f"  ! GB: no GBP/EUR rate ({e}), skipping")
        return None

    cents = [round(p * rate / 10.0, 3) for p in prices]
    return {
        "zone": "GB", "name": "Great Britain", "country": "GB",
        "points": len(cents), "cents": cents,
        "min": min(cents), "max": max(cents),
        "mean": round(statistics.mean(cents), 3),
        "unit": "eurocent/kWh", "fx": round(rate, 4), "date":today.isoformat(), "marketType":"market_index", "complete":False, "retrievedAt":datetime.now(timezone.utc).isoformat(),"sourceUrl":url,
    }


def _eds_zone(code: str, name: str, country: str) -> dict | None:
    from eds_prices import url as eds_url, delivery_row
    day = datetime.now(LOCAL).date()
    try:
        source = eds_url(code, day)
        return delivery_row(get_json(source, timeout=25), code, name, country, day,
                            source, datetime.now(timezone.utc).isoformat())
    except Exception as e:
        print(f"  ! {code} (Energi Data Service): {type(e).__name__}: {e}")
        return None


def collect_europe() -> list[dict]:
    previous = _previous_europe()
    out, reused = [], 0
    for code, name, country in EUROPE_ZONES:
        if code not in OPEN_ZONES and code not in ATTRIBUTED_ZONES:
            continue
        row = _euro_zone(code, name, country)
        prior = previous.get(code) or {}
        if row is not None and row.get("date"):
            row["previousDay"] = europe_previous_day(prior, row["date"])
        if row is None and prior and (permitted(code,prior.get("licenseInfo")) or attributed(code,prior.get("rightsBasis"))):
            row = dict(previous[code], stale=True)
            reused += 1
        if row:
            out.append(row)
            flag = " (kept from last run)" if row.get("stale") else ""
            print(f"  {code:<9}{name:<16}{row['min']:>6.2f}-{row['max']:>6.2f} "
                  f"c/kWh{flag}")
        time.sleep(EUROPE_GAP_SECONDS)

    for code, name, country in EDS_EUROPE_ZONES:
        if code not in EDS_ZONES or code in OPEN_ZONES:
            continue
        row = _eds_zone(code, name, country)
        prior = previous.get(code)
        if row is not None and row.get("date"):
            row["previousDay"] = europe_previous_day(prior, row["date"])
        if row is None and prior and eds_permitted(code, prior.get("licenseInfo"), prior.get("sourceUrl")):
            row = dict(prior, stale=True)
            reused += 1
        if row:
            out.append(row)
            flag = " (kept from last run)" if row.get("stale") else ""
            print(f"  {code:<9}{name:<16}{row['min']:>6.2f}-{row['max']:>6.2f} "
                  f"c/kWh (Energi Data Service){flag}")

    if reused:
        print(f"  ({reused} kept from the previous run after throttling)")
    return out



# ------------------------------------------------- margins and equities
def collect_market(zones: list[dict]) -> dict:
    """What the energy price does to the companies that live off it.

    NO2 is the reference zone: it is the one priced against the cables to
    Germany and England, so it is where an exporter's marginal economics are
    actually set.
    """
    import margins as m

    ref = next((z for z in zones if z["zone"] == "NO2"), None)
    power_eur_mwh = None
    if ref and not ref.get("stale") and ref.get("today", {}).get("eur"):
        eur = ref["today"]["eur"]
        power_eur_mwh = sum(eur) / len(eur) * 1000          # EUR/kWh -> EUR/MWh

    fx = {}
    s = m.series("EURUSD=X", "5d")
    if s:
        fx["EURUSD"] = list(s.values())[-1]

    spreads = m.collect_margins(power_eur_mwh, fx)
    for sp in spreads:
        print(f"  {sp['name']:<30}{sp['value']:>10,} {sp['unit']}")

    drivers = {}
    for sym, label in (("BZ=F", "Brent"), ("TTF=F", "TTF gas"),
                       ("ALI=F", "Aluminium"), ("KRBN", "Carbon")):
        ds = m.series(sym, "1y")
        if ds:
            drivers[label] = m.pct_change(ds)

    equities = m.collect_equities(drivers)
    return {
        "referenceZone": "NO2",
        "referencePowerEurMwh": round(power_eur_mwh, 1) if power_eur_mwh else None,
        "margins": spreads,
        **equities,
    }




# ------------------------------------------------------- EU gas storage
# The gas equivalent of the hydro reservoir chart, and the best single
# predictor of what gas will cost this winter.
#
# GIE require a free registration (https://agsi.gie.eu/account) because they
# want to know who is calling, so this is the one source here that needs a
# credential. Without GIE_API_KEY the page simply goes without: no key is a
# reason to skip a panel, never a reason to fail a fetch that is otherwise
# fine.
# GIE's documentation is explicit that the aggregate and a single country
# are different parameters, which is why "country=eu" returned nothing:
#   /api?type=eu          the EU total
#   /api?country=de       one country
# (GIE_API_documentation_v013, section 7.1)
GAS_AREAS = [("type", "eu", "Europe"), ("country", "de", "Germany"),
             ("country", "nl", "Netherlands"), ("country", "fr", "France"),
             ("country", "it", "Italy"), ("country", "at", "Austria"),
             # The other countries with a storage site in operation in AGSI's public
             # listing (/api/about?show=listing, read 23 Dec 2026). Britain is left out:
             # AGSI lists it under a separate post-Brexit code.
             ("country", "be", "Belgium"), ("country", "bg", "Bulgaria"),
             ("country", "cz", "Czechia"), ("country", "es", "Spain"),
             ("country", "hr", "Croatia"), ("country", "hu", "Hungary"),
             ("country", "lv", "Latvia"), ("country", "pl", "Poland"),
             ("country", "pt", "Portugal"), ("country", "ro", "Romania"),
             ("country", "se", "Sweden"), ("country", "sk", "Slovakia")]


def _gas_rows(key: str, param: str, value: str) -> tuple[list, str]:
    url = f"https://agsi.gie.eu/api?{param}={value}&size=2"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "x-key": key})
        with urllib.request.urlopen(req, timeout=25) as r:
            payload = json.loads(r.read())
        if payload.get("error"):
            return [], "authentication rejected" if "key" in str(payload.get("message","")).lower() else "provider error"
        return payload.get("data") or [], ""
    except Exception as e:
        return [], type(e).__name__


def collect_gas_storage() -> dict:
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        print("  (no GIE_API_KEY, skipping - register at agsi.gie.eu/account)")
        return {}

    out = {"countries": []}
    for i, (param, code, name) in enumerate(GAS_AREAS):
        if i:
            time.sleep(1.5)        # AGSI is not energy-charts, but be polite
        rows, why = _gas_rows(key, param, code)
        if not rows:
            print(f"  ! {name} ({param}={code}): {why}")
            if why == "authentication rejected":
                break
            continue
        now = rows[0]

        def num(field):
            try:
                return float(str(now.get(field)).replace(",", ""))
            except (TypeError, ValueError):
                return None

        full = num("full")
        prev = None
        if len(rows) > 1:
            try:
                prev = float(str(rows[1].get("full")).replace(",", ""))
            except (TypeError, ValueError):
                prev = None
        out["countries"].append({
            "code": code.upper(), "name": name,
            "fullPct": round(full, 1) if full is not None else None,
            "changePct": round(full - prev, 2) if (full is not None and prev is not None) else None,
            "twh": num("gasInStorage"),
            "date": now.get("gasDayStart"),
        })
        print(f"  {name:<14}{full}% full" if full is not None else f"  {name}: ?")
    return out



# SSB's observed national average, to sit beside the modelled figure. Table
# 09654 runs monthly back to 1986, free and keyless, and lags about six
# weeks - useless for "what is it today", invaluable as an anchor showing
# whether the model has drifted.
#
# The product codes are SSB's own, read from the table metadata rather than
# guessed: guessing "01"/"02" returned a 400.
SSB_FUEL_TABLE = "https://data.ssb.no/api/v0/no/table/09654"
SSB_FUEL_CODES = {"031": "petrol", "035": "diesel"}


def collect_observed_fuel(months: int = 13) -> dict:
    """Observed kr/litre, so the model can be checked rather than believed."""
    query = {
        "query": [
            {"code": "PetroleumProd",
             "selection": {"filter": "item", "values": list(SSB_FUEL_CODES)}},
            {"code": "Tid",
             "selection": {"filter": "top", "values": [str(months)]}},
        ],
        "response": {"format": "json-stat2"},
    }
    try:
        req = urllib.request.Request(
            SSB_FUEL_TABLE, data=json.dumps(query).encode(),
            headers={"User-Agent": UA, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            d = json.loads(r.read())
    except Exception as e:
        print(f"  ! SSB unavailable: {str(e)[:60]}")
        return {}

    try:
        dim = d["dimension"]
        prod_keys = list(dim["PetroleumProd"]["category"]["index"])
        times = list(dim["Tid"]["category"]["index"])
        values = d["value"]
    except Exception as e:
        print(f"  ! SSB shape unexpected: {e}")
        return {}

    n_t = len(times)
    out = {"source": "SSB 09654", "months": times, "byFuel": {}}
    for i, code in enumerate(prod_keys):
        key = SSB_FUEL_CODES.get(code)
        if not key:
            continue
        series = [v for v in (values[i * n_t + t] for t in range(n_t))
                  if v is not None]
        if not series:
            continue
        out["byFuel"][key] = {
            "latest": round(series[-1], 2),
            "month": times[-1],
            "series": [round(v, 2) for v in series],
        }
    return out


# --------------------------------------------------------- fuel at the pump
# Norwegian fuel duty, NOK per litre. These are rates, not measurements: they
# change in the national budget, and are stated here so the page can show what
# part of a litre is tax rather than pretending to observe a pump price.
#
# There is no free feed for Norwegian pump prices - drivstoffappen is a site,
# not an API - so what is modelled is the part that MOVES: the refined product
# and the exchange rate. Duty is fixed between budgets and VAT is a multiplier,
# so if the total is out against the sign on the forecourt, the difference is
# retail margin, which is itself worth seeing.
FUEL_DUTY = {
    "petrol": {"road": 5.62, "co2": 2.21, "label": "Petrol (95)"},
    "diesel": {"road": 3.93, "co2": 2.54, "label": "Diesel"},
}
FUEL_DUTY_NOTE = ("Norwegian duty as published for 2025 - verify against "
                  "skatteetaten.no before relying on the total")
MVA = 0.25
LITRES_PER_GALLON = 3.785411784


def _yahoo_closes(symbol: str, rng: str = "3mo") -> list[float]:
    try:
        url = ("https://query1.finance.yahoo.com/v8/finance/chart/"
               f"{urllib.parse.quote(symbol)}?range={rng}&interval=1d")
        block = (get_json(url).get("chart") or {}).get("result")[0]
        return [c for c in block["indicators"]["quote"][0]["close"]
                if c is not None]
    except Exception:
        return []


def collect_fuel() -> dict:
    """What is actually in a litre, and which part of it moved."""
    fx = _yahoo_closes("USDNOK=X")
    if not fx:
        print("  ! no USD/NOK, skipping fuel")
        return {}
    usdnok, usdnok_then = fx[-1], fx[0]

    out = {"usdnok": round(usdnok, 4), "note": FUEL_DUTY_NOTE,
           "vatPct": int(MVA * 100), "fuels": []}
    for key, sym in (("petrol", "RB=F"), ("diesel", "HO=F")):
        hist = _yahoo_closes(sym)
        if not hist:
            continue
        duty = FUEL_DUTY[key]
        product = hist[-1] / LITRES_PER_GALLON * usdnok        # NOK per litre
        before_vat = product + duty["road"] + duty["co2"]
        vat = before_vat * MVA
        total = before_vat + vat

        # Split the three-month move into what the commodity did and what the
        # krone did. A pump price can rise with nothing happening to oil.
        then_product = hist[0] / LITRES_PER_GALLON * usdnok_then
        same_fx = hist[-1] / LITRES_PER_GALLON * usdnok_then
        out["fuels"].append({
            "key": key, "label": duty["label"],
            "productNok": round(product, 2),
            "roadTax": duty["road"], "co2Tax": duty["co2"],
            "vat": round(vat, 2),
            "modelledTotal": round(total, 2),
            "taxShare": round((duty["road"] + duty["co2"] + vat) / total * 100, 1),
            "productMove": round(same_fx - then_product, 2),
            "currencyMove": round(product - same_fx, 2),
        })
        f = out["fuels"][-1]
        print(f"  {duty['label']:<13}product {product:5.2f} + duty "
              f"{duty['road'] + duty['co2']:4.2f} + VAT {vat:4.2f} = "
              f"{total:5.2f} NOK/l ({f['taxShare']}% tax)  "
              f"3m: product {f['productMove']:+.2f}, krone {f['currencyMove']:+.2f}")

    # Observed, for comparison. The model is then checkable rather than
    # asserted, and a widening gap says something in it has gone stale.
    observed = collect_observed_fuel()
    if observed.get("byFuel"):
        out["observed"] = observed
        for f in out["fuels"]:
            obs = observed["byFuel"].get(f["key"])
            if not obs:
                continue
            f["observedNok"] = obs["latest"]
            f["observedMonth"] = obs["month"]
            f["gapNok"] = round(f["modelledTotal"] - obs["latest"], 2)
            print(f"  {f['label']:<13}observed {obs['latest']:.2f} "
                  f"({obs['month']}), model {f['gapNok']:+.2f} off")
    return out


# ------------------------------------------------- the French nuclear fleet
def collect_france() -> dict:
    """France's reactors, the biggest single swing in European power.

    When that fleet is down, everything from Spain to Germany reprices. RTE's
    own open dataset answered but its newest row was six weeks old, and a
    stale number labelled "now" is worse than none; energy-charts is current
    to the quarter hour and already in use here.
    """
    try:
        d = get_json("https://api.energy-charts.info/public_power?country=fr")
    except Exception as e:
        print(f"  ! France unavailable: {e}")
        return {}
    types = {t.get("name"): t for t in (d.get("production_types") or [])}

    def newest(name: str):
        vals = [v for v in ((types.get(name) or {}).get("data") or [])
                if v is not None]
        return vals[-1] if vals else None

    nuclear, load = newest("Nuclear"), newest("Load")
    if nuclear is None:
        return {}
    wind = (newest("Wind onshore") or 0) + (newest("Wind offshore") or 0)
    # Installed capacity of the French fleet, roughly 61.4 GW across 57
    # reactors. Availability against that is what the market watches, because
    # the shortfall is what the rest of Europe has to burn gas to cover.
    fleet_mw = 61_400
    out = {
        "nuclearMw": round(nuclear), "loadMw": round(load) if load else None,
        "windMw": round(wind), "solarMw": round(newest("Solar") or 0),
        "gasMw": round(newest("Fossil gas") or 0),
        "fleetGw": fleet_mw / 1000,
        "availabilityPct": round(nuclear / fleet_mw * 100, 1),
        "shareOfLoadPct": round(nuclear / load * 100, 1) if load else None,
    }
    print(f"  nuclear {nuclear:,.0f} MW of {fleet_mw/1000:.1f} GW installed "
          f"({out['availabilityPct']}%)"
          + (f", load {load:,.0f} MW" if load else ""))
    return out


# ------------------------------------------------------------- the grid
def _mw(raw) -> float | None:
    """Statnett returns megawatts as '17 270', separated by a hard space."""
    if raw is None:
        return None
    text = str(raw).replace(" ", "").replace(" ", "").replace(",", "")
    try:
        return float(text)
    except ValueError:
        return None


def flow_links(rows):
    """Statnett's flow rows as {from, to, mw}: real direction, mw above zero."""
    links = []
    for row in rows or []:
        value = row.get("Value")
        if value is None:
            continue
        mw = round(float(value))
        a, b = row.get("OutAreaElspotId"), row.get("InAreaElspotId")
        if (a, b) in FLOW_SIGN_TURNED:
            mw = -mw
        # Statnett names each link with a fixed orientation and signs the
        # value, so a negative reading means the power is going the other way.
        # "NO1 -> NO5, -1985 MW" is true but reads as nonsense; the direction
        # belongs in the arrow, not in a minus sign.
        if mw < 0:
            a, b, mw = b, a, -mw
        # A link sitting at zero says nothing.
        if mw:
            links.append({"from": a, "to": b, "mw": mw})
    # Biggest movers first.
    return sorted(links, key=lambda l: -l["mw"])


def collect_grid() -> dict:
    """What is generating right now, and which way it is flowing.

    The price map on this page shows NO2 dear and NO4 cheap without saying
    why. The flows are the why: NO2 exports down the cables to Germany and
    England and is priced against them, while NO4 sits behind constrained
    transmission with nowhere for its power to go.
    """
    out: dict = {}
    try:
        d = get_json("https://driftsdata.statnett.no/restapi/"
                     "ProductionConsumption/GetLatestDetailedOverview")
    except Exception as e:
        print(f"  ! Statnett production unavailable: {e}")
        d = {}

    if d:
        mix, by_country = {}, {}
        for key, label in (("HydroData", "hydro"), ("WindData", "wind"),
                           ("ThermalData", "thermal"), ("NuclearData", "nuclear"),
                           ("NotSpecifiedData", "other"),
                           ("ConsumptionData", "consumption")):
            rows = d.get(key) or []
            # Rows carrying a countryCode are the per-country figures; the two
            # without are a heading and a Nordic total.
            per = {r["countryCode"]: _mw(r.get("value"))
                   for r in rows if r.get("countryCode")}
            total = sum(v for v in per.values() if v is not None)
            mix[label] = round(total)
            for cc, v in per.items():
                if v is not None:
                    by_country.setdefault(cc, {})[label] = round(v)
        generation = sum(v for k, v in mix.items() if k != "consumption")
        out["mix"] = mix
        out["byCountry"] = by_country
        out["generation"] = round(generation)
        renew = (mix.get("hydro") or 0) + (mix.get("wind") or 0)
        out["renewableShare"] = round(renew / generation * 100, 1) if generation else None
        print(f"  mix: hydro {mix.get('hydro'):,} MW, wind {mix.get('wind'):,}, "
              f"thermal {mix.get('thermal'):,}, nuclear {mix.get('nuclear'):,}"
              f"  ({out['renewableShare']}% hydro+wind)")

    try:
        flows = get_json("https://driftsdata.statnett.no/restapi/"
                         "PhysicalFlowMap/GetFlow")
    except Exception as e:
        print(f"  ! Statnett flows unavailable: {e}")
        flows = []

    links = flow_links(flows)
    if links:
        links, hidden = watch(flows, links, OUT.parent, get_json)
        if hidden:  # size known, direction not: no arrow is drawn for these
            out["flowsUnconfirmed"] = hidden
    out["flows"] = links
    print(f"  flows: {len(links)} links carrying power, "
          f"largest {links[0]['from']}->{links[0]['to']} {links[0]['mw']:,} MW"
          if links else "  flows: none")
    return out


# ------------------------------------------------------------- weather
def wind_vector_fields(doc, lat, lon):
    """MET model point, not an observation or a spatial grid."""
    try:
        props = doc["properties"]
        meta = props["meta"]
        step = props["timeseries"][0]
        details = step["data"]["instant"]["details"]
        units = meta["units"]
        coordinates = doc["geometry"]["coordinates"]
        speed, direction = details.get("wind_speed"), details.get("wind_from_direction")
        if doc["geometry"]["type"] != "Point" or len(coordinates) < 2:
            return {}
        if not all(number(x) for x in coordinates[:2]) or abs(coordinates[0]-lon) > .001 or abs(coordinates[1]-lat) > .001:
            return {}
        if units.get("wind_speed") != "m/s" or units.get("wind_from_direction") != "degrees":
            return {}
        if not number(speed) or not 0 <= speed <= 150 or not number(direction) or not 0 <= direction <= 360:
            return {}
        valid = datetime.fromisoformat(step["time"].replace("Z","+00:00"))
        updated = datetime.fromisoformat(meta["updated_at"].replace("Z","+00:00"))
        if valid.utcoffset() != timedelta(0) or updated.utcoffset() != timedelta(0):
            return {}
        return {"windPoint":[coordinates[0],coordinates[1]],"windFromDegrees":direction%360,
                "windValidAt":step["time"],"windVectorSource":"MET Norway Locationforecast 2.0",
                "windVectorLicense":"https://creativecommons.org/licenses/by/4.0/"}
    except (KeyError, IndexError, TypeError, ValueError, AttributeError):
        return {}


def collect_weather() -> dict:
    zones = {}
    for zone, (place, lat, lon) in ZONE_WEATHER.items():
        try:
            d = get_json("https://api.met.no/weatherapi/locationforecast/2.0/"
                         f"compact?lat={lat}&lon={lon}")
            steps = d["properties"]["timeseries"]
        except Exception as e:
            print(f"  ! {zone}: {e}")
            continue
        now = steps[0]["data"]["instant"]["details"]
        # The next two days is the horizon a price actually responds to.
        ahead = steps[:48]
        temps = [s["data"]["instant"]["details"].get("air_temperature")
                 for s in ahead]
        winds = [s["data"]["instant"]["details"].get("wind_speed")
                 for s in ahead]
        temps = [t for t in temps if t is not None]
        winds = [w for w in winds if w is not None]
        zones[zone] = {
            "place": place,
            "tempNow": now.get("air_temperature"),
            "windNow": now.get("wind_speed"),
            "tempMin": min(temps) if temps else None,
            "tempMax": max(temps) if temps else None,
            "windMean": round(statistics.mean(winds), 1) if winds else None,
            # Degree-hours below the heating threshold: the demand signal.
            "heatingDegreeHours": round(
                sum(max(0.0, HEATING_BASE_C - t) for t in temps), 1) if temps else None,
            "hours": len(temps),
        }
        from hydro_extended import point_weather
        zones[zone].update(point_weather(steps))
        zones[zone].update(wind_vector_fields(d, lat, lon))
        zones[zone]["sourceUpdatedAt"]=d.get("properties",{}).get("meta",{}).get("updated_at")
        zones[zone]["retrievedAt"]=datetime.now(timezone.utc).isoformat()
        print(f"  {zone}  {place:<13} {now.get('air_temperature')}C  "
              f"wind {now.get('wind_speed')} m/s  "
              f"HDH48 {zones[zone]['heatingDegreeHours']}")
    return zones


def main() -> int:
    try:
        previous = json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        previous = {}
    # Restore provider-authorized Nordic reference display, not commercial export.
    zones = collect_spot(previous.get("zones"))
    print("\nreservoirs")
    reservoirs = collect_reservoirs()
    if not reservoirs and previous.get("reservoirs"):reservoirs={**previous["reservoirs"],"stale":True}
    print("\nthe rest of Europe")
    europe = collect_europe()
    gb = None
    market = {}
    print("\ngas storage")
    gas = collect_gas_storage()
    from shared_energy import retain_gas, retain_news, refresh_shared
    gas = retain_gas(gas, previous.get("gasStorage") or {})
    # Daily cross-border gas flows, LNG and storage per country (ENTSOG TP, at most every 6 h).
    try:
        from entsog_flows import refresh as refresh_entsog_flows
        refresh_entsog_flows(OUT.parent)
        refresh_entsog_flows(OUT.parent, period="hour")  # hourly flows, at most once an hour
    except Exception as e:
        print(f"  ! ENTSOG gas flows: {type(e).__name__}; last-good file retained")
    try:
        refresh_shared(OUT.parent / "entsoe-open.json", get_json)
    except Exception as e:
        print(f"  ! shared ENTSO-E: {type(e).__name__}: {e}; last-good file retained")
    try:
        from large_outages import refresh as refresh_large_outages
        refresh_large_outages(OUT.parent, get_json)
    except Exception as e:
        print(f"  ! plant and line outages: {type(e).__name__}; last-good file retained")
    fuel, france = {}, {}
    # Nordic generation mix and cross-border flows from Statnett's open operational data.
    print("\ngrid (Statnett)")
    try:
        grid = collect_grid()
    except Exception as e:
        print(f"  ! Statnett grid: {type(e).__name__}")
        grid = {}
    if grid.get("generation") or grid.get("flows"):
        grid.update(source="Statnett driftsdata", sourceUrl="https://driftsdata.statnett.no/",
                    checkedAt=datetime.now(timezone.utc).replace(microsecond=0).isoformat())
    elif (previous.get("grid") or {}).get("generation"):
        grid = {**previous["grid"], "stale": True}  # last good snapshot, clearly marked
    print("\nweather")
    snow_snapshot=None
    weather = collect_weather()
    for key,row in (previous.get("weather") or {}).items():
        if key not in weather:weather[key]={**row,"stale":True}
    try:
        from weather_geography import refresh as refresh_weather_geography
        snow_snapshot=refresh_weather_geography(OUT.parent)
    except Exception as e:
        print("  ! weather geography:",type(e).__name__)
    commodities = []
    try:
        from hydro_extended import refresh_plants
        refresh_plants(OUT.parent / "hydro-plants-v1.json", get_json)
    except Exception as e:
        print(f"  ! NVE plant database: {e}")
    try:
        from hydro_extended import refresh_geometry
        refresh_geometry(OUT.parent / "norway-zones-v1.json", get_json)
    except Exception as e:
        print(f"  ! NVE zone geometry: {e}")
    from energy_geography import collect_all
    collect_all(OUT.parent, get_json)
    from asset_reference import europe as refresh_european_plants, owners
    for task in (owners, refresh_european_plants):
        try:
            task(OUT.parent)
        except Exception as e:
            print('  ! asset reference:', task.__name__, type(e).__name__)

    try:
        from economic_reference import refresh
        restored=refresh(OUT.parent,get_json,previous.get('fuel'))
        fuel=(restored or {}).get("fuel",fuel)
    except Exception as e:
        print("  ! economic reference:",type(e).__name__,"; last-good fuel retained")
        fuel=previous.get("fuel") or fuel
    try:
        from intl_fuel_export import refresh as refresh_intl_fuel
        refresh_intl_fuel(OUT.parent)
    except Exception as e:
        print('  ! international fuel:',type(e).__name__,'; last-good file retained')
    try:
        from economics_export import refresh as refresh_economics
        refresh_economics(OUT.parent)
    except Exception as e:
        print('  ! economics:',type(e).__name__,'; last-good file retained')
    from nordic_observations import refresh as refresh_observations
    refresh_observations(OUT.parent)
    try:
        from gb_renewable_mix import refresh as refresh_gb_mix
        refresh_gb_mix(OUT.parent)
    except Exception as e:
        print('  ! GB renewable mix:',type(e).__name__,'; last-good source retained')
    try:
        from gb_carbon_intensity import refresh as refresh_gb_carbon
        refresh_gb_carbon(OUT.parent)
    except Exception as e:
        print('  ! GB carbon intensity:',type(e).__name__,'; last-good source retained')
    try:
        from gb_fuel_mix import refresh as refresh_gb_fuel
        refresh_gb_fuel(OUT.parent)
    except Exception as e:
        print('  ! GB fuel mix (Elexon):',type(e).__name__,'; last-good source retained')
    # Europe-wide mix, load, physical flows and Continental frequency (Energy-Charts, CC BY 4.0). Rate limited
    # upstream, so each run refreshes the oldest countries within a fixed time budget.
    # The Europe grid layer (scripts/europe_grid.py) has its own job, europe-grid.yml, every 30 minutes.
    try:
        from ember_renewables import refresh as refresh_ember
        refresh_ember(OUT.parent)
    except Exception as e:
        print('  ! Ember renewable series:',type(e).__name__,'; last-good source retained')
    try:
        from eia_state_renewables import refresh as refresh_state
        refresh_state(OUT.parent)
    except Exception as e:
        print('  ! EIA state series:',type(e).__name__,'; last-good source retained')
    stories = []
    payload = {
        "generated": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "zones": zones,
        "reservoirs": reservoirs,
        "europe": europe,
        "marketIndex":gb,
        "market": market,
        "grid": grid,
        "gasStorage": gas,
        "fuel": fuel,
        "france": france,
        "weather": weather,
        "commodities": commodities,
        "news": stories,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # Serialize before replacing the last good snapshot. A bad source must
    # never leave a truncated or non-standard JSON file on the VPS.
    from hydro_extended import write_json
    from open_history import append as append_open_history
    from publication_policy import project_snapshot, project_shared
    payload = project_snapshot(payload)
    shared_path=OUT.parent / "entsoe-open.json"
    if shared_path.exists():
        write_json(shared_path,project_shared(json.loads(shared_path.read_text(encoding="utf-8"))))
    append_open_history(OUT.parent,payload,snow_snapshot)
    write_json(OUT, payload)
    from hydro_archive import append_snapshot
    append_snapshot(OUT.parent / "hydro-v1.json", payload)
    try:
        from economic_reference import archive_weather
        archive_weather(OUT.parent,payload)
    except Exception as e:
        print("  ! weather vintage:",type(e).__name__)
    try:
        from hydro_validation import refresh
        refresh(OUT.parent)
    except Exception as e:
        print("  ! hydro baseline:",type(e).__name__)
    print(f"\nwrote {OUT.relative_to(ROOT)}  "
          f"{len(zones)} Nordic + {len(europe)} European zones, "
          f"{len(commodities)} instruments, "
          f"{len(stories)} stories")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
