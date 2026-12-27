"""Today in energy: scoring, selection and templates, including stale and missing sources."""
import json
import re
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import briefing as b  # noqa: E402

NOW = datetime(2026, 12, 22, 6, 20, tzinfo=timezone.utc)
TODAY = NOW.date()


def day_ahead_rows(zone, values_by_day):
    rows = []
    for d, v in values_by_day.items():
        start = datetime.combine(d - timedelta(days=1), datetime.min.time(), timezone.utc).replace(hour=23)
        prices = v if isinstance(v, list) else [v] * 24
        rows.append({"zone": zone, "delivery_date": d.isoformat(), "interval_seconds": 3600, "start_utc": start.isoformat(),
                     "prices": prices, "attribution": "Energy-Charts.info / Bundesnetzagentur | SMARD.de", "source": "https://api.energy-charts.info/price"})
    return rows


def history(n=20, value=100.0, wobble=5.0):
    return {TODAY - timedelta(days=i): value + (wobble if i % 2 else -wobble) for i in range(1, n + 1)}


def nordic_zone(zone, today_eur, tomorrow_eur=None):
    def day(d, v):
        start = datetime.combine(d - timedelta(days=1), datetime.min.time(), timezone.utc).replace(hour=23)
        return {"date": d.isoformat(), "hourStartsUtc": [(start + timedelta(hours=i)).isoformat() for i in range(24)],
                "eur": v if isinstance(v, list) else [v] * 24, "sourceUrl": "https://www.hvakosterstrommen.no/x", "retrievedAt": "2026-12-21T12:00:00+00:00"}
    return {"zone": zone, "country": zone[:2], "displaySource": "Hva koster strømmen", "stale": False,
            "today": day(TODAY, today_eur), "tomorrow": day(TODAY + timedelta(days=1), tomorrow_eur) if tomorrow_eur is not None else None}


class Formatting(unittest.TestCase):
    def test_age_note_only_after_two_hours(self):
        self.assertIsNone(b.age_note(NOW - timedelta(minutes=110), NOW))
        self.assertEqual(b.age_note(NOW - timedelta(hours=5), NOW), "as of 22 Dec 01:20 UTC \u00b7 5 h ago")
        self.assertEqual(b.age_note("2026-12-19", NOW, date_only=True), "as of 19 Dec \u00b7 3 d ago")
        self.assertIsNone(b.age_note(None, NOW))

    def test_zscore_floor_keeps_flat_history_calm(self):
        self.assertAlmostEqual(b.zscore(101, [100] * 20, floor=3), 1 / 3)
        self.assertGreater(b.zscore(160, [95, 105] * 10, floor=3), 10)

    def test_euro_format(self):
        self.assertEqual(b.eur(163.4), "\u20ac163/MWh")
        self.assertEqual(b.eur(-5.24), "\u2212\u20ac5.2/MWh")


class Prices(unittest.TestCase):
    def test_spike_is_a_record_with_hour_and_source(self):
        today = [150.0] * 24
        today[17] = 260.0
        rows = day_ahead_rows("IT-North", {**history(), TODAY: today})
        got = {s["type"]: s for s in b.price_stories(rows, {}, NOW)}
        s = got["price_high"]
        self.assertFalse(s["record"], "20 days of figures are too few to speak of records")
        self.assertIn("\u20ac155/MWh", s["title"])
        self.assertNotIn("record", s["title"] + s["detail"])
        self.assertIn("30-day normal of \u20ac100/MWh", s["detail"])
        self.assertIn("\u20ac260/MWh at 16:00 UTC", s["detail"])  # 17th slot of a day that starts 23:00 UTC
        self.assertEqual(s["link"]["hour"], "2026-12-22T16:00:00Z")
        self.assertIn("Energy-Charts", s["source"])
        self.assertIsNone(s["ageNote"])
        self.assertNotIn("price_low", got)

    def test_a_record_names_the_last_day_that_went_as_far_or_where_the_records_begin(self):
        # 40 days of records, compared with the last 30: the text said that the records begin with those 30
        low = {**history(n=40), TODAY: 50.0}
        s = next(s for s in b.price_stories(day_ahead_rows("SE4", low), {}, NOW) if s["type"] == "price_low")
        self.assertIn("the lowest since our records began on 12 Nov", s["title"])
        self.assertNotIn("22 Nov", s["title"] + s["detail"])
        s = next(s for s in b.price_stories(day_ahead_rows("CH", {**history(n=365), TODAY: 50.0}), {}, NOW) if s["type"] == "price_low")
        self.assertIn("the lowest since our records began on 22 Dec 2025", s["title"], "a day a year ago has its year")
        # another zone with one day only, last in the list, has no say in it (27 Dec: "the lowest since our records began on 27 Dec")
        both = day_ahead_rows("SE4", low) + day_ahead_rows("ZZ", {TODAY: 90.0})
        s = next(s for s in b.price_stories(both, {}, NOW) if s["type"] == "price_low")
        self.assertIn("the lowest since our records began on 12 Nov", s["title"])
        s = next(s for s in b.price_stories(day_ahead_rows("SE4", {**low, TODAY - timedelta(days=35): 40.0}), {}, NOW) if s["type"] == "price_low")
        self.assertIn("the lowest since 17 Nov", s["title"])

    def test_every_month_of_the_archive_counts_for_a_record(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "archive" / "day-ahead"
            f.mkdir(parents=True)
            for m in ("2026-06", "2026-12"):
                (f / f"{m}.json").write_text(json.dumps({"rows": [{"zone": m}]}))
            self.assertEqual([r["zone"] for r in b.archive_rows(Path(d), "day-ahead", NOW, every=True)], ["2026-06", "2026-12"])

    def test_too_little_history_gives_no_story(self):
        rows = day_ahead_rows("FR", {**history(n=10), TODAY: 300.0})
        self.assertEqual(b.price_stories(rows, {}, NOW), [])

    def test_missing_today_gives_no_story(self):
        self.assertEqual(b.price_stories(day_ahead_rows("FR", history()), {}, NOW), [])

    def test_negative_prices(self):
        today = [20.0] * 24
        today[14] = today[15] = -5.0
        rows = day_ahead_rows("DE-LU", {TODAY: today}) + day_ahead_rows("NL", {TODAY: 30.0})
        s = b.negative_price_story(rows, {}, NOW)
        self.assertEqual(s["zones"], ["DE-LU"])
        self.assertIn("\u2212\u20ac5.0/MWh at 13:00 UTC", s["detail"])
        self.assertIn("for 2 h", s["detail"])
        self.assertIsNone(b.negative_price_story(day_ahead_rows("NL", {TODAY: 30.0}), {}, NOW))


class Tomorrow(unittest.TestCase):
    def test_published_prices(self):
        energy = {"zones": [nordic_zone("NO2", 0.10, 0.12), nordic_zone("SE1", 0.03, 0.02)]}
        s = b.tomorrow_story(energy, NOW)
        self.assertEqual(s["type"], "tomorrow")
        self.assertIn("Tomorrow in Norway and Sweden: \u20ac20/MWh to \u20ac120/MWh", s["title"])
        self.assertIn("23 Dec", s["detail"])
        self.assertIn("Hva koster", s["source"])
        self.assertNotIn("pending", s)

    def test_not_yet_published_says_when_and_shows_no_numbers_as_zero(self):
        s = b.tomorrow_story({"zones": [nordic_zone("NO2", 0.10)]}, NOW)
        self.assertTrue(s["pending"])
        self.assertIn("12:45 CET", s["detail"])
        self.assertNotIn("\u20ac0", s["title"] + s["detail"])
        self.assertTrue(b.tomorrow_story(None, NOW)["pending"])


class Reservoirs(unittest.TestCase):
    # NVE's figures for week 51 of 2026: the zones add up to 50.87 TWh and 58.2%, the national row says 50.66 and 57.9%
    zones = {"NO1": (0.584, 3.51, 6.0, 0.6804), "NO2": (0.4448, 15.14, 34.04, 0.7313), "NO3": (0.583, 5.2, 8.92, 0.6477),
             "NO4": (0.8459, 17.83, 21.08, 0.6906), "NO5": (0.5286, 9.19, 17.39, 0.695)}
    energy = {"reservoirs": {"year": 2026, "week": 50, "national": {"fill": 0.5794, "twh": 50.66, "normal": 0.7014}, "zones": {
        k: {"fill": f, "twh": t, "capacityTwh": c, "normal": n, "years": 31} for k, (f, t, c, n) in zones.items()}}}

    def changed(self, **more):
        return {"reservoirs": {**self.energy["reservoirs"], **more}}

    def test_national_row_is_used_when_the_zones_add_up_to_something_else(self):
        self.assertAlmostEqual(sum(z[1] for z in self.zones.values()), 50.87)
        s = b.reservoir_story(self.energy, NOW)
        self.assertEqual(s["title"], "Norway's reservoirs 57.9% full, 12.2 points below normal")
        self.assertIn("hold 50.7 TWh", s["detail"])
        self.assertNotIn("50.9", s["detail"])
        self.assertIn("Normal for the week is 70.1%, NVE's own median", s["detail"])
        self.assertIn("NO2 is furthest off at 44.5%", s["detail"])
        self.assertEqual((s["value"], s["normal"]), (57.94, 70.14))
        self.assertEqual(s["ageNote"], "as of 13 Dec \u00b7 9 d ago")

    def test_no_national_row_no_national_claim(self):
        for national in (None, {}, {"fill": None, "twh": 50.66}, {"fill": 0.5794}, {"fill": float("nan"), "twh": 50.66}, {"fill": 0.5794, "twh": 50.66, "normal": None}):
            self.assertIsNone(b.reservoir_story(self.changed(national=national), NOW), national)

    def test_a_missing_zone_gives_no_normal_for_the_country(self):
        zones = {k: v for k, v in self.energy["reservoirs"]["zones"].items() if k != "NO4"}
        self.assertIsNone(b.reservoir_story(self.changed(zones=zones), NOW))
        self.assertIsNone(b.reservoir_story(self.changed(zones={**zones, "NO4": {"fill": 0.8, "capacityTwh": 21.08, "normal": None}}), NOW))

    def test_stale_or_missing(self):
        self.assertIsNone(b.reservoir_story(self.changed(week=45), NOW))
        self.assertIsNone(b.reservoir_story({}, NOW))


class Gas(unittest.TestCase):
    def rows(self, last_day, last_change):
        rows = [{"code": "EU", "date": (last_day - timedelta(days=i)).isoformat(), "changePct": -0.4 + (0.02 if i % 2 else -0.02),
                 "fullPct": 60 - i * 0.4, "twh": 600} for i in range(1, 25)]
        return rows + [{"code": "EU", "date": last_day.isoformat(), "changePct": last_change, "fullPct": 55.4, "twh": 627}]

    def test_storage_slower_draw_with_age(self):
        s = b.gas_storage_story(self.rows(TODAY - timedelta(days=1), -0.17), {}, NOW)
        self.assertIn("drawing down slower than usual", s["title"])
        self.assertIn("\u22120.17 points", s["detail"])
        self.assertEqual(s["ageNote"], "as of 21 Dec \u00b7 30 h ago")

    def test_storage_stale_is_dropped(self):
        self.assertIsNone(b.gas_storage_story(self.rows(TODAY - timedelta(days=9), -0.9), {}, NOW))
        self.assertIsNone(b.gas_storage_story([], {}, NOW))

    def test_lng_missing_or_short(self):
        self.assertIsNone(b.lng_story(None, NOW))
        self.assertIsNone(b.lng_story({"rowFields": ["gasDay"], "countries": {"DE": {"rows": []}}}, NOW))

    def test_lng_below_normal(self):
        f = {"rowFields": ["gasDay", "lng"], "attribution": "ENTSOG TP", "sourceUrl": "https://transparency.entsog.eu/",
             "countries": {c: {"rows": [[(TODAY - timedelta(days=i)).isoformat(), 300.0 if i > 2 else 200.0] for i in range(2, 30)]} for c in ("FR", "ES")}}
        s = b.lng_story(f, NOW)
        self.assertIn("LNG into Europe at 400 GWh a day, 33% below normal", s["title"])
        self.assertIn("provisional", s["detail"])

    def test_lng_day_that_is_not_complete_is_not_a_fall(self):
        day = lambda i: (TODAY - timedelta(days=i)).isoformat()
        country = lambda **more: {"rows": [[day(i), 300.0 if i > 2 else 60.0] for i in range(2, 30)], **more}
        f = {"rowFields": ["gasDay", "lng"], "attribution": "ENTSOG TP", "sourceUrl": "https://transparency.entsog.eu/",
             "collectedAt": day(1) + "T08:00:00+00:00", "countries": {"FR": country(), "ES": country()}}
        self.assertEqual(b.lng_story(f, NOW)["value"], 600.0)      # still filling up
        f["collectedAt"] = day(0) + "T01:00:00+00:00"
        self.assertEqual(b.lng_story(f, NOW)["value"], 120.0)      # complete: a true fall
        f["countries"]["FR"]["incomplete"] = {day(2): ["lng"]}
        self.assertEqual(b.lng_story(f, NOW)["value"], 600.0)      # an operator is missing


class Oil(unittest.TestCase):
    def brent(self, last_day, last):
        pts = [[(last_day - timedelta(days=i)).isoformat(), 95.0 + (0.5 if i % 2 else -0.5)] for i in range(1, 400)]
        return {"prices": {"sourceUrl": "https://www.eia.gov/", "series": {"RBRTE": {"points": pts[::-1] + [[last_day.isoformat(), last]]}}}}

    def test_brent_low_is_a_year_record(self):
        s = b.brent_story(self.brent(TODAY - timedelta(days=1), 83.33), NOW)
        self.assertEqual(s["record"], "low")
        self.assertIn("lowest in a year", s["title"])
        self.assertIn("30-day average of $95.0", s["detail"])
        self.assertEqual(s["ageNote"], "as of 21 Dec \u00b7 30 h ago")

    def test_brent_stale_or_missing(self):
        self.assertIsNone(b.brent_story(self.brent(TODAY - timedelta(days=30), 80), NOW))
        self.assertIsNone(b.brent_story({}, NOW))

    def reference(self, last_day, last):
        rows = [{"date": (last_day - timedelta(days=i)).isoformat(), "value": 95.0 + (0.5 if i % 2 else -0.5)} for i in range(400, 0, -1)]
        return {"series": [{"key": "eia:RWTC", "unit": "USD/barrel", "history": [{"date": TODAY.isoformat(), "value": 1.0}] * 50},
                           {"key": "eia:RBRTE", "unit": "USD/barrel", "sourceUrl": "https://www.eia.gov/ref", "history": rows + [{"date": last_day.isoformat(), "value": last}]}]}

    def test_brent_reads_the_newest_of_two_files(self):
        old, new = TODAY - timedelta(days=7), TODAY - timedelta(days=1)
        s = b.brent_story(self.brent(old, 83.33), NOW, self.reference(new, 93.05))
        self.assertEqual((s["value"], s["asOf"], s["sourceUrl"]), (93.05, new.isoformat(), "https://www.eia.gov/ref"))
        s = b.brent_story(self.brent(new, 93.05), NOW, self.reference(old, 83.33))
        self.assertEqual((s["value"], s["asOf"], s["sourceUrl"]), (93.05, new.isoformat(), "https://www.eia.gov/"))
        self.assertEqual(b.brent_story(None, NOW, self.reference(new, 93.05))["value"], 93.05)

    def test_only_an_old_brent_price_is_no_story(self):
        # 22 December 2026 is a Tuesday: 16 December is 4 weekdays back, 15 December 5
        self.assertEqual(b.weekdays_since(date(2026, 12, 16), TODAY), 4)
        self.assertEqual(b.brent_story(self.brent(date(2026, 12, 16), 83.33), NOW)["value"], 83.33)
        self.assertIsNone(b.brent_story(self.brent(date(2026, 12, 15), 83.33), NOW, self.reference(date(2026, 12, 14), 84.28)))

    def test_the_briefing_reads_both_oil_files_from_the_folder(self):
        with tempfile.TemporaryDirectory() as d:
            data = Path(d)
            (data / "oil-flow-v1.json").write_text(json.dumps(self.brent(date(2026, 12, 15), 83.33)))
            (data / "economic-reference-v1.json").write_text(json.dumps(self.reference(date(2026, 12, 21), 93.05)))
            brent = [s for s in b.build(data, NOW)["stories"] if s["type"] == "brent"]
        self.assertEqual([s["value"] for s in brent], [93.05])

    def test_us_crude_missing(self):
        self.assertIsNone(b.us_crude_story({}, NOW))

    def test_chokepoint_far_below_normal_is_labelled_estimate(self):
        last = TODAY - timedelta(days=9)
        days = [[(last - timedelta(days=i)).isoformat(), 0 if i < 30 else 25, 0, (3 if i < 30 else 54)] for i in range(0, 380)]
        oil = {"portwatch": {"attribution": "IMF PortWatch", "sourceUrl": "https://portwatch.imf.org/",
                             "chokepoint_fields": ["date", "tanker transits", "tanker capacity (deadweight tonnes)", "all transits"],
                             "chokepoints": [{"name": "Strait of Hormuz", "days": days[::-1]}]}}
        s = b.chokepoint_story(oil, NOW)
        self.assertTrue(s["estimate"])
        self.assertIn("Strait of Hormuz: 21 transits in a week, against 378 a year ago", s["title"])
        self.assertGreater(s["score"], 3.5)
        self.assertIsNone(b.chokepoint_story({}, NOW))


class Corrections(unittest.TestCase):
    def day(self, *kinds):
        return {"schemaVersion": 1, "date": "2026-12-22", "generated": "2026-12-22T06:20:00Z",
                "stories": [{"type": k, "topic": "oil", "title": f"{k} title", "detail": f"{k} text", "rank": i + 1} for i, k in enumerate(kinds)]}

    def test_a_correction_keeps_the_text_and_survives_the_next_run_of_the_day(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            read = lambda n: json.loads((out / n).read_text(encoding="utf-8"))
            b.write(self.day("brent", "gas", "tomorrow"), out)
            b.correct(out, "2026-12-22", "brent", "old", "new", NOW)
            fix = {"said": "old", "right": "new", "corrected": "2026-12-22"}
            for name in ("2026-12-22.json", "latest.json"):
                s = read(name)["stories"][0]
                self.assertEqual((s["title"], s["detail"], s["correction"]), ("brent title", "brent text", fix))
            self.assertEqual(read("index.json")["briefings"][0]["lead"], "gas title")      # the list does not lead with it
            b.write(self.day("brent", "gas", "tomorrow"), out)      # written again at noon
            self.assertEqual(read("latest.json")["stories"][0]["correction"], fix)
            self.assertEqual(read("index.json")["briefings"][0]["lead"], "gas title")
            b.write(self.day("gas", "tomorrow"), out)      # not picked this time: the corrected story stays
            self.assertEqual([(s["type"], s["rank"], "correction" in s) for s in read("latest.json")["stories"]],
                             [("gas", 1, False), ("brent", 2, True), ("tomorrow", 3, False)])
            b.write({**self.day("brent", "tomorrow"), "date": "2026-12-23"}, out)      # another day is another text
            self.assertNotIn("correction", read("latest.json")["stories"][0])

    def test_nothing_to_correct_is_an_error(self):
        with tempfile.TemporaryDirectory() as d:
            b.write(self.day("gas"), Path(d))
            for day, kind, right in (("2026-12-22", "brent", "x"), ("2026-12-21", "gas", "x"), ("2026-12-22", "gas", "")):
                with self.assertRaises(SystemExit):
                    b.correct(Path(d), day, kind, "said", right, NOW)

    def test_the_wrong_texts_of_december_2026_have_their_correction(self):
        folder = Path(__file__).resolve().parent.parent / "data" / "briefings"
        for day, kind, title, right in (
                ("22", "brent", "Brent at $83.33, 12% below", "$93.05"), ("23", "brent", "Brent at $83.33, 12% below", "$93.05"),
                ("22", "reservoirs", "59.8% full, 13.6 points", "59.5% full"), ("23", "reservoirs", "58.2% full, 13.6 points", "57.9% full"),
                ("24", "reservoirs", "57.9% full, 13.8 points", "12.2 points"), ("24", "price_low", "the lowest since 24 Nov", "17 Nov"),
                ("25", "price_low", "the lowest since 25 Nov", "17 Nov")):
            brief = json.loads((folder / f"2026-12-{day}.json").read_text(encoding="utf-8"))
            s = next(s for s in brief["stories"] if s["type"] == kind)
            self.assertIn(title, s["title"])      # what was published is still there
            self.assertIn(right, s["correction"]["right"])
            self.assertRegex(s["correction"]["corrected"], r"^2026-12-\d\d$")
        for e in json.loads((folder / "index.json").read_text(encoding="utf-8"))["briefings"]:
            brief = json.loads((folder / f"{e['date']}.json").read_text(encoding="utf-8"))
            self.assertNotIn(e["lead"], [s["title"] for s in brief["stories"] if s.get("correction")])


class Selection(unittest.TestCase):
    def test_at_most_two_per_topic_and_four_stories(self):
        c = [{"topic": t, "score": s, "type": t + str(s), "title": ""} for t, s in
             [("power", 4), ("power", 3.9), ("power", 3.8), ("gas", 3), ("oil", 2), ("world", 1), ("world", 0.2)]]
        got = b.pick(c)
        self.assertEqual([s["topic"] for s in got], ["power", "power", "gas", "oil"])

    def test_empty_data_folder_still_ends_with_tomorrow_and_no_zero_values(self):
        with tempfile.TemporaryDirectory() as d:
            brief = b.build(Path(d), NOW)
        self.assertEqual([s["type"] for s in brief["stories"]], ["tomorrow"])
        self.assertTrue(brief["stories"][0]["pending"])
        self.assertGreaterEqual(len(brief["skipped"]), 7)

    def test_every_sentence_has_number_source_and_time_and_files_are_written(self):
        with tempfile.TemporaryDirectory() as d:
            data = Path(d)
            (data / "archive" / "day-ahead").mkdir(parents=True)
            rows = day_ahead_rows("IT-North", {**history(), TODAY: 180.0})
            (data / "archive" / "day-ahead" / "2026-12.json").write_text(json.dumps({"rows": rows}))
            (data / "energy.json").write_text(json.dumps({"zones": [nordic_zone("NO2", 0.1, 0.11)], **Reservoirs.energy}))
            brief = b.build(data, NOW)
            b.write(brief, data / "briefings")
            self.assertTrue((data / "briefings" / "2026-12-22.json").exists())
            idx = json.loads((data / "briefings" / "index.json").read_text(encoding="utf-8"))
            self.assertEqual(idx["briefings"][0]["date"], "2026-12-22")
        self.assertEqual(brief["stories"][-1]["type"], "tomorrow")
        for s in brief["stories"]:
            self.assertRegex(s["detail"], r"\d")
            self.assertTrue(s["source"])
            self.assertTrue(re.search(r"\d+ (Dec|week)|week \d+", s["detail"]), s["detail"])


if __name__ == "__main__":
    unittest.main()
