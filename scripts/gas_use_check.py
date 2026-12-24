"""Which countries' gas use can be trusted in ENTSOG's daily flows? Compares it with the official monthly figures.

Writes data/gas-use-check-v1.json, which gas-use.js reads. Run by hand about once a year, or when a country's reporting
changes; no workflow runs it. Needs openpyxl.  python scripts/gas_use_check.py --cache DIR

Two candidates per country, as an average per day over each month:
  reported  what ENTSOG's operators report as delivered to final consumers and to distribution grids
  balance   everything in (production, LNG, storage, imports, other) minus everything out (storage, exports, other)
Official figure: Eurostat nrg_cb_gasm, inland consumption (IC_CAL_MG, gross calorific value). For the United Kingdom, which
Eurostat no longer covers, table ET 4.2 from the UK energy department: demand less the producers' own use, because gas burnt
on the production platforms never enters the grid that ENTSOG sees.

The rule, the same for every country:
  1. Take the newest WINDOW months that have both figures. At least MIN_MONTHS are needed.
  2. A candidate is trusted when its total over those months is within YEAR of the official total, and no single month is
     more than MONTH off.
  3. Use the reported figure when it is trusted, else the balance when that is trusted (labelled calculated), else nothing.
Figures are never scaled up to fit: a steady gap, as in Spain, is still gas that nobody reported. No month is left out because
it does not fit. Czechia, December 2026: reported use was 93 to 99% of the official figure until September, then 129% in October
and 126% in November. Eurostat's closing stock for October does not match its opening stock for November, so its newest months may
be wrong, but that is not proof for November. Run the check again when Eurostat has revised them.
"""
from __future__ import annotations

import argparse
import calendar
import io
import json
import sys
import time
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import entsog_flows as flows  # noqa: E402

NAME = "gas-use-check-v1.json"
WINDOW, MIN_MONTHS, MIN_DAYS = 12, 10, 25
YEAR, MONTH = .15, .25
# One gas zone for two countries: what flows in and out covers both, so the balance is never this country's own use.
SHARED = {"DK": "ENTSOG counts Denmark and Sweden as one gas zone and does not show the flow between them, so flows in and out also cover Sweden's use."}
EUROSTAT = ("https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nrg_cb_gasm"
            "?format=JSON&siec=G3000&unit=TJ_GCV&nrg_bal=IC_CAL_MG&sinceTimePeriod=")
UK_PAGE = "https://www.gov.uk/api/content/government/statistics/gas-section-4-energy-trends"
SOURCES = [
    dict(name="Eurostat, nrg_cb_gasm, inland consumption", url="https://ec.europa.eu/eurostat/databrowser/product/view/nrg_cb_gasm",
         credit="Eurostat", licence="Eurostat copyright notice: reuse allowed with the source named"),
    dict(name="UK Department for Energy Security and Net Zero, Energy Trends table ET 4.2",
         url="https://www.gov.uk/government/statistics/gas-section-4-energy-trends",
         credit="Contains public sector information licensed under the Open Government Licence v3.0", licence="OGL v3.0"),
    dict(name="ENTSOG Transparency Platform, daily physical flows", url=flows.SOURCE_URL, credit="ENTSOG TP", licence=flows.TERMS_VERSION),
]


def download(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "nordl-energy"}), timeout=180) as r:
        return r.read()


def cached(path: Path, url) -> bytes:
    if not path.exists() or not path.stat().st_size:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(download(url() if callable(url) else url))
        time.sleep(2)
    return path.read_bytes()


def eurostat(d: dict) -> dict:
    """{(country, month): GWh}"""
    geo, months = (sorted(x, key=x.get) for x in (d["dimension"][k]["category"]["index"] for k in ("geo", "time")))
    if d["id"][-2:] != ["geo", "time"] or any(n != 1 for n in d["size"][:-2]):
        raise ValueError("Eurostat table shape")
    out = {}
    for at, tj in d["value"].items():
        g, m = divmod(int(at), len(months))
        out[{"EL": "GR"}.get(geo[g], geo[g]), months[m]] = tj / 3.6
    return out


def british(rows) -> dict:
    """{(UK, month): GWh} from the sheet 'Month (GWh)'."""
    rows, names, out = list(rows), {m: i for i, m in enumerate(calendar.month_name) if m}, {}
    head = [str(v or "").strip() for v in next(r for r in rows if r[0] == "Month")]
    demand, own = head.index("Demand"), next(i for i, h in enumerate(head) if h.startswith("Producer own use"))
    for r in rows:
        words = str(r[0] or "").split()
        if len(words) > 1 and words[-2] in names and words[-1].isdigit() and isinstance(r[demand], (int, float)):
            out["UK", f"{words[-1]}-{names[words[-2]]:02d}"] = r[demand] - r[own]
    if not out:
        raise ValueError("UK table shape")
    return out


def month_use(country: dict, month: str) -> tuple:
    """Average GWh per day in one month: (reported, balance); None when too few days have it."""
    days = {"reported": [], "balance": []}
    for r in country["rows"]:
        if r[0][:7] != month:
            continue
        v = dict(zip(flows.FIELDS, r[1:-1]))
        if any(v[k] is not None for k in flows.USE):
            days["reported"].append(sum(v[k] or 0 for k in flows.USE))
        if any(x is not None for x in v.values()):
            days["balance"].append(balance(v))
    return tuple(sum(x) / len(x) if len(x) >= MIN_DAYS else None for x in days.values())


def balance(v: dict) -> float:
    return (sum(v[k] or 0 for k in ("production", "lng", "storageWithdrawal", "imports", "otherEntry"))
            - sum(v[k] or 0 for k in ("storageInjection", "exports", "otherExit")))


def compare(pairs: list) -> dict | None:
    """pairs: (month, candidate, official), GWh per day. Shares of the official figure, and whether the rule trusts it."""
    pairs = sorted(p for p in pairs if p[1] is not None and p[2])[-WINDOW:]
    if not pairs:
        return None
    each = [c / o for _, c, o in pairs]
    year = sum(c for _, c, _ in pairs) / sum(o for *_, o in pairs)
    return dict(months=len(pairs), first=pairs[0][0], last=pairs[-1][0], share=round(year, 3), low=round(min(each), 3), high=round(max(each), 3),
                trusted=len(pairs) >= MIN_MONTHS and abs(year - 1) <= YEAR and all(abs(x - 1) <= MONTH for x in each))


def reason(name: str, rep: dict | None, bal: dict | None, official: bool) -> str:
    pct = lambda x: f"{round(x * 100)}%"
    if not official:
        return f"No official monthly figure was found to check {name}'s numbers against."
    if not rep:
        a = f"{name}'s gas use is not reported to ENTSOG"
    elif rep["months"] < MIN_MONTHS:
        a = f"{name}'s gas use has been reported to ENTSOG for too few months to check"
    elif abs(rep["share"] - 1) <= YEAR:
        a = f"The use reported to ENTSOG fits {name}'s official figure over a year, but not month by month ({pct(rep['low'])} to {pct(rep['high'])})"
    else:
        a = f"Operators report only {pct(rep['share'])} of {name}'s official gas use to ENTSOG" if rep["share"] < 1 else \
            f"The use reported to ENTSOG is {pct(rep['share'])} of {name}'s official figure"
    if not bal:
        return a + "."
    return a + f", and what flows in minus what flows out gives between {pct(bal['low'])} and {pct(bal['high'])} of the official figure, depending on the month."


def judge(months: dict, official: dict) -> dict:
    """months: {month: projected ENTSOG document}."""
    names, pairs = {}, {}
    for month, d in months.items():
        n = calendar.monthrange(int(month[:4]), int(month[5:]))[1]
        for cc, c in d["countries"].items():
            names[cc] = c["name"]
            o = official.get((cc, month))
            for kind, v in zip(("reported", "balance"), month_use(c, month)):
                pairs.setdefault(cc, {"reported": [], "balance": []})[kind].append((month, v, o / n if o else None))
    out = {}
    for cc in sorted(pairs):
        rep, bal = compare(pairs[cc]["reported"]), compare(pairs[cc]["balance"])
        ref = sorted((m, o) for m, _, o in pairs[cc]["balance"] if o)[-WINDOW:]
        if cc in SHARED and bal:
            bal["trusted"] = False
        method = next((k for k, x in (("reported", rep), ("balance", bal)) if x and x["trusted"]), None)
        out[cc] = dict(name=names[cc], method=method, reported=rep, balance=bal,
                       officialGWhPerDay=round(sum(o for _, o in ref) / len(ref), 1) if ref else None,
                       note=SHARED.get(cc),
                       why=None if method else " ".join(filter(None, (reason(names[cc], rep, bal, bool(ref)), SHARED.get(cc)))))
    return out


def validate(d: dict) -> dict:
    if d.get("schemaVersion") != 1 or not d.get("countries") or not all(s.get(k) for s in d["sources"] for k in ("name", "url", "credit", "licence")):
        raise ValueError("gas use check")
    for cc, c in d["countries"].items():
        if len(cc) != 2 or c["method"] not in ("reported", "balance", None) or bool(c["method"]) == bool(c["why"]):
            raise ValueError("gas use check: " + cc)
        if c["method"] and not c[c["method"]]["trusted"]:
            raise ValueError("gas use check: untrusted " + cc)
    return d


def previous_months(today: date, count: int) -> list:
    at = today.year * 12 + today.month - 1
    return [f"{m // 12}-{m % 12 + 1:02d}" for m in range(at - count, at)]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--cache", required=True, type=Path, help="folder for the downloads (about 9 MB per month)")
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "data" / NAME)
    a = ap.parse_args()
    now = datetime.now(timezone.utc)
    want = previous_months(now.date(), WINDOW + 3)
    official = eurostat(json.loads(cached(a.cache / "eurostat.json", EUROSTAT + want[0])))
    links = lambda: next(x["url"] for x in json.loads(download(UK_PAGE))["details"]["attachments"] if "ET 4.2" in x.get("title", ""))
    import openpyxl
    book = openpyxl.load_workbook(io.BytesIO(cached(a.cache / "uk.xlsx", links)), read_only=True, data_only=True)
    official.update(british(book["Month (GWh)"].iter_rows(values_only=True)))
    months = {}
    for m in want:
        first = date(int(m[:4]), int(m[5:]), 1)
        end = date(first.year + first.month // 12, first.month % 12 + 1, 1)
        url = f"{flows.API}?from={first}&to={end}&periodType=day&timezone=UCT&indicator=Physical%20Flow&limit=-1"
        months[m] = flows.project(json.loads(cached(a.cache / f"{m}.json", url))["aggregatedData"], now)
    d = dict(schemaVersion=1, checkedAt=now.date().isoformat(), unit="GWh/d",
             rule=f"Trusted when the total over the newest {WINDOW} months with both figures is within {YEAR:.0%} of the official one and no month is more than {MONTH:.0%} off. "
                  "Reported use first, then the balance of flows (calculated), else nothing.",
             sources=SOURCES, countries=judge(months, official))
    a.out.write_text(json.dumps(validate(d), ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    show = lambda x: f"{x['share']:.2f} ({x['low']:.2f} to {x['high']:.2f}, {x['months']} months to {x['last']})" if x else "-"
    for cc, c in d["countries"].items():
        print(f"{cc} {str(c['method']):9} official {c['officialGWhPerDay']} GWh/d | reported {show(c['reported'])} | balance {show(c['balance'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
