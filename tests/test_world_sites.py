"""Refinery and water plant files for the World map: the collectors' rules, and the published files themselves."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import world_refineries as R  # noqa: E402
import world_water as W  # noqa: E402

NOW = "2026-12-22T00:00:00+00:00"
LAND = {"features": [{"properties": {"ADM0_A3": "TST", "ADMIN": "Testland"}, "geometry": None}]}


def asset(ident, cap=None, **more):
    return {"Id": ident, "Name": f"Refinery {ident}", "Country": "TST", "Sector": "oil-and-gas-refining", "AssetType": "Deep conversion Coking-FCC-4",
            "Centroid": {"Geometry": [5.0, 6.0]}, "Owners": [{"CompanyName": "A"}, {"CompanyName": "A"}, {"CompanyName": "B"}],
            "EmissionsSummary": [{"Capacity": cap, "CapacityUnits": "BBL per day"}], **more}


def osm(ident, lon, lat, name=None, op=None):
    b = {"o": {"value": "https://www.openstreetmap.org/" + ident}, "w": {"value": f"POINT({lon} {lat})"}}
    if name:
        b["name"] = {"value": name}
    if op:
        b["op"] = {"value": op}
    return b


class Refineries(unittest.TestCase):
    def test_missing_capacity_stays_missing(self):
        d = R.build([asset(1, 1000), asset(2), asset(3, 0)], LAND, NOW)
        self.assertEqual([r[6] for r in d["rows"]], [1000, None, None])
        self.assertEqual((d["withCapacity"], d["capacityBarrelsPerDay"]), (1, 1000))
        self.assertEqual(d["rows"][0][2:6], ["Refinery 1", "Deep conversion", "A; B", "Testland"])

    def test_other_units_are_not_read_as_barrels(self):
        self.assertIsNone(R.capacity_of({"EmissionsSummary": [{"Capacity": 5, "CapacityUnits": "t"}]}))

    def test_an_ignored_filter_stops_the_build(self):
        with self.assertRaises(ValueError):
            R.build([asset(1, 1, Sector="oil-and-gas-production")], LAND, NOW)

    def test_no_position_and_doubles_are_dropped(self):
        d = R.build([asset(1, 1), asset(1, 1), asset(2, 1, Centroid={"Geometry": [0, 0]}), asset(3, 1, Centroid=None)], LAND, NOW)
        self.assertEqual((d["refineries"], d["skipped"]), (1, 2))


class Water(unittest.TestCase):
    def test_a_desalination_plant_is_listed_once(self):
        d = W.split({"waterworks": [osm("way/1", 1, 1, "Usine de dessalement de Sfax"), osm("way/2", 2, 2, "Water works"), osm("way/3", 3, 3)],
                     "wastewater": [], "desalination": [osm("way/3", 3, 3)]})
        self.assertEqual((set(d["waterworks"][0]), set(d["desalination"][0])), ({"way/2"}, {"way/1", "way/3"}))

    def test_names_that_mean_desalination(self):
        for n in ("Desaladora de Torrevieja", "Dessalinitzadora del Llobregat", "Desalobradora", "Taweelah Desalination", "محطة تحلية المياه", "奈多海水淡水化センター",
                  "Μονάδα Αφαλάτωσης Λάρνακας", "Meerwasserentsalzungsanlage Helgoland", "Usine de Désallement des Mamelles"):
            self.assertTrue(W.DESAL.search(n), n)
        for n in ("Stumpy Point Reverse Osmosis Water Plant", "Salt Lake City Water Treatment", "Wasserwerk Salzburg", "Station d'épuration de Salon"):
            self.assertFalse(W.DESAL.search(n), n)

    def test_operator_stays_as_mapped(self):
        d = W.document(W.objects_of([osm("way/1", 1, 1, "Apple Valley Water Treatment Plant")])[0], 0, NOW)
        self.assertEqual(d["rows"], [[1.0, 1.0, 0, "Apple Valley Water Treatment Plant"]])

    def test_point_and_outline_of_one_plant_are_one_site(self):
        d = W.document(W.objects_of([osm("way/1", 1, 1, "Plant A", "City"), osm("node/2", 1.0005, 1), osm("way/3", 1.001, 1, "Plant B", "Rival"), osm("node/4", 2, 2)])[0], 0, NOW)
        self.assertEqual((d["objects"], d["sites"], d["named"]), (4, 3, 2))
        self.assertIn([2.0, 2.0], d["rows"])

    def test_a_small_answer_keeps_every_published_file(self):
        with tempfile.TemporaryDirectory() as t:
            raw, out = Path(t, "raw"), Path(t, "out")
            raw.mkdir()
            out.mkdir()
            Path(out, "wastewater-v1.json").write_text('{"sites":90000}', encoding="utf-8")
            for tags in W.TAGS.values():
                for k, v in tags:
                    Path(raw, f"{k}={v}.json").write_text(json.dumps([osm("way/1", 1, 1)]), encoding="utf-8")
            with self.assertRaises(SystemExit):
                W.main(["--raw", str(raw), "--out", str(out)])
            self.assertEqual([p.name for p in out.iterdir()], ["wastewater-v1.json"])
            self.assertEqual(Path(out, "wastewater-v1.json").read_text(encoding="utf-8"), '{"sites":90000}')


class Published(unittest.TestCase):
    def test_files(self):
        for name, least in (("refineries", 700), ("waterworks", 30000), ("wastewater", 60000), ("desalination", 100)):
            d = json.loads((ROOT / f"data/world-map/{name}-v1.json").read_text(encoding="utf-8"))
            self.assertGreaterEqual(len(d["rows"]), least, name)
            self.assertEqual(len(d["rows"]), d.get("sites", d.get("refineries")), name)
            self.assertTrue(d["attribution"] and d["license"] and d["retrieved"], name)
            self.assertTrue(all(abs(r[0]) <= 180 and abs(r[1]) <= 90 for r in d["rows"]), name)


if __name__ == "__main__":
    unittest.main()
