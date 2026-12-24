"""Norway's small hydro plants (scripts/norway_small_hydro.py): what is kept, what is left out, and the file the page reads."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import norway_small_hydro as n  # noqa: E402


def plant(nr, name, mw, kind="Kraftverk", gwh=None):
    return {"id": nr, "name": name, "capacity_mw": mw, "type": kind, "annual_generation_gwh_1991_2020": gwh}


def at(nr, lon, lat, mw=1):
    return {"nr": nr, "lon": lon, "lat": lat, "mw": mw}


class Build(unittest.TestCase):
    def test_kept_and_left_out(self):
        reg = [plant(1, "Small", 5, gwh=20.126), plant(7, "No year", 5), plant(2, "Large", 20), plant(3, "Pump", 3, "Pumpe"), plant(4, "Tiny", .09), plant(5, "Nowhere", 2), plant(6, "No size", None)]
        d = n.build([at(7, 15, 60), at(1, 10, 60), at(1, 10.5, 60.5, 4), at(2, 11, 60), at(3, 12, 60), at(4, 13, 60), at(6, 14, 60)], reg, [])
        self.assertEqual(d["plants"], [[10.5, 60.5, 5, "Small", 20.13], [15, 60, 5, "No year", None]], "at its largest power station; no year is not zero")
        self.assertEqual(d["leftOut"], {"pumps": 1, "tooSmall": 1, "noPlace": 1, "maybeCounted": []})

    def test_a_unit_that_a_large_plant_may_hold_already(self):
        reg = [plant(1, "Foss", 90), plant(2, "Foss mini", 6), plant(3, "Neighbour", 2), plant(4, "Far", 6)]
        places = [at(1, 10, 60), at(2, 10.01, 60), at(3, 10.01, 60), at(4, 11, 60)]
        d = n.build(places, reg, [[10, 60, "hydro", 96, "Foss hydroelectric plant"]])
        self.assertEqual(d["leftOut"]["maybeCounted"], [[2, "Foss mini"]])
        self.assertEqual([p[3] for p in d["plants"]], ["Neighbour", "Far"])
        d = n.build(places, reg, [[10, 60, "hydro", 90, "Foss hydroelectric plant"]])
        self.assertEqual(len(d["plants"]), 3, "the large plant is no larger than in the register")


class File(unittest.TestCase):
    def test_the_file_of_the_page(self):
        raw = n.OUT.read_bytes()
        d = json.loads(raw)
        self.assertEqual(d["schemaVersion"], 1)
        self.assertRegex(d["source"], r"^NVE, .*[(]20[0-9-]{8}[)], NLOD 1[.]0$")
        self.assertLess(len(raw), 80000, "small enough to fetch on a press")
        self.assertGreater(len(d["plants"]), 1100)
        for lon, lat, mw, name, gwh in d["plants"]:
            self.assertTrue(gwh is None or 0 < gwh <= mw * 8.784 * 1.02, f"{name}: more than full power all year")
            self.assertTrue(4 < lon < 32 and 57 < lat < 72 and .1 <= mw <= 20 and name, name)
        self.assertEqual(len({(p[0], p[1], p[3]) for p in d["plants"]}), len(d["plants"]), "no plant twice")


if __name__ == "__main__":
    unittest.main()
