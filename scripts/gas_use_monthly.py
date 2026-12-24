"""Gas use per country as an average per day over the newest month, for countries without a daily figure we can trust.

Writes data/gas-use-monthly-v1.json, which gas-use.js reads. Runs in .github/workflows/daily-briefing.yml. The file is only
written when a figure changed, and a source that does not answer keeps the countries it gave last time.

Sources, gross calorific value:
  Eurostat nrg_cb_gasm, inland consumption (IC_CAL_MG).
  Switzerland, which Eurostat does not have: net imports from the gas industry (VSG), published by the Swiss Federal Office of
  Energy. The country has almost no production and no large store, and 2022 to 2025 are within 1% of its yearly gas balance.

The rules, the same for every country:
  1. A country is trusted when its twelve months add up to within YEAR of its official yearly figure in at least MIN_YEARS of the
     newest CHECK_YEARS years. Norway (135% and 125%) and Albania fail: there the monthly figure is the small rest between
     large flows in and out, and swings from month to month.
  2. The newest month counts when it is above 0 and at least LOW of the same month a year before; else the one before it. Eurostat
     has 0 for Spain in August 2026, and shows half-filled months.
  3. The page shows a month only while it is one of the newest MAX_MONTHS finished months. Older ones are told in words only.
"""
from __future__ import annotations

import argparse
import calendar
import csv
import io
import json
import sys
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gas_use_yearly as yearly  # noqa: E402

NAME = "gas-use-monthly-v1.json"
YEAR, MIN_YEARS, CHECK_YEARS, LOW, MAX_MONTHS = .15, 2, 3, .3, 3
MONTHLY = yearly.API + "nrg_cb_gasm?format=JSON&unit=TJ_GCV&siec=G3000&nrg_bal=IC_CAL_MG&sinceTimePeriod="
TOTALS = yearly.API + "nrg_cb_gas?format=JSON&unit=TJ_GCV&siec=G3000&nrg_bal=IC_OBS&sinceTimePeriod="
SWISS = "https://www.bfe-ogd.ch/ogd111/ogd111_gas_nettoimport.csv"
SWISS_BALANCE = "https://www.uvek-gis.admin.ch/BFE/ogd/115/ogd115_gest_bilanz.csv"
GROSS = 1.11     # the Swiss balance is in net calorific value
SOURCES = {
    "eurostat": dict(name="Eurostat, monthly gas supply (nrg_cb_gasm)", short="Eurostat", credit="Eurostat",
                     url="https://ec.europa.eu/eurostat/databrowser/product/view/nrg_cb_gasm",
                     licence="Eurostat copyright notice: reuse allowed with the source named"),
    "bfe": dict(name="Swiss Federal Office of Energy, monthly net imports of gas (VSG)", short="Swiss Federal Office of Energy, net imports", credit="BFE/VSG",
                url="https://opendata.swiss/en/dataset/energiedashboard-ch-monatliche-gas-nettoimporte-vsg",
                licence="opendata.swiss, open use, the source must be named"),
}


def download(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "nordl-energy"}), timeout=90) as r:
        return r.read()


def table(d: dict) -> tuple:
    """({country: {period: GWh}}, {country: {period: flag}}, names) from a Eurostat table with one item."""
    if d["id"][-2:] != ["geo", "time"] or any(n != 1 for n in d["size"][:-2]):
        raise ValueError("Eurostat table shape")
    geo, times = (sorted(x, key=x.get) for x in (d["dimension"][k]["category"]["index"] for k in ("geo", "time")))
    values, flags = {}, {}
    for at, tj in d["value"].items():
        g, t = divmod(int(at), len(times))
        cc = yearly.CODES.get(geo[g], geo[g])
        if len(cc) == 2:
            values.setdefault(cc, {})[times[t]] = tj / 3.6
            flags.setdefault(cc, {})[times[t]] = (d.get("status") or {}).get(at)
    return values, flags, {yearly.CODES.get(k, k): v for k, v in d["dimension"]["geo"]["category"]["label"].items()}


def judge(name: str, source: str, months: dict, totals: dict, flags: dict) -> dict | None:
    """months {"2026-11": GWh}, totals {"2025": GWh}. None for a country without any use."""
    if not any(v > 0 for v in months.values()):
        return None
    ratio = {}
    for y in sorted(totals, reverse=True):
        twelve = [months.get(f"{y}-{m:02d}") for m in range(1, 13)]
        if totals[y] and None not in twelve and len(ratio) < CHECK_YEARS:
            ratio[y] = round(sum(twelve) / totals[y], 2)
    trusted = sum(abs(r - 1) <= YEAR for r in ratio.values()) >= MIN_YEARS

    def good(m):
        before = months.get(f"{int(m[:4]) - 1}{m[4:]}")
        return months[m] > 0 and not (before and months[m] < LOW * before)
    newest = next((m for m in sorted(months, reverse=True) if good(m)), None)
    if not newest:
        return None
    n = calendar.monthrange(int(newest[:4]), int(newest[5:]))[1]
    return dict(name=name, source=source, month=newest, gwhPerDay=round(months[newest] / n, 1),
                estimated="e" in (flags.get(newest) or ""), trusted=trusted, yearCheck=ratio)


def from_eurostat(today: date, get=download) -> dict:
    values, flags, names = table(json.loads(get(MONTHLY + f"{today.year - CHECK_YEARS}-01")))
    totals, _, _ = table(json.loads(get(TOTALS + str(today.year - CHECK_YEARS))))
    names["XK"] = "Kosovo"
    rows = {cc: judge(names[cc], "eurostat", v, totals.get(cc, {}), flags[cc]) for cc, v in sorted(values.items())}
    rows = {cc: c for cc, c in rows.items() if c}
    if sum(c["trusted"] for c in rows.values()) < 20:
        raise ValueError("Eurostat: too few countries")
    return rows


def from_swiss(today: date, get=download) -> dict:
    months = {f"{y}-{int(m):02d}": float(v) for y, m, v in
              (r for r in csv.reader(io.StringIO(get(SWISS).decode("utf-8", "replace"))) if len(r) == 3 and r[0].isdigit() and r[2] not in ("", "NA"))
              if int(y) >= today.year - CHECK_YEARS}
    totals = {r[0]: float(r[3]) / 3.6 * GROSS for r in csv.reader(io.StringIO(get(SWISS_BALANCE).decode("utf-8", "replace")))
              if len(r) == 4 and r[1:3] == ["Bruttoverbrauch", "Gas"] and r[3] != "NA" and int(r[0]) >= today.year - CHECK_YEARS}
    c = judge("Switzerland", "bfe", months, totals, {})
    if not c or not c["trusted"]:
        raise ValueError("Swiss file")
    return {"CH": c}


def validate(d: dict) -> dict:
    if d.get("schemaVersion") != 1 or not d.get("countries") or not all(s.get(k) for s in d["sources"].values() for k in ("name", "short", "url", "credit", "licence")):
        raise ValueError("monthly gas use")
    for cc, c in d["countries"].items():
        date(int(c["month"][:4]), int(c["month"][5:]), 1)
        fits = sum(abs(r - 1) <= YEAR for r in c["yearCheck"].values()) >= MIN_YEARS
        if len(cc) != 2 or c["source"] not in d["sources"] or not c["gwhPerDay"] > 0 or c["trusted"] != fits:
            raise ValueError("monthly gas use: " + cc)
    return d


def refresh(path: Path, now: datetime, get=download) -> bool:
    """True when the file was written. Each source stands alone; one that fails keeps its last good countries."""
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    rows = {}
    for source, read in (("eurostat", from_eurostat), ("bfe", from_swiss)):
        try:
            rows.update(read(now.date(), get))
        except Exception as error:  # noqa: BLE001 - any failure of a source must leave its last good figures
            print(f"{source}: kept the last good figures ({type(error).__name__}: {error})")
            rows.update({cc: c for cc, c in old.get("countries", {}).items() if c["source"] == source})
    rows = dict(sorted(rows.items()))
    d = dict(schemaVersion=1, changedAt=now.isoformat(timespec="seconds").replace("+00:00", "Z"), unit="GWh per day, average over the month, gross calorific value",
             maxMonths=MAX_MONTHS, sources=SOURCES, countries=rows,
             rule=f"Trusted when twelve months are within {YEAR:.0%} of the official year in at least {MIN_YEARS} of the newest {CHECK_YEARS} years. Shown only for the newest {MAX_MONTHS} finished months.")
    same = {k: v for k, v in old.items() if k != "changedAt"} == {k: v for k, v in json.loads(json.dumps(d)).items() if k != "changedAt"}
    if same:
        return False
    text = json.dumps(validate(d), ensure_ascii=False, indent=1) + "\n"
    part = path.with_suffix(".part")
    part.write_text(text, encoding="utf-8", newline="\n")
    part.replace(path)
    return True


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "data" / NAME)
    a = ap.parse_args()
    print("written" if refresh(a.out, datetime.now(timezone.utc)) else "no change")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
