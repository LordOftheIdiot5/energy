import copy
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import gas_use_yearly as g  # noqa: E402


def country(use, total=100000.0, imports=None, table=None, first=2022):
    """Yearly balance and gas table for one made-up country; net use in GWh, one value per year."""
    bal, gas = {}, {}
    for i, u in enumerate(use):
        y = first + i
        bal["XX", "GIC", "TOTAL", y] = total
        if u is not None:
            bal["XX", "GIC", "G3000", y] = u
            bal["XX", "IMP", "G3000", y] = u if imports is None else imports
            bal["XX", "PPRD", "G3000", y] = 0
            gas["XX", "IC_OBS", "G3000", y] = u / g.NET
    gas.update({("XX", item, "G3000", y): v for (item, y), v in (table or {}).items()})
    return g.judge("Test", "XX", bal, gas)


class Rule(unittest.TestCase):
    def test_none(self):
        c = country([0, 0, 0])
        self.assertEqual((c["state"], c["year"], c["gwh"], c["sharePct"]), ("none", 2024, 0, 0))

    def test_little_and_its_limit(self):
        self.assertEqual(country([1500, 1600, 1400])["state"], "little")
        self.assertEqual(country([2000, 2000, 2000])["state"], "little")
        self.assertIsNone(country([1500, 2100, 1400])["state"])          # over the limit in one of the years

    def test_much_gas_keeps_its_yearly_amount(self):
        c = country([14000, 14000, 14000])
        self.assertEqual((c["state"], c["gwh"], c["sharePct"]), (None, 15556, 14.0))

    def test_missing_is_never_none(self):
        self.assertIsNone(country([0, None, 0])["state"])
        self.assertIsNone(country([0, 0])["state"])
        self.assertIsNone(country([None, None, None]))
        self.assertIsNone(country([1500, None, 1500, 1500][:3])["state"])

    def test_zero_use_with_imports_is_not_none(self):                    # Liechtenstein
        self.assertIsNone(country([0, 0, 0], imports=223)["state"])
        self.assertIsNone(country([0, 0, 0], table={("IMP", 2024): 223})["state"])

    def test_newer_year(self):
        self.assertIsNone(country([0, 0, 0], table={("IMP", 2025): 50})["state"])            # has started to import
        c = country([3500, 3500, 3500], total=30000, table={("IC_OBS", 2025): 0})            # North Macedonia: a 0 before the report
        self.assertEqual((c["state"], c["year"], c["gwh"]), (None, 2024, 3889))

    def test_half_filled_year_is_skipped(self):                          # Slovakia 2025
        c = country([43000, 43000, 43000], total=190000, table={("IC_OBS", 2024): 951})
        self.assertEqual((c["year"], c["gwh"]), (2023, 47778))

    def test_table_keeps_blanks_out(self):
        d = {"id": ["freq", "nrg_bal", "siec", "unit", "geo", "time"], "size": [1, 1, 1, 1, 3, 1], "value": {"0": 3.6, "1": 0},
             "dimension": {k: {"category": {"index": {x: i for i, x in enumerate(v)}}} for k, v in
                           {"freq": ["A"], "nrg_bal": ["GIC"], "siec": ["G3000"], "unit": ["TJ"], "geo": ["EL", "SE", "EU27_2020"], "time": ["2024"]}.items()}}
        self.assertEqual(g.table(d), {("GR", "GIC", "G3000", 2024): 1, ("SE", "GIC", "G3000", 2024): 0})


class CommittedFile(unittest.TestCase):
    d = json.loads((ROOT / "data" / g.NAME).read_text(encoding="utf-8"))

    def test_countries(self):
        g.validate(self.d)
        state = {k: v["state"] for k, v in self.d["countries"].items()}
        self.assertEqual({k for k, v in state.items() if v == "none"}, {"IS", "ME", "XK", "CY"})
        self.assertEqual({k for k, v in state.items() if v == "little"}, {"SE", "AL"})
        for k in ("NO", "MK", "BA", "MT", "DK", "DE"):
            self.assertIsNone(state[k], k)
        self.assertGreater(self.d["countries"]["NO"]["energyIndustryPct"], 50)
        self.assertIn("Denmark", self.d["countries"]["SE"]["note"])

    def test_a_false_state_is_refused(self):
        for cc, state in (("MK", "none"), ("NO", "little")):
            d = copy.deepcopy(self.d)
            d["countries"][cc]["state"] = state
            with self.assertRaises(ValueError):
                g.validate(d)


if __name__ == "__main__":
    unittest.main()
