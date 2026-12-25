"""The day-ahead archive when Energy-Charts is down: Energinet's days go in with their own source, only added, one source per day."""
import json, sys, tempfile, unittest
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import price_rights as R
from delivery_prices import bounds, european_day
from open_history import append, archived_price

CC = "CC BY 4.0 (creativecommons.org/licenses/by/4.0) from Bundesnetzagentur | SMARD.de"


def day(d, value, source="charts", **more):
    a, b = bounds(d)
    ts = list(range(int(a.timestamp()), int(b.timestamp()), 900))
    row = european_day({"unix_seconds": ts, "price": [value] * len(ts)}, d)
    return {**row, **{
        "charts": {"priceSource": "Energy-Charts.info / Bundesnetzagentur | SMARD.de", "licenseInfo": CC, "sourceUrl": "https://api.energy-charts.info/price?bzn=NO2"},
        "eds": {"priceSource": R.EDS_SOURCE, "licenseInfo": R.EDS_LICENSE, "sourceUrl": f"https://{R.EDS_HOST}{R.EDS_PATH}?start={d}"},
        "entsoe": {"priceSource": R.ENTSOE_SOURCE, "licenseInfo": R.ENTSOE_LICENSE, "rightsBasis": R.ENTSOE_BASIS, "sourceUrl": R.ENTSOE_URL}}[source], "retrievedAt": f"{d}T09:00:00+00:00", **more}


D24, D25 = date(2026, 12, 24), date(2026, 12, 25)


class PriceArchive(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)

    def run_with(self, *rows):
        return append(self.tmp.name, {"generated": "2026-12-25T12:00:00+00:00", "europe": list(rows)})

    def rows(self):
        return json.loads((Path(self.tmp.name) / "archive/day-ahead/2026-12.json").read_text(encoding="utf-8"))["rows"]

    def test_energinet_keeps_its_own_source(self):
        self.assertEqual(self.run_with(day(D25, 50, "eds", zone="NO2")), 1)
        r = self.rows()[0]
        self.assertEqual((r["zone"], r["attribution"], r["license"], r["prices"][0]), ("NO2", R.EDS_SOURCE, R.EDS_LICENSE, 50))
        self.assertTrue(r["source"].startswith("https://" + R.EDS_HOST)); self.assertTrue(archived_price(r))

    def test_the_day_before_fills_a_gap_only(self):
        before = {k: v for k, v in day(D24, 40, "eds").items() if k != "marketType"}
        row = day(D25, 50, "eds", zone="NO2", previousDay=before)
        self.assertEqual(self.run_with(row), 2); self.assertEqual(self.run_with(row), 0)
        self.assertEqual(sorted(r["delivery_date"] for r in self.rows()), ["2026-12-24", "2026-12-25"])
        before["cents"] = [9.0] * 96
        self.assertEqual(self.run_with(row), 0, "a day we have is not taken from the day before again")

    def test_one_source_per_day_and_nothing_is_changed(self):
        self.run_with(day(D25, 50, "eds", zone="NO2")); first = self.rows()
        self.assertEqual(self.run_with(day(D25, 51, "charts", zone="NO2")), 0); self.assertEqual(self.rows(), first)
        self.assertEqual(self.run_with(day(D25, 51, "eds", zone="NO2")), 1, "a correction from the same source is added")
        self.assertEqual(self.rows()[0], first[0])
        self.assertEqual(self.run_with(day(D25, 51, "charts", zone="DK1")), 1, "another zone is not held back")

    def test_what_stays_out(self):
        self.assertEqual(self.run_with(day(D25, 50, "entsoe", zone="NL"), day(D25, 50, "eds", zone="FR"), day(D25, 50, "eds", zone="NO2", stale=True),
                                       day(D25, 50, "eds", zone="NO2", complete=False), day(D25, 50, "eds", zone="NO2", sourceUrl="https://example.org/dataset/DayAheadPrices")), 0)
        short = day(D25, 50, "eds", zone="NO2"); short["startsUtc"], short["cents"] = short["startsUtc"][:-1], short["cents"][:-1]
        self.assertEqual(self.run_with(short), 0)

    def test_the_site_accepts_only_these_two_sources(self):
        ok = {"zone": "NO2", "license": CC, "source": "https://api.energy-charts.info/price?bzn=NO2"}
        self.assertTrue(archived_price(ok))
        for bad in ({**ok, "source": "https://example.org/"}, {**ok, "zone": "FI"}, {**ok, "license": R.ENTSOE_LICENSE, "source": R.ENTSOE_URL}, {**ok, "license": R.EDS_LICENSE}):
            self.assertFalse(archived_price(bad), bad)

    def test_the_real_archive(self):
        for p in (Path(__file__).resolve().parents[1] / "data/archive/day-ahead").glob("*.json"):
            for r in json.loads(p.read_text(encoding="utf-8"))["rows"]:
                self.assertTrue(archived_price(r), (r["zone"], r["delivery_date"]))


if __name__ == "__main__":
    unittest.main()
