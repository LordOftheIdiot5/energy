"""The day-ahead archive when Energy-Charts is down: Energinet's days go in with their own source, only added, one source per day."""
import json, sys, tempfile, unittest
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import price_rights as R
from delivery_prices import bounds, european_day
import open_history as H
from open_history import append
from price_rights import archived_price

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

    def run_with(self, *rows, missed=None):
        return append(self.tmp.name, {"generated": "2026-12-25T12:00:00+00:00", "europe": list(rows)}, missed=missed)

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

    def test_entsoe_carries_its_terms(self):
        self.assertEqual(self.run_with(day(D25, 50, "entsoe", zone="NL"), day(D25, 50, "entsoe", zone="FI")), 2)
        for r in self.rows():
            self.assertEqual((r["attribution"], r["license"], r["rights_basis"], r["source"]), (R.ENTSOE_SOURCE, R.ENTSOE_LICENSE, R.ENTSOE_BASIS, R.ENTSOE_URL))
        self.assertEqual(self.run_with(day(D25, 51, "charts", zone="NL")), 0, "one source per day")

    def test_the_nordic_zones(self):
        a, _ = bounds(D25)
        def zone(z, host, **more):
            return {"zone": z, "stale": False, "today": {"date": "2026-12-25", "complete": True, "eur": [.05] * 24, "hourStartsUtc": [(a + timedelta(hours=i)).isoformat() for i in range(24)],
                    "sourceUrl": f"https://{host}/api/v1/prices/2026/12-25_{z}.json", "retrievedAt": "2026-12-25T11:00:00+00:00", **more}}
        no, se = "www.hvakosterstrommen.no", "www.elprisetjustnu.se"
        got = append(self.tmp.name, {"generated": "2026-12-25T12:00:00+00:00", "zones": [zone("NO1", no), zone("SE1", se), zone("NO2", no), zone("NO3", se), zone("NO4", no, complete=False), zone("NO5", no, eur=[.05] * 23)]})
        self.assertEqual(got, 2, "NO2 has a European source; a wrong host or a day with a hole stays out")
        self.assertEqual([(r["zone"], r["prices"][0], r["interval_seconds"], r["attribution"]) for r in self.rows()], [("NO1", 50, 3600, "Hva koster str\u00f8mmen"), ("SE1", 50, 3600, "Elpriset just nu")])

    def test_the_missed_days(self):
        doc = json.loads(H.MISSED.read_text(encoding="utf-8"))
        self.assertEqual({r["record"]["delivery_date"] for r in doc["rows"]}, {"2026-12-24", "2026-12-25"})
        for r in doc["rows"]:
            x = r["record"]; a, b = bounds(date.fromisoformat(x["delivery_date"]))
            self.assertTrue(archived_price(x), x["zone"]); self.assertEqual(len(x["prices"]) * x["interval_seconds"], (b - a).total_seconds()); self.assertEqual(datetime.fromisoformat(x["start_utc"]), a)
        self.assertEqual(self.run_with(missed=H.MISSED), len(doc["rows"])); self.assertEqual(self.run_with(missed=H.MISSED), 0)
        self.assertIn("append_open_history(OUT.parent,payload,snow_snapshot,MISSED)", (H.MISSED.parent / "fetch.py").read_text(encoding="utf-8"))

    def test_what_stays_out(self):
        self.assertEqual(self.run_with(day(D25, 50, "entsoe", zone="ES"), day(D25, 50, "entsoe", zone="NL", rightsBasis=None), day(D25, 50, "eds", zone="FR"), day(D25, 50, "eds", zone="NO2", stale=True),
                                       day(D25, 50, "eds", zone="NO2", complete=False), day(D25, 50, "eds", zone="NO2", sourceUrl="https://example.org/dataset/DayAheadPrices")), 0)
        short = day(D25, 50, "eds", zone="NO2"); short["startsUtc"], short["cents"] = short["startsUtc"][:-1], short["cents"][:-1]
        self.assertEqual(self.run_with(short), 0)

    def test_the_site_accepts_only_these_sources(self):
        ok = {"zone": "NO2", "license": CC, "source": "https://api.energy-charts.info/price?bzn=NO2"}
        self.assertTrue(archived_price(ok))
        for bad in ({**ok, "source": "https://example.org/"}, {**ok, "zone": "FI"}, {**ok, "license": R.ENTSOE_LICENSE, "source": R.ENTSOE_URL}, {**ok, "zone": "NO1", "license": R.NORDIC_LICENSE}, {**ok, "license": R.EDS_LICENSE}):
            self.assertFalse(archived_price(bad), bad)

    def test_the_real_archive(self):
        for p in (Path(__file__).resolve().parents[1] / "data/archive/day-ahead").glob("*.json"):
            for r in json.loads(p.read_text(encoding="utf-8"))["rows"]:
                self.assertTrue(archived_price(r), (r["zone"], r["delivery_date"]))


if __name__ == "__main__":
    unittest.main()
