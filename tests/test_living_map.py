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

    def test_size(self):
        self.assertLess(len(self.made[B.BASE]), 100_000)
        self.assertLess(len(self.made[B.LAYERS]), 650_000)


if __name__ == "__main__":
    unittest.main()
