"""Day-ahead prices for Europe: stored a day ahead, backed up per zone, and never relabelled."""
import json
import sys
import unittest
import urllib.error
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import europe_prices as ep  # noqa: E402
import price_rights as rights  # noqa: E402
from delivery_prices import bounds  # noqa: E402
from publication_policy import project_snapshot  # noqa: E402

UTC = timezone.utc
CC = "CC BY 4.0 (creativecommons.org/licenses/by/4.0) from Bundesnetzagentur | SMARD.de"
PRIVATE = "The data provided herein is for private and internal use only"
D24, D25 = date(2026, 12, 24), date(2026, 12, 25)
MORNING = datetime(2026, 12, 24, 5, 0, tzinfo=UTC)
AFTERNOON = datetime(2026, 12, 24, 13, 0, tzinfo=UTC)
AFTER_MIDNIGHT = datetime(2026, 12, 24, 23, 10, tzinfo=UTC)     # 00:10 on the 25th in Oslo


def prices(day, step=900, zone=None):
    """A different price per day and interval, the same at every source, as the market has one result."""
    a, b = bounds(day, zone)
    return [50 + day.day + i / 100 for i in range(int((b - a).total_seconds() // step))]


class World:
    """All three sources. down: hosts that time out; days: published days; gone: zones ENTSO-E does not have."""

    def __init__(self, days=(D24,), down=(), gone=(), charts_error=None, step=900):
        self.days, self.down, self.gone, self.step = days, down, gone, step
        self.charts_error, self.asked, self.now = charts_error, [], 0.0

    def sleep(self, s):
        self.now += s

    def clock(self):
        return self.now

    def count(self, host):
        return sum(host in u for u in self.asked)

    def __call__(self, url, timeout=25):
        self.asked.append(url)
        host, q = urlsplit(url).netloc, parse_qs(urlsplit(url).query)
        if host in self.down:
            self.now += timeout
            raise TimeoutError("timed out")
        if host == "stocks.nordl.dev":
            return {"schemaVersion": 1, "unit": "EUR/MWh", "zones": {z: {"days": {d.isoformat(): {
                "startUtc": bounds(d, z)[0].strftime("%Y-%m-%dT%H:%M:%SZ"), "resolutionMinutes": (1800 if z == "CY" else self.step) // 60,
                "prices": prices(d, 1800 if z == "CY" else self.step, z), "fetchedAt": "2026-12-23T12:35:00Z"} for d in self.days}}
                for z in rights.ENTSOE_ZONES if z not in self.gone}}
        start = datetime.fromisoformat(q["start"][0].replace("Z", "+00:00"))
        start = start if start.tzinfo else start.replace(tzinfo=UTC)
        day = next((d for d in self.days if bounds(d)[0] == start), None)
        if host == "api.energy-charts.info":
            if self.charts_error:
                raise self.charts_error
            vals = prices(day, self.step) if day else []
            return {"license_info": PRIVATE if q["bzn"][0] in ("FI", "ES") else CC, "unit": "EUR / MWh",
                    "unix_seconds": [int(start.timestamp()) + i * self.step for i in range(len(vals))], "price": vals}
        areas = json.loads(q["filter"][0])["PriceArea"]
        vals = prices(day, self.step) if day else []
        return {"dataset": "DayAheadPrices", "records": [
            {"TimeUTC": (start + timedelta(seconds=i * self.step)).strftime("%Y-%m-%dT%H:%M:%S"), "PriceArea": area,
             "DayAheadPriceEUR": v} for i, v in enumerate(vals) for area in areas]}


CHARTS, ENERGINET, STOCKWATCH = "api.energy-charts.info", "api.energidataservice.dk", "stocks.nordl.dev"


def run(world, now, previous=()):
    rows = ep.collect({r["zone"]: r for r in previous}, world, now, world.sleep, world.clock)
    return {r["zone"]: r for r in rows}


class DayChange(unittest.TestCase):
    def test_tomorrow_is_stored_in_the_afternoon_and_used_after_midnight_with_every_source_down(self):
        first = run(World(), MORNING)
        self.assertEqual(len(first), len(ep.ZONES))
        self.assertFalse(any("nextDay" in r for r in first.values()))
        noon = run(World([D24, D25]), AFTERNOON, first.values())
        self.assertTrue(all(r["date"] == "2026-12-24" and r["nextDay"]["date"] == "2026-12-25" for r in noon.values()))
        dark = World(down=(CHARTS, ENERGINET, STOCKWATCH))
        night = run(dark, AFTER_MIDNIGHT, noon.values())
        for z, r in night.items():
            self.assertEqual((r["date"], r["stale"], r["previousDay"]["date"]), ("2026-12-25", False, "2026-12-24"), z)
            self.assertEqual(r["cents"][0], round(prices(D25)[0] / 10, 3))
            self.assertNotIn("nextDay", r)

    def test_a_complete_day_is_not_asked_again(self):
        first = run(World(), MORNING)
        again = World()
        run(again, MORNING, first.values())
        self.assertEqual(again.asked, [])

    def test_all_sources_down_after_midnight_without_a_stored_day_marks_the_row_old(self):
        first = run(World(), MORNING)
        night = run(World(down=(CHARTS, ENERGINET, STOCKWATCH)), AFTER_MIDNIGHT, first.values())
        self.assertEqual({(r["date"], r["stale"]) for r in night.values()}, {("2026-12-24", True)})

    def test_tomorrow_not_published_yet(self):
        w = World([D24])
        rows = run(w, AFTERNOON)
        self.assertFalse(any("nextDay" in r for r in rows.values()))
        # two zones without tomorrow are enough to know that Energy-Charts does not have it yet
        self.assertEqual(sum(CHARTS in u and "start=2026-12-24T23" in u for u in w.asked), 2)

    def test_clock_change_days(self):
        for day, hours in ((date(2026, 3, 29), 23), (date(2026, 10, 25), 25)):
            for step in (900, 3600):
                for down in ((), (CHARTS,), (CHARTS, ENERGINET)):
                    rows = run(World([day], down, step=step), bounds(day)[0] + timedelta(hours=6))
                    self.assertEqual(len(rows), len(ep.ZONES))
                    self.assertEqual({len(r["cents"]) * r["intervalSeconds"] for r in rows.values()}, {hours * 3600})
                    self.assertEqual({r["intervalSeconds"] for z, r in rows.items() if z != "CY"}, {step})


class Backups(unittest.TestCase):
    def test_every_zone_is_credited_to_the_source_really_used(self):
        rows = run(World(), MORNING)
        self.assertIn("SMARD", rows["FR"]["priceSource"])
        self.assertEqual(rows["FI"]["rightsBasis"], rights.RIGHTS_BASIS)
        self.assertEqual(rows["SE3"]["priceSource"], rights.EDS_SOURCE)
        self.assertEqual(rows["PT"]["priceSource"], rights.ENTSOE_SOURCE)
        rows = run(World(down=(CHARTS,)), MORNING)
        for z in ("DK1", "DK2", "DE-LU", "NO2", "SE4"):
            self.assertEqual(rows[z]["licenseInfo"], rights.EDS_LICENSE, z)
        for z in ("FI", "NL", "BE", "FR", "AT", "CH", "ES", "PL", "IT-North"):
            self.assertEqual((rows[z]["priceSource"], rows[z]["rightsBasis"]), (rights.ENTSOE_SOURCE, rights.ENTSOE_BASIS), z)
            self.assertEqual(rows[z]["retrievedAt"], "2026-12-23T12:35:00Z")

    def test_a_silent_source_is_left_after_two_timeouts(self):
        w = World(down=(CHARTS,))
        self.assertEqual(len(run(w, MORNING)), len(ep.ZONES))
        self.assertEqual(w.count(CHARTS), ep.GIVE_UP_AFTER)
        self.assertLess(w.now, 90, "seconds spent on a source that is down")
        w = World(down=(ENERGINET,))
        self.assertEqual(run(w, MORNING)["SE3"]["priceSource"], rights.ENTSOE_SOURCE)
        w = World(down=(CHARTS, ENERGINET))
        run(w, MORNING)
        self.assertEqual(w.count(ENERGINET), 1)
        w = World([D24, D25], down=(CHARTS,))
        run(w, AFTERNOON)
        self.assertEqual((w.count(ENERGINET), w.count(STOCKWATCH)), (2, 1))

    def test_too_many_requests(self):
        w = World(charts_error=urllib.error.HTTPError("u", 429, "x", {"Retry-After": "3600"}, None))
        self.assertEqual(len(run(w, MORNING)), len(ep.ZONES))
        self.assertEqual(w.count(CHARTS), 1)
        w = World(charts_error=urllib.error.HTTPError("u", 429, "x", {}, None))
        run(w, MORNING)
        self.assertEqual(w.count(CHARTS), 2)

    def test_kosovo_and_cyprus(self):
        rows = run(World([D24, D25]), AFTERNOON)
        cy, xk = rows["CY"], rows["XK"]
        # Cyprus trades half-hours, and midnight in Nicosia is an hour before midnight in Oslo.
        self.assertEqual((cy["startsUtc"][0], cy["intervalSeconds"], len(cy["cents"])), ("2026-12-23T22:00:00+00:00", 1800, 48))
        self.assertEqual(cy["nextDay"]["startsUtc"][0], "2026-12-24T22:00:00+00:00")
        self.assertEqual((xk["startsUtc"][0], xk["country"], xk["name"]), ("2026-12-23T23:00:00+00:00", "XK", "Kosovo"))
        for r in (cy, xk):
            self.assertEqual((r["priceSource"], r["rightsBasis"]), (rights.ENTSOE_SOURCE, rights.ENTSOE_BASIS))
        self.assertFalse({"CY", "XK"} & (rights.OPEN_ZONES | rights.ENTSOE_ARCHIVE))
        self.assertEqual([(b - a) for a, b in [bounds(date(2026, 3, 29), "CY")]], [timedelta(hours=23)])
        # A Cyprus day that begins at midnight in Oslo is not a Cyprus day.
        a, b = bounds(D24)
        stamps = list(range(int(a.timestamp()), int(b.timestamp()), 1800))
        with self.assertRaises(ValueError):
            ep.european_day({"unix_seconds": stamps, "price": [50.0] * len(stamps)}, D24, "CY")

    def test_one_zone_missing_leaves_the_others(self):
        rows = run(World(down=(CHARTS,), gone=("ES",)), MORNING)
        self.assertNotIn("ES", rows)
        self.assertEqual(len(rows), len(ep.ZONES) - 1)

    def test_sources_agree_for_the_same_hours(self):
        a, b, c = run(World(), MORNING), run(World(down=(CHARTS,)), MORNING), run(World(down=(CHARTS, ENERGINET)), MORNING)
        for z in rights.EDS_ZONES:
            for k in ("startsUtc", "cents", "intervalSeconds", "unit"):
                self.assertEqual(a[z][k], b[z][k], (z, k))
                self.assertEqual(a[z][k], c[z][k], (z, k))

    def test_a_backup_day_is_replaced_when_energy_charts_returns(self):
        first = run(World(down=(CHARTS,)), MORNING)
        later = run(World(), MORNING + timedelta(hours=1), first.values())
        self.assertIn("SMARD", later["FR"]["priceSource"])
        self.assertNotIn("rightsBasis", later["FR"])
        self.assertEqual(later["FI"]["priceSource"], rights.ENTSOE_SOURCE)   # not an open zone: no reason to ask again

    def test_the_run_is_bounded_when_energy_charts_works(self):
        w = World([D24, D25])
        run(w, AFTERNOON)
        self.assertLessEqual(w.now, ep.CHARTS_SECONDS + 60)


class Publication(unittest.TestCase):
    def snapshot(self, rows):
        base = json.loads((Path(__file__).resolve().parents[1] / "data/energy.json").read_text(encoding="utf-8"))
        return {r["zone"]: r for r in project_snapshot({**base, "europe": list(rows)})["europe"]}

    def test_every_source_passes_with_its_neighbouring_days(self):
        rows = run(World([D24, D25], down=(CHARTS,)), AFTERNOON, run(World([date(2026, 12, 23)]), MORNING - timedelta(days=1)).values())
        out = self.snapshot(rows.values())
        self.assertEqual(set(out), set(rows))
        self.assertEqual(out["FR"]["nextDay"]["priceSource"], rights.ENTSOE_SOURCE)
        self.assertEqual(out["FR"]["previousDay"]["date"], "2026-12-23")
        self.assertIn("SMARD", out["FR"]["previousDay"]["priceSource"])

    def test_the_published_file_is_enough_after_midnight_with_energy_charts_down(self):
        # The night to 25 December 2026: today came from the published "tomorrow", all 38 zones were dropped, and no file was saved.
        down, published = (CHARTS,), []
        for now in (MORNING, AFTERNOON, AFTER_MIDNIGHT):
            rows = run(World(days=(D24, D25), down=down), now, published).values()
            published = list(self.snapshot(rows).values())
            self.assertEqual({r["zone"] for r in published}, {r["zone"] for r in rows}, now)
            self.assertGreaterEqual(len(published), 40)
        self.assertEqual({r["date"] for r in published}, {D25.isoformat()})
        self.assertTrue(all(r["marketType"] == "day_ahead" and r["points"] == len(r["cents"]) for r in published))

    def test_unmarked_or_foreign_prices_stay_out(self):
        fr = run(World(down=(CHARTS,)), MORNING)["FR"]
        self.assertEqual(self.snapshot([{**fr, "rightsBasis": None}]), {})
        self.assertEqual(self.snapshot([{**fr, "sourceUrl": "https://example.com/prices.json"}]), {})
        self.assertEqual(self.snapshot([{**fr, "zone": "GB"}]), {})
        out = self.snapshot([{**fr, "nextDay": {**fr, "sourceUrl": "https://example.com/x"}}])
        self.assertNotIn("nextDay", out["FR"])

    def test_restricted_days_stay_out_of_the_open_archive(self):
        fr = run(World(down=(CHARTS,)), MORNING)["FR"]
        self.assertFalse(rights.permitted("FR", fr["licenseInfo"]))


if __name__ == "__main__":
    unittest.main()
