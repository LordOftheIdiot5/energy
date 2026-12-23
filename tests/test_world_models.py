"""The 3D symbol files of the World map: complete, well formed and small enough."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = {p.name[6:-8]: p for p in sorted((ROOT / "data/world-map").glob("model-*-v1.json"))}
JS = (ROOT / "world-map-3d.js").read_text(encoding="utf-8")


class Models(unittest.TestCase):
    def test_every_kind_the_map_draws_has_a_file(self):
        drawn = set(re.findall(r"(\w+): \d+", re.search(r"const SIZE = \{(.*?)\};", JS, re.S).group(1)))
        self.assertGreaterEqual(len(drawn), 24)
        self.assertEqual(drawn - set(FILES), set())

    def test_every_generated_kind_is_published(self):
        more = (ROOT / "scripts/blender_map_models_more.py").read_text(encoding="utf-8")
        made = set(re.findall(r'\("(\w+)", \w+, \d+\)', more[more.index("\nSITES = "):]))
        self.assertEqual(len(made), 25)
        self.assertEqual(made - set(FILES), set())

    def test_meshes_are_well_formed(self):
        for kind, path in FILES.items():
            with self.subTest(kind):
                d = json.loads(path.read_text(encoding="utf-8"))
                self.assertEqual((d["schemaVersion"], d["kind"], d["up"], d["unit"]), (1, kind, "z", "decimetre"))
                self.assertTrue(5 < d["height"] < 200 and 5 < d["width"] < 300)
                self.assertLess(path.stat().st_size, 120_000)
                self.assertTrue(all(re.fullmatch(r"#[0-9a-f]{6}", c) for c in d["colors"]))
                for part in d["parts"]:
                    self.assertEqual(len(part["triangles"]), 3 * len(part["colors"]))
                    self.assertEqual(len(part["points"]) % 3, 0)
                    self.assertLess(max(part["triangles"]), len(part["points"]) // 3)
                    self.assertLess(max(part["colors"]), len(d["colors"]))
                    self.assertGreaterEqual(min(part["points"][2::3]) / 10 + part["at"][2], -3 if part["name"] != "rotor" else 20)


if __name__ == "__main__":
    unittest.main()
