"""European day-ahead prices for energy.json: today, tomorrow and yesterday per price zone.

A day-ahead price is set once, the afternoon before. So each day is fetched once, stored as "nextDay" and becomes
today's row when the date changes, without asking again. A source that is down after midnight cannot empty the map.

Order per zone: Energy-Charts (open licence for most zones), then Energinet, then ENTSO-E through Stockwatch.
Each day keeps the source, licence and retrieval time it really came from. A zone without a complete price day for
today keeps its last row marked stale: it is never relabelled as today's.
"""
from __future__ import annotations

import time
import urllib.error
from datetime import date, datetime, timedelta, timezone
from http.client import HTTPException

import eds_prices
from delivery_prices import LOCAL, bounds, european_day
from price_history import EUROPE_FIELDS, europe_previous_day
from price_rights import (ATTRIBUTED_SOURCE, ATTRIBUTED_ZONES, EDS_ZONES, ENTSOE_BASIS, ENTSOE_LICENSE, ENTSOE_SOURCE,
                          ENTSOE_URL, ENTSOE_ZONES, OPEN_ZONES, RIGHTS_BASIS, displayable, eur_mwh, permitted)

# Energy-Charts answers 429 after three or four quick calls.
GAP_SECONDS = 31
LONGEST_WAIT = 120       # a longer Retry-After ends that source for this run
CHARTS_SECONDS = 600     # all Energy-Charts requests of one run together
TIMEOUT = 25
GIVE_UP_AFTER = 2        # failures in a row before a source is left alone for the rest of the run
TOMORROW_FROM = 13       # local hour; the market publishes at about 12:45-12:57

# (zone, name, country). Energy-Charts first where price_rights allows it, else the first source that has the zone.
ZONES = [
    ("DK1", "Denmark west", "DK"), ("DK2", "Denmark east", "DK"),
    ("FI", "Finland", "FI"), ("DE-LU", "Germany", "DE"),
    ("NL", "Netherlands", "NL"), ("BE", "Belgium", "BE"),
    ("FR", "France", "FR"), ("AT", "Austria", "AT"),
    ("CH", "Switzerland", "CH"), ("ES", "Spain", "ES"),
    ("PL", "Poland", "PL"), ("IT-North", "Italy north", "IT"),
    ("NO2", "Southern Norway", "NO"), ("SE4", "Southern Sweden", "SE"),
    ("CZ", "Czechia", "CZ"), ("HU", "Hungary", "HU"), ("SI", "Slovenia", "SI"),
    ("SE3", "Central Sweden", "SE"),
    ("PT", "Portugal", "PT"), ("IE-SEM", "Ireland (whole island)", "IE"),
    ("EE", "Estonia", "EE"), ("LV", "Latvia", "LV"), ("LT", "Lithuania", "LT"),
    ("SK", "Slovakia", "SK"), ("HR", "Croatia", "HR"), ("RO", "Romania", "RO"),
    ("BG", "Bulgaria", "BG"), ("GR", "Greece", "GR"), ("RS", "Serbia", "RS"),
    ("ME", "Montenegro", "ME"), ("MK", "North Macedonia", "MK"), ("AL", "Albania", "AL"),
    ("XK", "Kosovo", "XK"), ("CY", "Cyprus", "CY"),
    ("IT-Centre-North", "Italy centre-north", "IT"), ("IT-Centre-South", "Italy centre-south", "IT"),
    ("IT-South", "Italy south", "IT"), ("IT-Calabria", "Calabria", "IT"),
    ("IT-Sicily", "Sicily", "IT"), ("IT-Sardinia", "Sardinia", "IT"),
]


class Down(Exception):
    """The source did not answer (as opposed to: it answered, but not with a complete day)."""


def _stamp() -> str:
    return datetime.now(timezone.utc).isoformat()


class Charts:
    """Energy-Charts, spaced out, and left alone after repeated failures."""

    def __init__(self, get_json, sleep=time.sleep, clock=time.monotonic):
        self.get_json, self.sleep, self.clock = get_json, sleep, clock
        self.started, self.last, self.failures, self.stopped = None, None, 0, None
        self.unpublished: dict[str, int] = {}

    def offers(self, zone: str) -> bool:
        return zone in OPEN_ZONES or zone in ATTRIBUTED_ZONES

    def _request(self, url: str):
        if self.last is not None:
            wait = GAP_SECONDS - (self.clock() - self.last)
            if wait > 0:
                self.sleep(wait)
        try:
            return self.get_json(url, timeout=TIMEOUT)
        finally:
            self.last = self.clock()

    def day(self, zone: str, day: date) -> dict | None:
        key = day.isoformat()
        if self.stopped or self.unpublished.get(key, 0) >= GIVE_UP_AFTER:
            return None
        if self.started is None:
            self.started = self.clock()
        elif self.clock() - self.started > CHARTS_SECONDS:
            self.stopped = "time used up"
            print("  ! Energy-Charts: time for this run used up; backups take over")
            return None
        start, end = bounds(day)
        url = (f"https://api.energy-charts.info/price?bzn={zone}&start={start.strftime('%Y-%m-%dT%H:%MZ')}"
               f"&end={(end - timedelta(minutes=1)).strftime('%Y-%m-%dT%H:%MZ')}")
        try:
            doc = self._with_limit(url)
            self.failures = 0
        except Down as e:
            self.failures += 1
            print(f"  ! {zone} {key}: Energy-Charts {e}")
            if self.failures >= GIVE_UP_AFTER:
                self.stopped = str(e)
            if self.stopped:
                print("  ! Energy-Charts left alone for the rest of this run")
            return None
        lic = doc.get("license_info") if isinstance(doc, dict) else None
        is_open = permitted(zone, lic)
        if doc is None or not eur_mwh(doc.get("unit")) or not (
                is_open or (zone in ATTRIBUTED_ZONES and isinstance(lic, str) and lic.strip())):
            if doc is not None:
                print(f"  ! {zone}: unverified price licence or units; omitted")
            row = None
        else:
            try:
                row = european_day(doc, day)
            except ValueError as e:
                print(f"  ! {zone} {key}: Energy-Charts {e}")
                row = None
        if row is None:
            self.unpublished[key] = self.unpublished.get(key, 0) + 1
            return None
        self.unpublished[key] = 0
        source = {"priceSource": "Energy-Charts.info / Bundesnetzagentur | SMARD.de"} if is_open else {
            "priceSource": ATTRIBUTED_SOURCE, "rightsBasis": RIGHTS_BASIS}
        return {**row, **source, "licenseInfo": lic, "sourceUrl": url, "retrievedAt": _stamp()}

    def _with_limit(self, url: str):
        """The answer, or None when the source has no such day. One wait after "too many requests", none after a timeout."""
        for attempt in range(2):
            try:
                return self.get_json_or_none(url)
            except urllib.error.HTTPError as e:
                if e.code != 429:
                    raise Down(f"HTTP {e.code}") from e
                after = str((e.headers or {}).get("Retry-After", ""))
                wait = max(GAP_SECONDS * 2, int(after) if after.isdigit() else 0)
                if attempt or wait > LONGEST_WAIT:
                    self.stopped = "too many requests"
                    raise Down("too many requests") from e
                self.sleep(wait)
            except ValueError as e:     # not JSON
                raise Down("unreadable answer") from e
            except (OSError, HTTPException) as e:   # timeouts, refused or cut connections, DNS
                raise Down(type(e).__name__) from e

    def get_json_or_none(self, url: str):
        try:
            return self._request(url)
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            raise


class Energinet:
    """One request per day for all its zones."""

    def __init__(self, get_json):
        self.get_json, self.docs = get_json, {}

    def offers(self, zone: str) -> bool:
        return zone in EDS_ZONES

    def day(self, zone: str, day: date) -> dict | None:
        url = eds_prices.url(day)
        if day not in self.docs:
            try:
                self.docs[day] = self.get_json(url, timeout=TIMEOUT)
            except Exception as e:
                self.docs[day] = None
                print(f"  ! {day}: Energinet {type(e).__name__}")
        if self.docs[day] is None:
            return None
        try:
            return eds_prices.delivery_row(self.docs[day], zone, "", "", day, url, _stamp())
        except ValueError as e:
            print(f"  ! {zone} {day}: Energinet {e}")
            return None


class Entsoe:
    """One file for all zones, read at most once per run and only when a backup is needed."""

    def __init__(self, get_json):
        self.get_json, self.doc = get_json, None

    def offers(self, zone: str) -> bool:
        return zone in ENTSOE_ZONES

    def day(self, zone: str, day: date) -> dict | None:
        if self.doc is None:
            try:
                self.doc = self.get_json(ENTSOE_URL, timeout=TIMEOUT)
            except Exception as e:
                print(f"  ! ENTSO-E prices (Stockwatch): {type(e).__name__}")
            if not isinstance(self.doc, dict) or self.doc.get("schemaVersion") != 1 or self.doc.get("unit") != "EUR/MWh":
                self.doc = {}
        try:
            got = self.doc["zones"][zone]["days"][day.isoformat()]
        except (KeyError, TypeError):
            return None
        try:
            first, step = datetime.fromisoformat(got["startUtc"].replace("Z", "+00:00")), got["resolutionMinutes"] * 60
            stamps = [int(first.timestamp()) + i * step for i in range(len(got["prices"]))]
            row = european_day({"unix_seconds": stamps, "price": got["prices"]}, day, zone)
        except (KeyError, TypeError, ValueError, AttributeError) as e:
            print(f"  ! {zone} {day}: ENTSO-E {e}")
            return None
        return {**row, "priceSource": ENTSOE_SOURCE, "licenseInfo": ENTSOE_LICENSE, "rightsBasis": ENTSOE_BASIS,
                "sourceUrl": ENTSOE_URL, "retrievedAt": got.get("fetchedAt") or _stamp()}


def _day(row: dict | None) -> dict | None:
    """Only the price day: no zone name, no neighbouring days."""
    return {k: row[k] for k in EUROPE_FIELDS if k in row} if row else None


def _stored(zone: str, prior: dict, wanted: date) -> dict | None:
    """That day from the previous run, wherever it stood there."""
    for d in (prior, prior.get("nextDay")):
        if isinstance(d, dict) and d.get("date") == wanted.isoformat() and d.get("complete") is True \
                and d.get("cents") and displayable(zone, d):
            return _day(d)
    return None


def collect(previous: dict, get_json, now: datetime | None = None, sleep=time.sleep, clock=time.monotonic,
            zones=None) -> list[dict]:
    local = (now or datetime.now(timezone.utc)).astimezone(LOCAL)
    today, tomorrow = local.date(), local.date() + timedelta(days=1)
    zones = ZONES if zones is None else zones
    charts, energinet, entsoe = Charts(get_json, sleep, clock), Energinet(get_json), Entsoe(get_json)
    sources = (charts, energinet, entsoe)
    got: dict[tuple[str, date], dict] = {}
    for zone, _, _ in zones:
        for day in (today, tomorrow):
            row = _stored(zone, previous.get(zone) or {}, day)
            if row:
                got[zone, day] = row

    # Today for every zone first: that is what the map shows now.
    for day in [today] + ([tomorrow] if local.hour >= TOMORROW_FROM else []):
        for zone, _, _ in zones:
            if (zone, day) in got:
                continue
            row = next(filter(None, (s.day(zone, day) for s in sources if s.offers(zone))), None)
            if row:
                got[zone, day] = _day(row)
    # A day that came from a backup is asked again at Energy-Charts, whose open licence lets it into the price history.
    for zone, _, _ in zones:
        row = got.get((zone, today))
        if row and zone in OPEN_ZONES and not row["sourceUrl"].startswith("https://api.energy-charts.info/"):
            better = charts.day(zone, today)
            if better:
                got[zone, today] = _day(better)

    out = []
    for zone, name, country in zones:
        prior, row = previous.get(zone) or {}, got.get((zone, today))
        if row is None:
            if not displayable(zone, prior):
                print(f"  {zone:<16}no price for today")
                continue
            row = dict(prior, stale=True)
            row.pop("nextDay", None)
        else:
            row = {**row, "stale": False, "previousDay": europe_previous_day(prior, today)}
            if (zone, tomorrow) in got:
                row["nextDay"] = got[zone, tomorrow]
        # A stored "tomorrow" is published without these two; without marketType the publication drops the whole zone.
        row.update(zone=zone, name=name, country=country, unit="eurocent/kWh", marketType="day_ahead", points=len(row["cents"]))
        out.append(row)
        print(f"  {zone:<16}{row['min']:>6.2f}-{row['max']:>6.2f} c/kWh  {row.get('priceSource')}"
              + ("  +tomorrow" if row.get("nextDay") else "") + ("  (old: " + row["date"] + ")" if row["stale"] else ""))
    fresh = sum(not r["stale"] for r in out)
    print(f"  {fresh} of {len(zones)} zones have today's price, {sum('nextDay' in r for r in out)} have tomorrow's")
    return out
