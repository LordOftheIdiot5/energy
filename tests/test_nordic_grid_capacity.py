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
