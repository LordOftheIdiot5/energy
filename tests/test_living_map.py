"""The living map's two files: made by scripts/build_living_map.py from files in data/, current, and honest about what is in them."""
import json, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_living_map as B


def read(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


class LivingMap(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.made, cls.base, cls.layers = B.build(), read(B.BASE), read(B.LAYERS)
        cls.world = read(B.WORLD)

    def test_files_are_current(self):
        for name, body in self.made.items():
            self.assertTrue((ROOT / name).read_text(encoding="utf-8") == body, f"run python scripts/build_living_map.py: {name} is not what the data gives")

    def test_only_pipelines_in_operation(self):
        rows = read("data/gem-gas-202511/gem-gas-pipelines-202511-v1.json")["rows"]
        works = {r["id"] for r in rows if r["status"] == "operating"}
        self.assertLess(len(works), len(rows), "the source also has planned and cancelled ones")
        states = ("operating", "proposed", "cancelled", "retired", "construction")
        fake = {"data/gem-gas-202511/gem-gas-pipelines-202511-v1.json": {"attribution": "a", "license": "l", "caveat": "c", "rows": [{"id": s, "status": s} for s in states]},
                "data/gem-gas-202511/gem-gas-pipeline-routes-202511-v1.geojson": {"features": [{"properties": {"pipeline_id": s}, "geometry": {"type": "LineString", "coordinates": [[10, 50], [12, 52 + i]]}} for i, s in enumerate(states + ("unknown",))]}}
        out = B.layers(lambda name: fake.get(name) or read(name))
        self.assertEqual((len(out["pipes"]), out["sources"]["pipes"]["pipelines"]), (1, 1))

    def test_plants_keep_their_capacity_and_year(self):
        source = read("data/europe-plants-v1.json")
        self.assertEqual(len(self.layers["plants"]), len(source["rows"]))
        self.assertAlmostEqual(sum(p[2] for p in self.layers["plants"]), sum(r["capacity_mw"] for r in source["rows"]), delta=len(source["rows"]) / 2)
        self.assertEqual(self.layers["sources"]["plants"]["year"], 2021)
        self.assertTrue(all(len(p[5]) == 2 and 0 <= p[3] < len(B.FUELS) for p in self.layers["plants"]))

    def test_every_source_has_its_credit(self):
        self.assertIn("OpenStreetMap", self.layers["sources"]["centres"]["credit"])
        self.assertIn("Global Energy Monitor", self.layers["sources"]["pipes"]["credit"])
        self.assertIn("World Resources Institute", self.layers["sources"]["plants"]["credit"])
        self.assertTrue(all(len(p) == 3 for p in self.layers["centres"]), "no names of data centres")

    def test_each_country_of_the_overview_has_a_place(self):
        need = set(read("data/geo-views-v1.json")["europe"]["anchors"])
        self.assertEqual(need - set(self.base["at"]), set())
        self.assertEqual(need - {l[0] for l in self.base["land"]}, set())

    def test_world_stands_where_it_should(self):
        for code, lon, lat in (("NO", 9.5, 61.5), ("US", -98, 39), ("BR", -52, -10), ("AU", 134, -25), ("CN", 104, 35)):   # the points in scripts/build_geo_views.py
            self.assertAlmostEqual(self.world["at"][code][0], lon, delta=.1)
            self.assertAlmostEqual(self.world["at"][code][1], lat, delta=.1)
        points = [v for rings in self.world["land"].values() for r in rings for v in r]
        self.assertTrue(all(-180 <= v <= 180 for v in points[::2]) and all(-60 <= v <= 90 for v in points[1::2]))
        self.assertGreater(len(self.world["land"]), 170)

    def test_shapes_are_the_same_and_small(self):
        shapes = read(B.SHAPES)
        self.assertTrue(all(shapes[k] == self.world[k] for k in ("land", "at", "part")))
        self.assertNotIn("plants", shapes)
        self.assertLess((ROOT / B.SHAPES).stat().st_size, 130_000)

    def test_world_counts_all_plants_but_draws_the_larger(self):
        gone = {i for i, _ in read("data/closed-us-plants-v1.json")["rows"]}
        rows = [r for r in read("data/global-plants-wri-v130.json")["rows"] if r["id"] not in gone]
        names = {p[4] for p in self.world["plants"]}
        self.assertNotIn("Homer City Generating Station", names)      # 2,012 MW of coal; EIA lists its last unit as closed in April 2024
        self.assertEqual(self.world["sources"]["plants"]["closed"]["plants"], len(gone))
        self.assertEqual(self.world["totals"]["US"][0], sum(r["country"] == "USA" for r in rows))
        self.assertEqual(sum(t[0] for t in self.world["totals"].values()), len(rows))
        self.assertEqual(len(self.world["plants"]), sum(r["capacity_mw"] >= B.SMALLEST for r in rows))
        self.assertTrue(all(len(k) == 2 for k in self.world["totals"]), [k for k in self.world["totals"] if len(k) != 2])
        self.assertTrue(all(len(p) == 3 for p in self.world["centres"]), "no names of data centres")
        self.assertEqual({self.world["part"][k] for k in ("CN", "BR", "US", "NO")}, {"Asia", "South America", "North America", "Europe"})

    def test_size(self):
        self.assertLess(len(self.made[B.WORLD]), 800_000)
        self.assertLess(len(self.made[B.BASE]), 100_000)
        self.assertLess(len(self.made[B.LAYERS]), 650_000)


if __name__ == "__main__":
    unittest.main()
