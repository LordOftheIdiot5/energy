"""The last weeks of prices and gas storage: whole days only, corrections count, gaps stay gaps."""
import sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import last_weeks as L


def price(day, values, zone="NO2", at="2026-12-01", step=3600):
    return {"zone": zone, "delivery_date": day, "unit": "EUR/MWh", "interval_seconds": step, "prices": values, "first_retrieved_at": at, "attribution": "a", "license": "l"}


def store(day, pct, code="EU", at="1"):
    return {"code": code, "name": code, "date": day, "fullPct": pct, "twh": pct, "first_retrieved_at": at, "attribution": "g", "license": "l"}


class LastWeeks(unittest.TestCase):
    def test_a_day_with_a_missing_hour_has_no_average(self):
        self.assertEqual(L.average(price("d", [10] * 12 + [30] * 12)), 20)
        self.assertEqual(L.average(price("d", [-5] * 96, step=900)), -5)
        self.assertEqual(L.average(price("d", [1] * 23)), 1)      # the clocks change
        for bad in ([1] * 23 + [None], [1] * 20, []):
            self.assertIsNone(L.average(price("d", bad)))
        self.assertIsNone(L.average(None))

    def test_gaps_stay_and_corrections_count(self):
        d = L.prices([price("2026-11-17", [1] * 24), price("2026-11-19", [3] * 24, at="2026-12-02"), price("2026-11-19", [9] * 24)])
        self.assertEqual((d["days"], d["zones"]["NO2"]), (["2026-11-17", "2026-11-18", "2026-11-19"], [1, None, 3]))

    def test_each_day_names_its_source(self):
        other = {**price("2026-11-18", [2] * 24), "attribution": "b"}
        d = L.prices([price("2026-11-17", [1] * 24), other, price("2026-11-19", [None] * 24)])
        self.assertEqual([None if i is None else d["sources"][i][0] for i in d["from"]["NO2"]], ["a", "b", None])

    def test_eight_weeks_at_most(self):
        d = L.gas([store("2026-01-01", 50), store("2026-12-23", 40), store("2026-12-23", 41, "DE")])
        self.assertEqual(d["since"], "2026-01-01")
        self.assertEqual((len(d["days"]), d["days"][-1], [p["code"] for p in d["places"]]), (L.DAYS, "2026-12-23", ["EU", "DE"]))

    def test_empty_archive(self):
        self.assertEqual((L.prices([])["days"], L.gas([])["places"]), ([], []))

    def test_the_real_archive(self):
        d = L.build(ROOT / "data")
        for z, v in d["prices"]["zones"].items():
            self.assertEqual(len(v), len(d["prices"]["days"]), z)
        for p in d["gas"]["places"]:
            self.assertTrue(all(x is None or 0 <= x <= 110 for x in p["pct"]), p["name"])


if __name__ == "__main__":
    unittest.main()
