import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import world_data_centres as W  # noqa: E402


def row(ident, wkt, name=None, op=None):
    b = {"o": {"value": "https://www.openstreetmap.org/" + ident}, "w": {"value": wkt}}
    if name:
        b["name"] = {"value": name}
    if op:
        b["op"] = {"value": op}
    return b


SQUARE = {"features": [{"properties": {"ISO_A2_EH": "XA", "ADMIN": "Testland"},
                        "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]}}]}


class Collector(unittest.TestCase):
    def test_centre_and_area(self):
        lon, lat, area = W.centre_area("POLYGON((5 0,5.001 0,5.001 0.001,5 0.001,5 0))")
        self.assertAlmostEqual(lon, 5.0005, 5)
        self.assertAlmostEqual(lat, .0005, 5)
        self.assertAlmostEqual(area, 12364, delta=20)      # 111.2 m x 111.2 m
        self.assertEqual(W.centre_area("POINT(1.5 -2.5)"), (1.5, -2.5, None))

    def test_multipolygon_sums_parts_and_ignores_holes(self):
        one = "((5 0,5.001 0,5.001 0.001,5 0.001,5 0),(5.0002 0.0002,5.0004 0.0002,5.0004 0.0004,5.0002 0.0002))"
        two = "((5.002 0,5.003 0,5.003 0.001,5.002 0.001,5.002 0))"
        self.assertAlmostEqual(W.centre_area(f"MULTIPOLYGON({one},{two})")[2], 24728, delta=40)

    def test_buildings_of_one_operator_are_one_site_and_neighbours_stay_apart(self):
        d = W.build([row("way/1", "POINT(5 5)", "AWS A", "Amazon Web Services"), row("way/2", "POINT(5.001 5)", "AWS B", "Amazon"),
                     row("way/3", "POINT(5.001 5.0005)", "Other", "Rival"), row("way/4", "POINT(5.1 5)", None, "Amazon"),
                     row("way/1", "POINT(5 5)", "AWS A", "Amazon Web Services")], SQUARE, "2026-12-22T00:00:00+00:00")
        self.assertEqual((d["objects"], d["sites"]), (4, 3))
        self.assertEqual(d["operators"], [["Amazon", 2], ["Rival", 1]])
        self.assertEqual(d["countries"], [["XA", "Testland", 3]])

    def test_country_near_coast_and_far_at_sea(self):
        index = W.country_index(SQUARE)
        self.assertEqual(W.country_of((10.05, 10.02), index)[0], "XA")
        self.assertEqual(W.country_of((30, 30), index), (None, None))

    def test_published_file(self):
        d = json.loads((ROOT / "data/world-map/data-centres-v1.json").read_text(encoding="utf-8"))
        self.assertGreater(d["sites"], W.MIN_SITES)
        self.assertEqual(d["sites"], len(d["rows"]))
        self.assertEqual(d["sites"], sum(c[2] for c in d["countries"]))
        self.assertGreater(len(d["countries"]), 80)
        self.assertIn("OpenStreetMap", d["attribution"])
        self.assertIn("odbl", d["license"])
        self.assertTrue(all(len(r) == len(d["rowFields"]) and -180 <= r[0] <= 180 and -90 <= r[1] <= 90 for r in d["rows"]))
        self.assertEqual(len({r[7] for r in d["rows"]}), len(d["rows"]))


if __name__ == "__main__":
    unittest.main()
