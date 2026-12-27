"""The summary for the Weather and demand page: nothing filled in, the first morning forecast, the newest version of a reading."""
import sys, unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import weather_demand as w

T0 = datetime(2026, 12, 1, tzinfo=timezone.utc)


def forecast(i, now, low=0.0, high=10.0, **more):
    t = T0 + timedelta(hours=i)
    return {"source": w.MET, "zone": "NO1", "place": "Oslo", "forecastStart": t.isoformat(), "first_retrieved_at": t.isoformat(),
            "tempNow": now, "tempMin": low, "tempMax": high, "hours": 48, **more}


def reading(i, value, key="193", seen="a", minute=0):
    return {"id": key, "unit": "MW", "time": (T0 + timedelta(hours=i, minutes=minute)).isoformat(), "value": value, "firstRetrievedAt": seen}


class Forecasts(unittest.TestCase):
    def test_given_against_newest(self):
        rows = [forecast(i, 5.0 if i % 2 else 1.0) for i in range(60)]
        change, recent = w.forecasts(rows)
        self.assertEqual(change["NO1"]["days"], [["2026-12-01", 0.0, 1.0, 10.0, 5.0]])       # the second morning's 48 hours are not over
        self.assertEqual((change["NO1"]["cases"], change["NO1"]["near_pct"], change["NO1"]["average"], change["NO1"]["largest"]), (2, 50.0, 3.0, 5.0))
        self.assertEqual(len(recent["NO1"]), 60)

    def test_missing_hours_and_other_sources_count_for_nothing(self):
        rows = [forecast(i, 5.0) for i in range(60)]
        self.assertEqual(w.forecasts([r for i, r in enumerate(rows) if not 10 <= i < 16])[0]["NO1"]["days"], [])
        self.assertEqual(w.forecasts([{**r, "source": "https://example.com/"} for r in rows]), ({}, {}))
        self.assertEqual(w.forecasts([{**r, "hours": 40} for r in rows])[0]["NO1"]["cases"], 0)

    def test_first_forecast_of_the_morning_and_newest_value_of_the_hour(self):
        rows = [forecast(i, 5.0) for i in range(60)] + [forecast(7, 5.0, low=-20.0), forecast(9, 8.0, first_retrieved_at="2026-12-31T00:00:00+00:00")]
        self.assertEqual(w.forecasts(rows)[0]["NO1"]["days"], [["2026-12-01", 0.0, 5.0, 10.0, 8.0]])


class Use(unittest.TestCase):
    def test_missing_stays_missing(self):
        row = lambda period, value, area="NO": {"period": period, "unit": "MWh", "value": value, "dimensions": {"Forbrukargruppe": "4", "Prisomraade": area}, "labels": {"Forbrukargruppe": "Households"}}
        u = w.use({"rows": [row("2025M11", 1000), row("2026M11", 1240), row("2025M11", None, "NO5"), row("2026M11", 500, "NO5")], "attribution": "Statistics Norway", "license": "x"})
        self.assertEqual(u["months"], ["2025M11", "2026M11"]); self.assertEqual(u["areas"], {"NO": {"4": [1.0, 1.2]}, "NO5": {"4": [None, 0.5]}})


class Finland(unittest.TestCase):
    def test_whole_days_hour_by_hour(self):
        rows = [reading(i, 100) for i in range(24)] + [reading(0, 400, minute=3 * k) for k in range(1, 4)] + [reading(i, 100) for i in range(24, 40)]
        # hour 0 has four readings (average 325) and still weighs one hour of the day; the second day is not whole
        self.assertEqual(w.finland(rows)["days"], [["2026-12-01", round((325 + 23 * 100) / 24), None, None, None]])

    def test_newest_version_wins(self):
        rows = [reading(i, 100) for i in range(24)] + [reading(i, 200, seen="b") for i in range(24)]
        self.assertEqual(w.finland(rows)["days"][0][1], 200); self.assertEqual(w.finland(list(reversed(rows)))["days"][0][1], 200)


class DaysAndPrice(unittest.TestCase):
    def test_a_day_needs_eight_hours(self):
        rows = [forecast(i, 4, windNow=2) for i in range(8)] + [forecast(24 + i, 9, windNow=5) for i in range(7)]
        self.assertEqual(w.daily(w.readings(rows)), {"NO1": [["2026-12-01", 4.0, 2.0]]})

    def test_wind_beside_price(self):
        read = w.readings([forecast(i, 1, windNow=1 if i % 2 else 8) for i in range(240)])
        price = [{"zone": "NO1", "unit": "EUR/MWh", "interval_seconds": 900, "start_utc": T0.isoformat(), "prices": [100 if (i // 4) % 2 else 20 for i in range(960)]}]
        d = w.wind_price(read, price)["NO1"]
        self.assertEqual((d["hours"], d["bins"]), (240, [[0, 120, 100.0], [3, 0, None], [5, 0, None], [7, 120, 20.0]]))
        price[0]["prices"][0] = None                                                         # a quarter is missing: the hour is not used
        self.assertEqual(w.wind_price(read, price)["NO1"]["hours"], 239)
        self.assertEqual(w.wind_price(read, [{**price[0], "prices": [1] * 40}]), {})         # too few hours: nothing is said


class RealFiles(unittest.TestCase):
    def test_summary(self):
        d = w.build(ROOT / "data")
        self.assertEqual(set(d["change"]), {"NO1", "NO2", "NO3", "NO4", "NO5", "SE1", "SE2", "SE3", "SE4"})
        self.assertTrue(all(c["cases"] >= 20 and 0 <= c["near_pct"] <= 100 for c in d["change"].values()))
        self.assertEqual(set(d["days"]), set(d["change"])); self.assertIn("NO2", d["wind_price"])
        self.assertGreater(d["use"]["areas"]["NO"]["0"][-1], 5000); self.assertGreater(len(d["finland"]["days"]), 20)
        a = d["use"]["areas"]["NO"]; i = d["use"]["months"].index("2026M10")
        self.assertAlmostEqual(a["4"][i], a["4.1"][i] + a["4.2"][i], delta=.3)               # homes and cottages are their two parts


if __name__ == "__main__":
    unittest.main()
