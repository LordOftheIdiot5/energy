"""Downloads the hourly history the hour simulation is built and tested on, into a folder OUTSIDE the repo.

Free public sources, no account and no key:
- eSett Open Data: use (EXP15), production by type (EXP16) and the day-ahead price per area (EXP14: the imbalance
  price less its published difference from spot), settled hourly values for all twelve Nordic price areas;
- Energinet Energi Data Service: Danish production by type (eSett lists all Danish production as "other");
- NVE: weekly reservoir content per Norwegian price area;
- JAO Nordic publication tool: the most each border could trade (maxExchanges) and the most each area
  could send or take in all (maxNetPos), hour by hour;
- Statnett driftsdata: measured flows on the borders (its history leaves out the borders inside Norway and from Norway to
  Sweden and Finland);
- Energy-Charts: day-ahead prices in the neighbouring countries; Elexon: the British market index price;
  ECB: the pound-euro rate.

Every file is kept and never fetched twice, so a stopped run carries on where it was.
Usage: python scripts/nordic_hours_fetch.py --cache <folder> [--only esett,jao,flows,history,outside]
"""
from __future__ import annotations

import argparse
import json
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

day = lambda y, m, d: datetime(y, m, d, tzinfo=timezone.utc)
START, END = day(2025, 11, 1), day(2026, 12, 22)
PARTS = [(START, day(2026, 12, 1)), (day(2026, 12, 1), END)]      # fetched in two parts, so names stay the same on a re-run
UA = "energy-research/1.0"
MBA = {"NO1": "10YNO_1________2", "NO2": "10YNO_2________T", "NO3": "10YNO_3________J", "NO4": "10YNO_4________9",
       "NO5": "10Y1001A1001A48H", "SE1": "10Y1001A1001A44P", "SE2": "10Y1001A1001A45N", "SE3": "10Y1001A1001A46L",
       "SE4": "10Y1001A1001A47J", "FI": "10YFI_1________U", "DK1": "10YDK-1--------W", "DK2": "10YDK-2--------M"}
OUTSIDE = ["DE-LU", "NL", "PL", "LT", "EE"]


class Pace:
    """At most one request every `gap` seconds, however many threads ask."""
    def __init__(self, gap):
        self.gap, self.next, self.lock = gap, 0.0, threading.Lock()

    def wait(self):
        with self.lock:
            now = time.monotonic()
            at = max(now, self.next)
            self.next = at + self.gap
        time.sleep(max(0, at - now))


def get(url, pace, tries=4):
    for n in range(tries):
        pace.wait()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or n == tries - 1:
                raise
            time.sleep(min(90, float(e.headers.get("Retry-After") or 20 * (n + 1))))
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if n == tries - 1:
                raise
            time.sleep(5 * (n + 1))


def save(path, url, pace):
    if path.exists():
        return False
    raw = get(url, pace)
    json.loads(raw)                       # a page that is not JSON is never kept
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    tmp.write_bytes(raw)
    tmp.replace(path)
    return True


def months():
    t = START
    while t < END:
        n = (t.replace(day=28) + timedelta(days=5)).replace(day=1)
        yield t, min(n, END)
        t = n


def flow_hours():
    """The hours the flow test needs: days 8-21 of every month (test week and the week before it, for the baselines)
    and days 1-7 of four months (the working days the rules may be chosen on)."""
    t = datetime(2025, 12, 1, tzinfo=timezone.utc)
    while t < END:
        if 8 <= t.day <= 21 or (t.day <= 7 and t.month in (2, 5, 8, 11)):
            yield t
        t += timedelta(hours=1)


def run(jobs, pace, workers, name):
    done = bad = 0
    with ThreadPoolExecutor(workers) as pool:
        for f in [pool.submit(save, p, u, pace) for p, u in jobs]:
            try:
                done += f.result()
            except Exception as e:                      # noted, and tried again on the next run
                bad += 1
                if bad < 4:
                    print(f"  ! {name}: {type(e).__name__} {str(e)[:120]}", flush=True)
    print(f"{name}: {done} fetched, {bad} failed, {len(jobs)} wanted", flush=True)


def esett(c):
    iso = lambda t: t.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    jobs = []
    for a, code in MBA.items():
        for s, e in months():
            tail = f"start={iso(s)}&end={iso(e)}&resolution=hour&mba={code}"
            for x in ("EXP14", "EXP15", "EXP16"):
                jobs.append((c / "esett" / f"{x}-{a}-{s:%Y-%m}.json", f"https://api.opendata.esett.com/{x}/Aggregate?{tail}"))
    run(jobs, Pace(0.4), 3, "esett")


def jao(c):
    jobs = []
    for t, end in PARTS:
        while t < end:
            e = min(t + timedelta(days=2), end)
            for folder, what in (("jao", "maxExchanges"), ("jao-area", "maxNetPos")):
                jobs.append((c / folder / f"{t:%Y-%m-%d}.json",
                             f"https://publicationtool.jao.eu/nordic/api/data/{what}?filter=%7B%7D&skip=0&take=400"
                             f"&fromUtc={t:%Y-%m-%d}T00:00:00.000Z&toUtc={e:%Y-%m-%d}T00:00:00.000Z"))
            t = e
    run(jobs, Pace(0.7), 2, "jao")


def denmark(c):
    run([(c / "denmark" / f"{s:%Y-%m-%d}.json", "https://api.energidataservice.dk/dataset/GenerationProdTypeExchange"
          f"?start={s:%Y-%m-%d}T00:00&end={e:%Y-%m-%d}T00:00&timezone=UTC&limit=0") for s, e in PARTS], Pace(20), 1, "Denmark")


def water(c):
    run([(c / "nve-reservoirs.json", "https://biapi.nve.no/magasinstatistikk/api/Magasinstatistikk/HentOffentligData")], Pace(1), 1, "NVE")


def flows(c):
    run([(c / "flows" / f"{t:%Y-%m-%dT%H}.json",
          f"https://driftsdata.statnett.no/restapi/PhysicalFlowMap/GetFlow?Ticks={int(t.timestamp()) * 1000}")
         for t in flow_hours()], Pace(0.25), 4, "flows")


def outside(c):
    pace = Pace(32)
    jobs = []
    for z in OUTSIDE:
        for s, e in ((START, day(2026, 5, 1)), (day(2026, 5, 1), day(2026, 12, 1)), PARTS[1]):
            jobs.append((c / "outside" / f"{z}-{s:%Y-%m}.json", f"https://api.energy-charts.info/v2/price?bzn={z}&start={s:%Y-%m-%d}&end={e:%Y-%m-%d}"))
    gb = []
    for t, end in PARTS:
        while t < end:
            e = min(t + timedelta(days=7), end)
            gb.append((c / "outside" / f"GB-{t:%Y-%m-%d}.json",
                       "https://data.elexon.co.uk/bmrs/api/v1/balancing/pricing/market-index?format=json&dataProviders=APXMIDP"
                       f"&from={t:%Y-%m-%d}T00:00Z&to={e:%Y-%m-%d}T00:00Z"))
            t = e
    fx = [(c / "outside" / f"gbp-{END:%Y-%m-%d}.json", f"https://data-api.ecb.europa.eu/service/data/EXR/D.GBP.EUR.SP00.A?format=jsondata&startPeriod={START:%Y-%m-%d}&endPeriod={END:%Y-%m-%d}")]
    run(gb, Pace(0.7), 2, "Britain")
    run(fx, Pace(1), 1, "ECB")
    run(jobs, pace, 1, "neighbour prices")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, required=True)
    ap.add_argument("--only", default="esett,denmark,water,jao,outside,flows")
    a = ap.parse_args(argv)
    for name in a.only.split(","):
        {"esett": esett, "jao": jao, "flows": flows, "outside": outside, "denmark": denmark, "water": water}[name](a.cache)


if __name__ == "__main__":
    main()
