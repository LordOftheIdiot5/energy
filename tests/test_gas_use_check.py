import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import entsog_flows as e  # noqa: E402
import gas_use_check as g  # noqa: E402

MONTHS = [f"2025-{m:02d}" for m in range(1, 13)]


def pairs(share, months=MONTHS, official=100.0):
    return [(m, official * (share[i] if isinstance(share, list) else share), official) for i, m in enumerate(months)]


class Rule(unittest.TestCase):
    def test_trusted(self):
        got = g.compare(pairs(.95))
        self.assertEqual((got["trusted"], got["share"], got["months"], got["last"]), (True, .95, 12, "2025-12"))

    def test_too_low_all_year_is_not_scaled_up(self):
        self.assertFalse(g.compare(pairs(.67))["trusted"])

    def test_right_over_the_year_but_wrong_in_a_month(self):
        got = g.compare(pairs([.98] * 11 + [1.29]))
        self.assertLess(abs(got["share"] - 1), g.YEAR)
        self.assertFalse(got["trusted"])

    def test_too_few_months_and_missing_months(self):
        self.assertFalse(g.compare(pairs(1.0, MONTHS[:9]))["trusted"])
        self.assertIsNone(g.compare([("2025-01", None, 100.0), ("2025-02", 90.0, None)]))

    def test_newest_twelve_months_decide(self):
        self.assertTrue(g.compare(pairs(.2, ["2024-11", "2024-12"]) + pairs(.97))["trusted"])


class Reading(unittest.TestCase):
    def test_month_needs_enough_days_and_blank_is_not_zero(self):
        row = lambda d, use: [f"2025-01-{d:02d}"] + [10.0 if f == "imports" else 4.0 if f == "exports" else use if f == "distribution" else None for f in e.FIELDS] + ["provisional"]
        c = {"rows": [row(d, 5.0 if d <= 26 else None) for d in range(1, 32)]}
        self.assertEqual(g.month_use(c, "2025-01"), (5.0, 6.0))
        self.assertEqual(g.month_use({"rows": c["rows"][:20]}, "2025-01"), (None, None))

    def test_balance_can_be_negative(self):
        v = dict.fromkeys(e.FIELDS)
        self.assertEqual(g.balance({**v, "imports": 5.0, "exports": 9.0, "storageInjection": 1.0}), -5.0)

    def test_eurostat(self):
        d = {"id": ["freq", "geo", "time"], "size": [1, 2, 2], "value": {"0": 3600, "3": 7200},
             "dimension": {"geo": {"category": {"index": {"DE": 0, "EL": 1}}}, "time": {"category": {"index": {"2025-01": 0, "2025-02": 1}}}}}
        self.assertEqual(g.eurostat(d), {("DE", "2025-01"): 1000, ("GR", "2025-02"): 2000})
        with self.assertRaises(ValueError):
            g.eurostat({**d, "size": [2, 2, 2]})

    def test_british_demand_without_the_platforms_own_use(self):
        rows = [("Table 4.2", None, None), ("Month", "Producer own use \n[note 12]", "Demand"), ("August 2026", 2184.0, 29913.0), ("[provisional] October 2026", 2440.0, 46806.0), ("June 1996", 1.0, "[x]")]
        self.assertEqual(g.british(rows), {("UK", "2026-08"): 27729.0, ("UK", "2026-10"): 44366.0})

    def test_months(self):
        self.assertEqual(g.previous_months(__import__("datetime").date(2026, 2, 3), 3), ["2025-11", "2025-12", "2026-01"])


class CommittedFile(unittest.TestCase):
    d = json.loads((ROOT / "data" / g.NAME).read_text(encoding="utf-8"))

    def test_valid_and_the_rule_was_followed(self):
        g.validate(self.d)
        for cc, c in self.d["countries"].items():
            for kind in ("reported", "balance"):
                x = c[kind]
                if x:
                    good = x["months"] >= g.MIN_MONTHS and abs(x["share"] - 1) <= g.YEAR and abs(x["low"] - 1) <= g.MONTH and abs(x["high"] - 1) <= g.MONTH
                    self.assertEqual(x["trusted"], good, cc + " " + kind)
            self.assertEqual(c["method"], next((k for k in ("reported", "balance") if c[k] and c[k]["trusted"]), None), cc)

    def test_great_britain_france_and_germany(self):
        c = self.d["countries"]
        self.assertEqual([c[k]["method"] for k in ("UK", "FR", "DE")], ["reported", "reported", None])
        self.assertLess(c["DE"]["reported"]["share"], .3)
        self.assertGreater(c["DE"]["balance"]["low"], 1.25)

    def test_an_untrusted_method_is_refused(self):
        d = json.loads(json.dumps(self.d))
        d["countries"]["DE"].update(method="reported", why=None)
        with self.assertRaises(ValueError):
            g.validate(d)


if __name__ == "__main__":
    unittest.main()
