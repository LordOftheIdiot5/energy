"""Published room on the grid: how each source is read, how a figure is tied to a substation, and the published file."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import nordic_grid_capacity as gc  # noqa: E402

FILE = ROOT / "data/world-map/nordic-grid-capacity-v1.json"


def feeder(points, kind="Point", at=(10.0, 60.0), words="", owner="ELVIA"):
    """A WattApp station. points: [(from, generated, kind of series, values)]"""
    return [{"features": [{"geometry": {"type": kind, "coordinates": list(at)}, "properties": {"wattapp:moreInfoUrl": "https://example.org/", "cim:Feeder": {
        "wattapp:PowerSystemResource.owner": owner, "cim:IdentifiedObject.name": [{"@language": "no", "@value": "Vik"}], "wattapp:IdentifiedObject.shortDescription": [{"@language": "no", "@value": words}],
        "nc:Feeder.CapacitySchedule": [{"nc:BaseTimeSeries.kind": k, "nc:BaseTimeSeries.generatedAtTime": made, "nc:CapacitySchedule.CapacityTimePoint": [{"nc:CapacityTimePoint.atTime": since, **v}]} for since, made, k, v in points]}}}]}]


NOW = "BaseTimeSeriesKind.actual"
MAX, MIN = "nc:CapacityTimePoint.maxP", "nc:CapacityTimePoint.minP"


class Norway(unittest.TestCase):
    def read(self, *a, **k):
        return gc.wattapp(feeder(*a, **k), "2026-12-23")

    def test_use_production_and_reservations(self):
        rows, _ = self.read([("2025-03-01", "2025-05-01", NOW, {MAX: "12.5", MIN: "-7", "nc:CapacityTimePoint.maxAllocatedP": "3", "wattapp:requestedConsumption": "20"})])
        r = rows[0]
        self.assertEqual((r["use"], r["make"], r["reservedUse"], r["askedUse"], r["by"]), ([12.5, 12.5], [7, 7], 3, 20, "Elvia"))
        self.assertEqual(r["date"], "2025-03-01", "the older of the two dates")

    def test_a_plan_for_later_is_not_room_today(self):
        rows, _ = self.read([("2025-01-01", "2025-01-01", NOW, {MAX: "2"}), ("2030-01-01", "2025-01-01", NOW, {MAX: "90"}), ("2025-06-01", "2025-06-01", "BaseTimeSeriesKind.schedule", {MAX: "80"})])
        self.assertEqual(rows[0]["use"], [2, 2])
        rows, out = self.read([("2030-01-01", "2025-01-01", NOW, {MAX: "90"})])
        self.assertEqual((rows, dict(out)), ([], {"only a plan for later": 1}))

    def test_blank_is_not_full(self):
        rows, out = self.read([("2025-01-01", "2025-01-01", NOW, {MAX: 0, MIN: 0})])
        self.assertEqual((rows, sum(out.values())), ([], 1))
        self.assertEqual(self.read([("2025-01-01", "2025-01-01", NOW, {MAX: 0, MIN: 0, "wattapp:requestedConsumption": 5})])[0][0]["use"], [0, 0])
        self.assertNotIn("use", self.read([("2025-01-01", "2025-01-01", NOW, {MIN: -8})])[0][0])

    def test_areas_and_iceland_are_left_out(self):
        self.assertEqual(self.read([], kind="Polygon")[0], [])
        self.assertEqual(self.read([("2025-01-01", "2025-01-01", NOW, {MAX: "2"})], at=(-20, 64))[0], [])

    def test_queue_in_the_national_grid(self):
        self.assertEqual(gc.queue("Det er reservasjonskø for kunder fra 5 MW"), 5)
        self.assertIsNone(gc.queue("Kontakt oss"))


class Others(unittest.TestCase):
    def test_swedish_numbers(self):
        self.assertEqual([gc.swedish(x) for x in ("18,15", ">50", "<1", "Ingen uppgift", None)], [(18.15, 18.15), (50, None), (0, 1), None, None])

    def test_a_small_swedish_connection_can_come_sooner(self):
        use = [{"attributes": {"Stationsnamn": "VALBO", "Elkonsumtion_hög__text_": v, "Antal_år_till_möjlig_anslutning": y}, "geometry": {"x": 17, "y": 60}} for v, y in ((">50", "3-5"), ("5,9", "1-2"), (None, "2-3"))]
        rows, _ = gc.vattenfall({"use": use, "wind": [], "solar": [], "store": []}, "2026-07-02")
        self.assertEqual((rows[0]["use"], rows[0]["years"]), ([50, None], {"use": [["1-2", 5.9], ["3-5", 50]]}))

    def test_swedish_county_steps(self):
        self.assertEqual([gc.bracket(x) for x in (0, 49, 50, 299, 500, 900)], [[0, 50], [0, 50], [50, 150], [150, 300], [500, None], [500, None]])

    def test_danish_steps_and_the_lowest_of_two(self):
        self.assertEqual([gc.step(0, 10), gc.step(60, 10), gc.step(40, 20), gc.step(37, 10)], [[0, 19], [60, 69], [40, 59], [37, 37]])
        a = {"DSO_station_name": "Vik", "publication_date": "2026-12-01", "available_capacity_consumption_MW_DSO_station_with_x": 0, "available_capacity_consumption_MW_DSO_station_without_x": 60}
        rows, _ = gc.denmark([{"attributes": a, "geometry": {"x": 10, "y": 56}}])
        self.assertEqual(rows[0]["use"], [0, 19])
        self.assertNotIn("make", rows[0], "half an answer is no answer")

    def test_names(self):
        self.assertEqual([gc.spoken("SVARTBYN"), gc.spoken("Vik ts"), gc.plain("Børstad trafostasjon"), gc.plain("150/60 kV Hasle")], ["Svartbyn", "Vik ts", "borstad", "hasle"])


class Finland(unittest.TestCase):
    def test_words(self):
        self.assertEqual([gc.finnish(x) for x in ("65,0 MW", "Yli 50,0 MW", "Alle 50,0 MW", "81 MW", "0", "", None, "Test")], [[65, 65], [50, None], [0, 50], [81, 81], [0, 0], None, None, None])

    def test_metres_to_degrees(self):
        lon, lat = gc.degrees(500000, 7000000)
        self.assertAlmostEqual(lon, 27, 6)
        self.assertAlmostEqual(lat, 63.12934, 5)        # the arc along the meridian, summed in small steps, gives the same
        # two substations in EPV's metres, against where they stand on our map: far west and near the middle
        for metres, ours in (((225913, 6944973), (21.6692, 62.5338)), ((462911, 7245395), (26.2042, 65.3292))):
            self.assertLess(gc.km(gc.degrees(*metres), ours), 0.05)

    def spot(self, name="Vik", owner="EPV Alueverkko Oy", state="Käytössä", use="65,0 MW", make="", place=(500000, 7000000)):
        return {"properties": {"tab_0_nimi": name, "tab_0_omistaja": owner, "tab_0_tila_fi": state, "tab_0_kulutuskapasiteetti": use, "tab_0_tuotantokapasiteetti": make},
                "geometry": place and {"type": "Point", "coordinates": list(place)}}

    def test_epv(self):
        rows, out = gc.epv({"features": [self.spot(), self.spot("Test", owner="Test"), self.spot("Old", state="Ei käytössä"), self.spot("Blank", use="0", make="0,0 MW"), self.spot("Lost", place=None)]}, "2026-12-23")
        self.assertEqual([(r["name"], r["use"], "make" in r, r["date"]) for r in rows], [("Vik", [65, 65], False, "2026-12-23")])
        self.assertEqual(sum(out.values()), 4)

    def test_steps_and_the_best_transformer(self):
        def one(use, make, store):
            return {"attributes": {"Sähköaseman_nimi": "Vik ", "Luokka_kulutus": use, "Luokka_tuotanto": make, "Luokka_varasto": store}, "geometry": {"x": 27, "y": 62}}
        rows, _ = gc.jse([one(1, 6, None), one(3, 2, 0)], "2026-09-14")
        self.assertEqual([(r["name"], r["use"], r["make"], r["store"]) for r in rows], [("Vik", [10, 30], [100, None], [0, 0])])

    def test_whole_mva(self):
        rows, _ = gc.kss([{"attributes": {"NAME": "Vik", "Kulutus_MVA": 9, "Tuotanto_MVA1": None, "Akusto_MVA": 5}, "geometry": {"x": 27, "y": 61}}], "2025-05-05")
        self.assertEqual((rows[0]["use"], "make" in rows[0], rows[0]["store"]), ([9, 9], False, [5, 5]))

    def test_the_genitive_is_the_same_place(self):
        self.assertEqual(gc.plain("Alakylän sähköasema"), gc.plain("Alakylä"))
        self.assertEqual(gc.plain("Paroinen sähköasema"), gc.plain("Paroinen"))


class Vattenfall(unittest.TestCase):
    PAGE = '<a href="https://experience.arcgis.com/experience/' + "a" * 32 + '">'

    def layers(self, page, titles):
        layer = [{"title": t, "url": "https://x/Kategori_regionn%C3%A4t_1/FeatureServer/" + str(n)} for n, t in enumerate(titles)] + [{"title": "Sol", "url": "https://x/lokal/1"}]
        answers = {"a" * 32: {"dataSources": {"d": {"itemId": "b" * 32}}}, "b" * 32: {"operationalLayers": [{"title": "Group", "layers": layer}]}}
        real, gc.fetch = gc.fetch, lambda url, cache, page_=page, **k: page_ if k.get("page") else next(v for i, v in answers.items() if i in url)
        try:
            return gc.vattenfall_layers(None)
        finally:
            gc.fetch = real

    def test_the_map_is_found_from_the_page(self):
        found = self.layers(self.PAGE, ["Elkonsumtion hög", "Vindkraft", "Sol", "Energilager"])
        self.assertEqual({k: u[-1] for k, u in found.items()}, {"use": "0", "wind": "1", "solar": "2", "store": "3"})

    def test_a_changed_page_or_map_is_an_error(self):
        for page, titles in (("<p>Moved</p>", []), (self.PAGE, ["Vindkraft"])):
            with self.assertRaises(RuntimeError):
                self.layers(page, titles)

    def test_the_next_edition_has_other_field_names(self):
        spot = {"attributes": {"name": "VALBO", "quantityDisplay": ">50", "firstConnectionYear": "2031"}, "geometry": {"x": 17, "y": 60}}
        rows, _ = gc.vattenfall({"use": [spot], "wind": [], "solar": [], "store": []}, "2026-12-17")
        self.assertEqual((rows[0]["name"], rows[0]["use"], "years" in rows[0]), ("VALBO", [50, None], False))


class Refresh(unittest.TestCase):
    """What an unattended run does when a source fails or changes."""
    def setUp(self):
        real, gc.country = gc.country, lambda areas, x, y: "Norway" if x < 20 else "Finland"
        self.addCleanup(setattr, gc, "country", real)
        self.grid = {"areas": [], "stations": [[round(10 + n / 10, 4), 60, "132", f"Vik{n}", "", 0] for n in range(20)] + [[round(25 + n / 10, 4), 62, "110", f"Suo{n}", "", 0] for n in range(20)]}
        self.old, kept = gc.refresh(self.grid, {"stations": {}, "counties": [], "countyOf": {}}, self.read(), "2026-11-01")
        self.assertEqual((len(self.old["stations"]), set(kept)), (40, {"svk"}))

    def rows(self, source, word, x, y, n, mw):
        return [{"name": f"{word}{i}", "lon": x + i / 10, "lat": y, "source": source, "by": "X", "url": "https://example.org/", "date": "2026-10-01", "use": list(mw)} for i in range(n)]

    def read(self, wattapp=20, epv=20, mw=(5, 5)):
        def none():
            raise OSError("no answer")
        return {"wattapp": lambda: (self.rows("wattapp", "Vik", 10, 60, wattapp, mw), gc.Counter()), "epv": none if epv is None else lambda: (self.rows("epv", "Suo", 25, 62, epv, (5, 5)), gc.Counter()), "svk": none}

    def test_a_source_that_fails_keeps_its_figures(self):
        new, kept = gc.refresh(self.grid, self.old, self.read(epv=None, mw=(9, 9)), "2026-12-01")
        self.assertIn("no answer", kept["epv"])
        self.assertEqual({k: e for k, e in new["stations"].items() if e["source"] == "epv"}, {k: e for k, e in self.old["stations"].items() if e["source"] == "epv"})
        self.assertTrue(all(e["use"] == [9, 9] for e in new["stations"].values() if e["source"] == "wattapp"), "the other source is refreshed")
        self.assertEqual(new["coverage"]["Finland"]["keptFromBefore"], ["epv"])

    def test_a_large_loss_is_refused_until_a_person_accepts_it(self):
        new, kept = gc.refresh(self.grid, self.old, self.read(wattapp=12), "2026-12-01")
        self.assertEqual((len(new["stations"]), kept["wattapp"]), (40, "stations: 12 left of 20"))
        new, kept = gc.refresh(self.grid, self.old, self.read(wattapp=12), "2026-12-01", ["wattapp"])
        self.assertEqual((len(new["stations"]), "wattapp" in kept), (32, False))
        self.assertNotIn("wattapp", gc.refresh(self.grid, self.old, self.read(wattapp=17), "2026-12-01")[1], "a small loss is normal")

    def test_all_zero_or_another_unit_is_refused(self):
        self.assertIn("now zero", gc.refresh(self.grid, self.old, self.read(mw=(0, 0)), "2026-12-01")[1]["wattapp"])
        self.assertIn("another unit", gc.refresh(self.grid, self.old, self.read(mw=(5000, 5000)), "2026-12-01")[1]["wattapp"])

    def test_figures_without_a_date_are_refused(self):
        read = self.read()
        rows = [{**r, "date": None} for r in read["wattapp"]()[0]]
        self.assertIn("without a date", gc.refresh(self.grid, self.old, {**read, "wattapp": lambda: (rows, gc.Counter())}, "2026-12-01")[1]["wattapp"])

    def test_kept_figures_follow_a_substation_that_moved_a_little(self):
        grid = {**self.grid, "stations": [[s[0] + (0.002 if s[0] == 25 else 0.05 if s[0] == 25.1 else 0), *s[1:]] for s in self.grid["stations"]]}
        new, _ = gc.refresh(grid, self.old, self.read(epv=None), "2026-12-01")
        self.assertIn("25.002,62", new["stations"])
        self.assertEqual(sum(e["source"] == "epv" for e in new["stations"].values()), 19, "one is no longer there")

    def test_no_change_is_no_change(self):
        self.assertEqual(gc.figures(gc.refresh(self.grid, self.old, self.read(), "2026-12-01")[0]), gc.figures(self.old))
        self.assertNotEqual(gc.figures(gc.refresh(self.grid, self.old, self.read(mw=(6, 6)), "2026-12-01")[0]), gc.figures(self.old))


class Matching(unittest.TestCase):
    def one(self, row, stations):
        found, out = gc.match([{"source": "wattapp", "by": "Elvia", "lon": 10, "lat": 60, **row}], stations)
        return [(f[1], f[2]) for f in found], dict(out)

    def test_same_name_near(self):
        self.assertEqual(self.one({"name": "Vik trafostasjon"}, [[10.01, 60, "132", "Vik", "Elvia", 0]])[0], [(0, "name")])

    def test_same_name_far_away_or_twice_is_left_out(self):
        self.assertEqual(self.one({"name": "Vik"}, [[10.4, 60, "132", "Vik", "Elvia", 0]])[0], [])
        self.assertEqual(self.one({"name": "Vik"}, [[10.0, 60, "132", "Vik", "", 0], [10.04, 60, "132", "Vik", "", 0]]), ([], {"two substations with that name": 1}))

    def test_by_place_only_when_nothing_speaks_against(self):
        spot = [10.001, 60, "132"]
        self.assertEqual(self.one({"name": "Vik"}, [spot + ["", "", 0]])[0], [(0, "place")])
        self.assertEqual(self.one({"name": "Vik"}, [spot + ["Moen", "", 0]])[1], {"another name on our map": 1})
        self.assertEqual(self.one({"name": "Vik"}, [spot + ["", "Statnett", 0]])[1], {"another company on our map": 1})
        self.assertEqual(self.one({"name": "Vik"}, [spot + ["", "", 0], [10.004, 60, "132", "", "", 0]])[1], {"several substations close together": 1})
        self.assertEqual(self.one({"name": "Vik", "source": "vattenfall"}, [spot + ["", "", 0]])[0], [], "Vattenfall moves its dots on purpose")


class Published(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = json.loads(FILE.read_text(encoding="utf-8"))
        cls.grid = json.loads((ROOT / "data/world-map/nordic-power-v1.json").read_text(encoding="utf-8"))

    def test_every_figure_belongs_to_a_substation_of_ours(self):
        ours = {f"{s[0]},{s[1]}" for s in self.grid["stations"]}
        self.assertEqual(set(self.doc["stations"]) - ours, set())
        self.assertEqual(set(self.doc["countyOf"]) - ours, set())
        self.assertGreater(len(self.doc["stations"]), 1200)

    def test_every_figure_has_a_source_a_date_and_a_link(self):
        for e in self.doc["stations"].values():
            self.assertIn(e["source"], self.doc["sources"])
            self.assertRegex(e["date"], "^20[0-9]{2}-[0-9]{2}-[0-9]{2}$")
            self.assertLessEqual(e["date"], self.doc["generated"])
            self.assertTrue(e["url"].startswith("http") and e["name"] and e["by"], e)
            spans = [e[k] for k in ("use", "make", "wind", "solar", "store") if k in e]
            self.assertTrue(spans)
            for lo, hi in spans:
                self.assertTrue(lo >= 0 and (hi is None or hi >= lo), e)
        for s in self.doc["sources"].values():
            self.assertTrue(s["name"] and s["url"].startswith("https://") and s["licence"] and s["says"])

    def test_coverage_adds_up(self):
        c = self.doc["coverage"]
        self.assertEqual(sum(x["withFigure"] for x in c.values()), len(self.doc["stations"]))
        self.assertEqual(sum(x["stations"] for x in c.values()), len(self.grid["stations"]))
        for x in c.values():
            self.assertEqual(x["withFigure"], x["byName"] + x["byPlace"])
            self.assertEqual(x["published"], x["withFigure"] + sum(x["leftOut"].values()))


if __name__ == "__main__":
    unittest.main()
