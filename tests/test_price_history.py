"""Yesterday's prices are kept in energy.json: carried over from the previous run when the day rolls over."""
import sys
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import price_history as ph  # noqa: E402

TODAY = date(2026, 12, 22)
YDAY = "2026-12-21"


def nordic(day):
    return {"date": day, "hourStartsUtc": [f"{day}T00:00:00+00:00"], "eur": [0.05], "local": [0.6], "min": 0.6, "max": 0.6,
            "resolution": "PT60M"}


def euro(day, **extra):
    return dict({"zone": "FI", "date": day, "startsUtc": [f"{day}T00:00:00+00:00"], "cents": [8.1], "intervalSeconds": 900,
                 "complete": True, "min": 8.1, "max": 8.1, "mean": 8.1, "sourceUrl": "https://example.test/x",
                 "retrievedAt": f"{day}T12:00:00+00:00", "name": "Finland"}, **extra)


class NordicCarry(unittest.TestCase):
    def test_rollover_previous_today_becomes_yesterday(self):
        self.assertEqual(ph.nordic_yesterday({"today": nordic(YDAY)}, TODAY)["date"], YDAY)

    def test_same_day_run_keeps_yesterday(self):
        prev = {"today": nordic("2026-12-22"), "yesterday": nordic(YDAY)}
        self.assertEqual(ph.nordic_yesterday(prev, TODAY)["date"], YDAY)

    def test_older_or_missing_days_are_not_used(self):
        self.assertIsNone(ph.nordic_yesterday({"today": nordic("2026-12-19")}, TODAY))
        self.assertIsNone(ph.nordic_yesterday({"today": {"date": YDAY, "hourStartsUtc": [], "eur": []}}, TODAY))
        self.assertIsNone(ph.nordic_yesterday(None, TODAY))
        self.assertIsNone(ph.nordic_yesterday({}, TODAY))


class EuropeCarry(unittest.TestCase):
    def test_rollover_copies_the_day_with_its_source(self):
        got = ph.europe_previous_day(euro(YDAY), "2026-12-22")
        self.assertEqual(got["date"], YDAY)
        self.assertEqual(got["cents"], [8.1])
        self.assertEqual(got["sourceUrl"], "https://example.test/x")
        self.assertNotIn("name", got)

    def test_same_day_run_keeps_previous_day(self):
        prev = euro("2026-12-22", previousDay=ph.europe_previous_day(euro(YDAY), "2026-12-22"))
        self.assertEqual(ph.europe_previous_day(prev, "2026-12-22")["date"], YDAY)

    def test_stale_or_empty_days_are_not_used(self):
        self.assertIsNone(ph.europe_previous_day(euro("2026-12-19"), "2026-12-22"))
        self.assertIsNone(ph.europe_previous_day(euro(YDAY, cents=[]), "2026-12-22"))
        self.assertIsNone(ph.europe_previous_day(None, "2026-12-22"))


class Collectors(unittest.TestCase):
    """The collectors attach the carried day without asking the source again."""

    def setUp(self):
        import fetch
        self.fetch = fetch

    def test_collect_spot_carries_yesterday_without_an_extra_request(self):
        f = self.fetch
        calls = []

        class FakeNow:
            @staticmethod
            def now(tz=None):
                from datetime import datetime
                return datetime(2026, 12, 22, 9, 0, tzinfo=tz)

        prev = [{"zone": "NO1", "today": nordic(YDAY)}]
        day_today = nordic("2026-12-22")
        with mock.patch.object(f, "ZONES", [("NO1", "NO", "Oslo", "hvakosterstrommen.no", "NOK_per_kWh")]), \
             mock.patch.object(f, "spot_day", side_effect=lambda z, h, fl, d: dict(day_today) if d == TODAY else (calls.append(d) or None)), \
             mock.patch.object(f, "datetime", FakeNow):
            out = f.collect_spot(prev)
        self.assertEqual(out[0]["yesterday"]["date"], YDAY)
        self.assertNotIn(TODAY - timedelta(days=1), calls, "yesterday was carried, so it must not be requested")

    def test_collect_spot_asks_for_yesterday_when_nothing_to_carry(self):
        f = self.fetch
        asked = []

        class FakeNow:
            @staticmethod
            def now(tz=None):
                from datetime import datetime
                return datetime(2026, 12, 22, 9, 0, tzinfo=tz)

        def fake(z, h, fl, d):
            if d == TODAY:
                return nordic("2026-12-22")
            asked.append(d)
            return nordic(d.isoformat()) if d == TODAY - timedelta(days=1) else None

        with mock.patch.object(f, "ZONES", [("NO1", "NO", "Oslo", "hvakosterstrommen.no", "NOK_per_kWh")]), \
             mock.patch.object(f, "spot_day", side_effect=fake), mock.patch.object(f, "datetime", FakeNow):
            out = f.collect_spot([])
        self.assertIn(TODAY - timedelta(days=1), asked)
        self.assertEqual(out[0]["yesterday"]["date"], YDAY)

    def test_collect_spot_uses_the_stored_tomorrow_when_the_source_is_down_after_midnight(self):
        f = self.fetch

        class FakeNow:
            @staticmethod
            def now(tz=None):
                from datetime import datetime
                return datetime(2026, 12, 22, 0, 10, tzinfo=tz)

        prev = [{"zone": "NO1", "today": nordic(YDAY), "tomorrow": dict(nordic("2026-12-22"), max=0.6)}]
        with mock.patch.object(f, "ZONES", [("NO1", "NO", "Oslo", "hvakosterstrommen.no", "NOK_per_kWh")]), \
             mock.patch.object(f, "spot_day", return_value=None), mock.patch.object(f, "datetime", FakeNow):
            out = f.collect_spot(prev)
        self.assertEqual((out[0]["today"]["date"], out[0]["stale"], out[0]["yesterday"]["date"]), ("2026-12-22", False, YDAY))


if __name__ == "__main__":
    unittest.main()
