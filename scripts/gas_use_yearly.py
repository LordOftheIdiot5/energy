"""Which countries use no gas, or very little? From Eurostat's yearly figures, never from an empty feed.

Writes data/gas-use-yearly-v1.json, which gas-use.js reads. Run by hand once a year, when Eurostat has a new year
(the page stops using a figure that is MAX_YEARS old).  python scripts/gas_use_yearly.py

Sources: the energy balance nrg_bal_c (gross inland
consumption, GIC, of gas and of all energy: what a country uses itself, without the fuel sold to ships in international traffic,
which is most of the energy that passes through Malta) and the gas table nrg_cb_gas
(use, imports and production, gross calorific value).

The rule, the same for every country, on its newest YEARS years in the energy balance, which must follow each other:
  none    use, imports and production of gas are all given as exactly 0 in every one of those years. A blank is not a zero.
          Liechtenstein has a use of 0 but imports 223 GWh, so it does not pass.
  little  gas is more than 0 but at most LITTLE of all the energy the country uses, in every one of those years.
  (null)  anything else. The yearly figure is still given when there is one.
The gas table can be a year ahead of the balance. A later year with more gas than the rule allows stops "none"; a later 0 proves
nothing, because Eurostat shows 0 before a country has reported (North Macedonia: 3,817 GWh in 2024, then 0).
The amount shown is from the newest year in which both tables agree (gross and net calorific value differ by about 10%; AGREE is the
room for that ratio). Half-filled years drop out: Slovakia 2025 has 951 GWh in the gas table, while gas is 22% of its energy.
The amount (inland consumption, gross calorific value) can be a little above the balance's gas times 1.11: Sweden 2025 is 9.0 TWh
against 8.5. The amount comes from the gas table, the share from the balance.
A share is used and not an amount, so that small and large countries are judged alike.
"""
from __future__ import annotations

import argparse
import itertools
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

NAME = "gas-use-yearly-v1.json"
LITTLE, YEARS, MAX_YEARS = .02, 3, 3
NET, AGREE = .9, .1
API = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
BALANCE = API + "nrg_bal_c?format=JSON&unit=TJ&siec=TOTAL&siec=G3000&nrg_bal=GIC&nrg_bal=IMP&nrg_bal=PPRD&sinceTimePeriod="
GAS = API + "nrg_cb_gas?format=JSON&unit=TJ_GCV&siec=G3000&nrg_bal=IC_OBS&nrg_bal=IMP&nrg_bal=IPRD&nrg_bal=NRG_E&sinceTimePeriod="
SOURCE = dict(name="Eurostat, yearly energy balances (nrg_bal_c) and gas supply (nrg_cb_gas)", credit="Eurostat",
              url="https://ec.europa.eu/eurostat/databrowser/product/view/nrg_cb_gas",
              licence="Eurostat copyright notice: reuse allowed with the source named")
NOTES = {"SE": "ENTSOG counts Sweden and Denmark as one gas zone, so it has no daily figure for Sweden alone."}
CODES = {"EL": "GR", "UK": "GB"}


def table(d: dict) -> dict:
    """{(country, item, fuel, year): GWh}; a missing value is simply not there."""
    want = ("geo", "nrg_bal", "siec", "time")
    axes = [sorted(x, key=x.get) for x in (d["dimension"][k]["category"]["index"] for k in d["id"])]
    if not set(want) <= set(d["id"]) or any(n != 1 for k, n in zip(d["id"], d["size"]) if k not in want):
        raise ValueError("Eurostat table shape")
    out = {}
    for n, key in enumerate(itertools.product(*axes)):
        v = d["value"].get(str(n))
        k = dict(zip(d["id"], key))
        if v is not None and len(k["geo"]) == 2 and k["geo"] != "EU":
            out[CODES.get(k["geo"], k["geo"]), k["nrg_bal"], k["siec"], int(k["time"])] = v / 3.6
    return out


def judge(name: str, cc: str, bal: dict, gas: dict) -> dict | None:
    """One country: its state, newest year, use and share. None without a single full year."""
    use = lambda y: bal.get((cc, "GIC", "G3000", y))
    total = lambda y: bal.get((cc, "GIC", "TOTAL", y)) or 0
    years = sorted((y for c, item, fuel, y in bal if (c, item, fuel) == (cc, "GIC", "TOTAL") and total(y) > 0 and use(y) is not None), reverse=True)
    if not years:
        return None
    newest, run = years[0], years[:YEARS]
    g = lambda item, y: gas.get((cc, item, "G3000", y))
    steady = run == list(range(newest, newest - YEARS, -1))
    zero = lambda y: all(bal.get((cc, i, "G3000", y)) == 0 for i in ("GIC", "IMP", "PPRD")) and not any(g(i, y) for i in ("IC_OBS", "IMP", "IPRD"))
    later = any(v for (c, item, _, y), v in gas.items() if c == cc and y > newest and item in ("IC_OBS", "IMP", "IPRD"))
    at = next((y for y in run if g("IC_OBS", y) and use(y) and abs(g("IC_OBS", y) * NET / use(y) - 1) <= AGREE), None)
    amount, state = g("IC_OBS", at) if at else None, None
    if steady and all(zero(y) for y in run) and not later:
        state, amount, at = "none", 0, newest
    elif steady and amount and all(0 < use(y) <= LITTLE * total(y) for y in run):
        state = "little"
    own = g("NRG_E", at) if amount else None
    return dict(name=name, state=state, year=at or newest, gwh=round(amount) if at else None,
                sharePct=round(100 * use(at) / total(at), 1) if at else None, sharesPct=[round(100 * use(y) / total(y), 1) for y in run],
                energyIndustryPct=round(100 * own / amount) if own else None, note=NOTES.get(cc))


def validate(d: dict) -> dict:
    if d.get("schemaVersion") != 1 or not d.get("countries") or not all(d["source"].get(k) for k in ("name", "url", "credit", "licence")):
        raise ValueError("yearly gas use")
    for cc, c in d["countries"].items():
        ok = c["state"] in ("none", "little", None) and len(cc) == 2 and 2000 < c["year"] < 2100
        if c["state"] == "none":
            ok = ok and c["gwh"] == 0 and c["sharesPct"] == [0] * YEARS
        if c["state"] == "little":
            ok = ok and c["gwh"] > 0 and len(c["sharesPct"]) == YEARS and max(c["sharesPct"]) <= 100 * LITTLE
        if not ok:
            raise ValueError("yearly gas use: " + cc)
    return d


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "data" / NAME)
    a = ap.parse_args()
    now = datetime.now(timezone.utc)

    def get(url):
        with urllib.request.urlopen(urllib.request.Request(url + str(now.year - 6), headers={"User-Agent": "nordl-energy"}), timeout=180) as r:
            return json.loads(r.read())
    raw = get(BALANCE)
    bal, gas = table(raw), table(get(GAS))
    names = {CODES.get(k, k): v for k, v in raw["dimension"]["geo"]["category"]["label"].items()}
    names["XK"] = "Kosovo"
    rows = {cc: judge(names[cc], cc, bal, gas) for cc in sorted({k[0] for k in bal})}
    d = dict(schemaVersion=1, checkedAt=now.date().isoformat(), unit="GWh per year, gross calorific value", maxYears=MAX_YEARS,
             rule=f"none: use, imports and production are all 0 in the newest {YEARS} years. little: gas is at most {LITTLE:.0%} of all energy used in each of the newest {YEARS} years.",
             source=SOURCE, countries={cc: c for cc, c in rows.items() if c})
    a.out.write_text(json.dumps(validate(d), ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    for cc, c in d["countries"].items():
        print(cc, c["state"], c["year"], c["gwh"], c["sharesPct"], c["energyIndustryPct"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
