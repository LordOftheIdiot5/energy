import json
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import intl_fuel_export as X  # noqa: E402

LATEST = {"europe": {"observed_date": "2026-12-14", "items": [
    {"region": "FR", "fuel": "euro95", "tax_basis": "inclusive", "unit": "litre", "currency": "EUR", "price": 1.81},
    {"region": "FR", "fuel": "euro95", "tax_basis": "exclusive", "unit": "litre", "currency": "EUR", "price": 0.9}]},
    "france": {"latest_reported_at": "2026-12-18T09:00:00+00:00", "items": [
        {"fuel": "diesel", "stations": 2, "median": 1.7, "p10": 1.6, "p90": 1.8, "min": 1.6, "max": 1.8}]}}


def fake(calls):
    def read(path, params=()):
        calls.append((path, list(params)))
        if path == "/api/v1/fuel/international/latest":
            return LATEST
        if path.endswith("/europe"):
            p = dict(params)
            return {"items": [{"date": "2026-12-14", "unit": "litre", "price": 1.81},
                              {"date": "2026-12-07", "unit": "litre", "price": 1.8}] if p["fuel"] == "euro95" else []}
        if path == "/api/v1/batch/latest":
            return {"items": [{"series_id": "SSB-FUEL-PETROL95", "observation_date": "2026-11-01", "value": 21.5},
                              {"series_id": "FX-EUR-NOK", "observation_date": "2026-12-17", "value": 11.5}]}
        raise AssertionError(path)
    return read


class ExportTest(unittest.TestCase):
    def test_build_shapes_history_and_norway(self):
        calls = []
        d = X.build(fake(calls), date(2026, 12, 18))
        self.assertEqual(d["europe"]["observed_date"], "2026-12-14")
        self.assertEqual(d["europe_history"]["series"], {"FR": {"euro95": [["2026-12-07", 1.8], ["2026-12-14", 1.81]]}})
        self.assertEqual(d["norway"]["items"], [{"fuel": "euro95", "month": "2026-11", "price_nok": 21.5, "price": 1.8696}])
        europe_calls = [c for c in calls if c[0].endswith("/europe")]
        self.assertEqual(len(europe_calls), 2)
        self.assertIn(("since", "2023-12-19"), europe_calls[0][1])

    def test_rejects_bad_prices_and_empty_bulletin(self):
        bad = {"europe": {"observed_date": "2026-12-14", "items": [{**LATEST["europe"]["items"][0], "price": float("nan")}]}}
        with self.assertRaises(ValueError):
            X.build(lambda p, q=(): bad, date(2026, 12, 18))
        with self.assertRaises(ValueError):
            X.build(lambda p, q=(): {"europe": None}, date(2026, 12, 18))

    def test_a_half_loaded_week_never_replaces_a_whole_one(self):
        half = {"observed_date": "2026-12-21", "items": [LATEST["europe"]["items"][0]]}
        read = lambda path, params=(): {**LATEST, "europe": half} if path.endswith("/latest") and "fuel" in path else (
            {"items": [{"date": "2026-12-21", "unit": "litre", "price": 1.79}] + fake([])(path, params)["items"]} if path.endswith("/europe") else fake([])(path, params))
        d = X.build(read, date(2026, 12, 29), {"europe": LATEST["europe"]})
        self.assertEqual(d["europe"], LATEST["europe"])
        self.assertEqual(d["europe_history"]["series"]["FR"]["euro95"][-1][0], "2026-12-14")
        self.assertEqual(d["france"]["items"][0]["median"], 1.7)
        for old in (None, {"europe": half}):
            with self.assertRaises(ValueError):
                X.build(read, date(2026, 12, 29), old)

    def test_a_whole_week_follows_a_half_loaded_file(self):
        half = {"europe": {"observed_date": "2026-12-07", "items": [LATEST["europe"]["items"][0]] * 100}}
        self.assertEqual(X.build(fake([]), date(2026, 12, 18), half)["europe"]["observed_date"], "2026-12-14")

    def test_refresh_keeps_recent_file_without_network(self):
        with tempfile.TemporaryDirectory() as tmp:
            now = datetime(2026, 12, 18, 12, tzinfo=timezone.utc)
            old = {"generated_at": (now - timedelta(hours=1)).isoformat(), "marker": 1}
            (Path(tmp) / X.NAME).write_text(json.dumps(old), encoding="utf-8")
            self.assertEqual(X.refresh(tmp, now), old)


if __name__ == "__main__":
    unittest.main()
