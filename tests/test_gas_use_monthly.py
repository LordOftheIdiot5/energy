import copy
import json
import sys
import tempfile
import unittest
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import gas_use_monthly as g  # noqa: E402

NOW = datetime(2026, 12, 24, 6, 20, tzinfo=timezone.utc)
ALL = [f"{y}-{m:02d}" for y in range(2023, 2027) for m in range(1, 13) if (y, m) <= (2026, 11)]


def judge(months=None, totals=None, flags=None):
    return g.judge("Test", "eurostat", {**dict.fromkeys(ALL, 300.0), **(months or {})}, {**{str(y): 3600.0 for y in (2023, 2024, 2025)}, **(totals or {})}, flags or {})


def eurostat(values):
    """{country: {period: GWh}} as Eurostat's answer."""
    geo, times = sorted(values), sorted({t for v in values.values() for t in v})
    index = lambda x: {"category": {"index": {k: i for i, k in enumerate(x)}, "label": {k: k for k in x}}}
    return json.dumps({"id": ["freq", "geo", "time"], "size": [1, len(geo), len(times)], "dimension": {"geo": index(geo), "time": index(times)},
                       "value": {str(i * len(times) + j): values[c][t] * 3.6 for i, c in enumerate(geo) for j, t in enumerate(times) if t in values[c]}}).encode()


CODES = [a + b for a in "ABCDE" for b in "XYZWV"]


def answers(change=None, broken=()):
    months = {c: dict.fromkeys(ALL, 300.0) for c in CODES}
    if change:
        change(months)

    def get(url):
        if any(b in url for b in broken):
            raise OSError("no answer")
        if "nrg_cb_gasm" in url:
            return eurostat(months)
        if "nrg_cb_gas" in url:
            return eurostat({c: {str(y): 3600.0 for y in (2023, 2024, 2025)} for c in CODES})
        if url == g.SWISS:
            return ("Jahr,Monat,Importierte_Energie_GWh\n" + "".join(f"{m[:4]},{int(m[5:])},300\n" for m in ALL)).encode()
        return ("Jahr,Rubrik,Energietraeger,TJ\n" + "".join(f'{y},"Bruttoverbrauch","Gas",{3600 * 3.6 / g.GROSS}\n' for y in (2023, 2024, 2025))).encode()
    return get


class Rule(unittest.TestCase):
    def test_average_per_day(self):
        c = judge({"2026-11": 600.0})
        self.assertEqual((c["month"], c["gwhPerDay"], c["trusted"]), ("2026-11", 20.0, True))

    def test_months_that_do_not_fit_the_year(self):          # Norway
        self.assertFalse(judge(totals={"2023": 2600.0, "2024": 2800.0, "2025": 2800.0})["trusted"])

    def test_one_half_filled_year_does_not_matter(self):     # Slovakia 2025
        self.assertTrue(judge(totals={"2025": 70.0})["trusted"])

    def test_too_few_years_to_check(self):
        self.assertFalse(judge(totals={"2023": None, "2024": None})["trusted"])

    def test_false_zero_and_half_filled_month(self):         # Spain, August 2026
        self.assertEqual(judge({"2026-11": 0.0})["month"], "2026-10")
        self.assertEqual(judge({"2026-11": 40.0, "2026-10": 0.0})["month"], "2026-09")

    def test_no_use_at_all_is_not_a_monthly_figure(self):
        self.assertIsNone(g.judge("Test", "eurostat", dict.fromkeys(ALL, 0.0), {"2024": 0.0}, {}))

    def test_estimate_is_marked(self):
        self.assertTrue(judge(flags={"2026-11": "e"})["estimated"])
        self.assertFalse(judge(flags={"2026-11": "p"})["estimated"])


class Refresh(unittest.TestCase):
    def test_write_no_change_and_last_good(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / g.NAME
            self.assertTrue(g.refresh(path, NOW, answers()))
            first = path.read_bytes()
            self.assertEqual(len(json.loads(first)["countries"]), len(CODES) + 1)
            self.assertFalse(g.refresh(path, NOW, answers()))                                   # nothing new: not written
            self.assertFalse(g.refresh(path, NOW, answers(broken=("eurostat", "bfe-ogd"))))      # nobody answers
            self.assertEqual(path.read_bytes(), first)
            up = answers(lambda m: m["AX"].update({"2026-11": 330.0}), broken=("bfe-ogd",))
            self.assertTrue(g.refresh(path, NOW, up))                                           # one source fails, the other is new
            d = json.loads(path.read_text(encoding="utf-8"))["countries"]
            self.assertEqual((d["AX"]["gwhPerDay"], d["CH"]), (11.0, json.loads(first)["countries"]["CH"]))
            now = path.read_bytes()
            self.assertFalse(g.refresh(path, NOW, answers(lambda m: [m.pop(c) for c in CODES[:10]], broken=("bfe-ogd",))))   # half an answer
            self.assertEqual(path.read_bytes(), now)

    def test_nothing_to_write_without_any_answer(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                g.refresh(Path(tmp) / g.NAME, NOW, answers(broken=("http",)))
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_swiss(self):
        c = g.from_swiss(date(2026, 12, 24), answers())["CH"]
        self.assertEqual((c["month"], c["gwhPerDay"], c["yearCheck"]["2024"]), ("2026-11", 10.0, 1.0))


class CommittedFile(unittest.TestCase):
    d = json.loads((ROOT / "data" / g.NAME).read_text(encoding="utf-8"))

    def test_valid(self):
        g.validate(self.d)
        c = self.d["countries"]
        self.assertTrue(all(c[k]["trusted"] for k in ("DE", "ES", "AT", "CZ", "IE", "SK", "DK", "FI", "CH")))
        self.assertFalse(c["NO"]["trusted"])
        self.assertTrue(2000 < c["DE"]["gwhPerDay"] < 5000 or c["DE"]["month"][5:] not in ("11", "12", "01", "02"))

    def test_a_false_trust_is_refused(self):
        d = copy.deepcopy(self.d)
        d["countries"]["NO"]["trusted"] = True
        with self.assertRaises(ValueError):
            g.validate(d)


if __name__ == "__main__":
    unittest.main()
