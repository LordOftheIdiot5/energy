"""Norway's wind farms (scripts/norway_wind.py): NVE decides which ones run, and every file that the pages read follows it."""
import importlib.util
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import norway_wind as w  # noqa: E402

NVE = [{"name": n, "mw": v} for n, v in [("Sørfjord", 98.9), ("Skinansfjellet og Gravdal", 138.6), ("Sørmarkfjellet", 130.2), ("Hitra", 55.2), ("Hitra 2", 93.6), ("Nygårdsfjellet", 32.2), ("Twin", 11.5), ("Twin vindkraftverk", 12.6)]]
HYWIND = "Hywind Tampen Floating Offshore wind farm"


def row(name, mw, status="operating", country="Norway", kind="wind", pid=None):
    return {"name": name, "capacity": str(mw), "status": status, "country-area1": country, "asset-type": kind, "project-id": pid or name}


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


class Checked(unittest.TestCase):
    def test_only_what_nve_lists_runs(self):
        rows = [row("Sorfjord wind farm", 99), row("Hordavind wind farm", 682), row("New wind farm", 30), row("Bjerkreim Gravdal wind farm", 63), row("Bjerkreim Skinansfjellet wind farm", 76), row("Twin (Owner; Bank) wind farm", 12)]
        kept, left, notes = w.checked(rows, NVE)
        self.assertEqual([r["name"] for r in kept], ["Sorfjord wind farm", "Bjerkreim Gravdal wind farm", "Bjerkreim Skinansfjellet wind farm", "Twin (Owner; Bank) wind farm"])
        self.assertEqual((notes, [r["capacity"] for r in kept]), ([], ["99", "63", "76", "12"]), "sizes that fit stay")
        self.assertEqual(left, [["Hordavind wind farm", 682, w.WHY["Hordavind wind farm"]], ["New wind farm", 30, w.NOT_LISTED]])

    def test_other_countries_kinds_and_plans_are_left_alone(self):
        rows = [row("Far wind farm", 50, country="Sweden"), row("Falls", 50, kind="hydropower"), row("Plan wind farm", 50, "announced")]
        self.assertEqual(w.checked(rows, NVE), (rows, [], []))

    def test_what_nve_lists_is_not_mothballed(self):
        rows = [row("Sormarkfjellet wind farm", 130, "mothballed"), row("Hitra wind farm", 149), row("Hitra wind farm", 20, "construction")]
        kept, left, notes = w.checked(rows, NVE)
        self.assertEqual(([r["status"] for r in kept], left, notes), (["operating", "operating", "construction"], [], []))
        self.assertEqual(rows[0]["status"], "mothballed", "the rows given are not changed")

    def test_nves_size_when_ours_is_far_off(self):
        rows = [row("Nygardsfjellet wind farm", 10, pid="a"), row("Nygardsfjellet wind farm", 15, pid="a")]
        kept, left, notes = w.checked(rows, NVE)
        self.assertAlmostEqual(sum(float(r["capacity"]) for r in kept), 32.2, places=1)
        self.assertEqual((left, notes), ([], [["Nygardsfjellet wind farm", "size", "32.2 MW is NVE's figure. Global Energy Monitor has 25 MW.", "NVE"]]))

    def test_one_that_runs_without_nve_is_kept_and_says_why(self):
        rows = [row(HYWIND, 88)]
        kept, left, notes = w.checked(rows, NVE)
        self.assertEqual((kept, left), (rows, []))
        self.assertRegex(notes[0][2], "oil platforms.*not the grid on land")
        for why, source in w.KEEP.values():
            self.assertTrue(why and "https://" in source)


class Files(unittest.TestCase):
    """These fail on the files from before 24 December 2026: Hordavind, 682 MW, was in all three."""

    def setUp(self):
        self.nve = w.register()
        self.names = {w.key(p["name"]) for p in self.nve}

    def listed(self, name):
        return name in w.KEEP or w.key(w.SAME.get(name, name)) in self.names

    def test_the_list(self):
        self.assertGreaterEqual(len(self.nve), 60)
        self.assertTrue(4500 < sum(p["mw"] for p in self.nve) < 9000)
        self.assertTrue(set(w.SAME.values()) <= {p["name"] for p in self.nve})
        self.assertIn("NLOD", read("data/norway-wind-v1.json")["source"])

    @unittest.skipUnless(importlib.util.find_spec("shapely"), "needs shapely; the workflow of the Nordic grid runs it")
    def test_every_large_wind_farm_on_the_simulated_map_is_on_the_list(self):
        from shapely.geometry import Point, Polygon
        from shapely.ops import unary_union
        d = read("data/world-map/nordic-power-v1.json")
        land = lambda *names: unary_union([Polygon(r).buffer(0) for a in d["areas"] if a["country"] in names for r in a["rings"]])  # noqa: E731
        norway = land("Norway").buffer(.05).difference(land("Sweden", "Finland"))      # a little wider, for the coast
        # at sea a plant can belong to a neighbour; west of 4 degrees and north of 60 it is Norway
        ours = [p for p in d["plants"] if p[2] == "wind" and (norway.contains(Point(p[0], p[1])) or (p[0] < 4 and p[1] > 60))]
        self.assertGreater(len(ours), 40)
        self.assertEqual([p[4] for p in ours if p[3] >= 20 and not self.listed(p[4])], [])
        shown = {w.key(w.SAME.get(p[4], p[4])) for p in d["plants"] if p[2] == "wind"}      # all, since Marker stands on the border
        # NVE counts a later part of a wind farm on its own; Global Energy Monitor counts them as one
        missing = [p["name"] for p in self.nve if p["mw"] >= 20 and w.key(p["name"]) not in shown and w.key(p["name"]).rstrip("0123456789") not in shown]
        self.assertEqual(missing, [])
        self.assertIn(HYWIND, [p[4] for p in ours])
        self.assertEqual({x[0].split()[0]: x[1] for x in d["plantNotes"] if x[3] == "NVE" or x[0] == HYWIND}, {"Hywind": "note", "Mehuken": "size", "Nygardsfjellet": "size"})
        # one that is left out was looked at first: a name spelled differently must not take a real wind farm away
        self.assertEqual([x for x in d["plantsLeftOut"] if x[2] == w.NOT_LISTED], [])
        self.assertIn("Hordavind wind farm", [x[0] for x in d["plantsLeftOut"]])

    def test_the_map_of_large_plants(self):
        d = read("data/europe-large-plants-v1.json")
        rows = [dict(zip(d["fields"], r)) for r in d["rows"]]
        ours = [r for r in rows if r["country"] == "NO" and r["group"].startswith("wind")]
        self.assertTrue(ours)
        self.assertEqual([r["name"] for r in ours if not self.listed(r["name"])], [])

    def test_the_total_of_the_country(self):
        gw = read("data/region-power-v1.json")["countries"]["NOR"]["gw"]["wind"]
        self.assertAlmostEqual(gw * 1000 / sum(p["mw"] for p in self.nve), 1, delta=.05)


if __name__ == "__main__":
    unittest.main()
