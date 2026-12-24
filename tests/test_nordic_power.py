"""The Nordic grid file behind "find real power" on the Simulated map: tag reading, what is left out, and the published file."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import nordic_power as np  # noqa: E402

FILE = ROOT / "data/world-map/nordic-power-v1.json"


class Tags(unittest.TestCase):
    def test_every_voltage_highest_first(self):
        self.assertEqual(np.voltages("22000;420000;132000"), [420, 132, 22])
        self.assertEqual(np.voltages("132 kV"), [132])
        self.assertEqual(np.voltages("low"), [])
        self.assertEqual(np.voltages(None), [])

    def test_direct_current_and_railway_supply_are_not_ordinary_grid(self):
        self.assertTrue(np.alternating(None) and np.alternating("50") and np.alternating("50;16.7"))
        self.assertFalse(np.alternating("0") or np.alternating("16.7") or np.alternating("16.67"))

    def test_circuits_from_wires(self):
        self.assertEqual([np.circuits("2", None), np.circuits(None, "6"), np.circuits(None, "4"), np.circuits(None, None), np.circuits("many", "x")], [2, 2, 1, 1, 1])


    def test_circuits_where_masts_carry_several_voltages(self):
        self.assertEqual([np.at_the_top("420000", "2", None), np.at_the_top("132000;132000", None, "6")], [(2, "", True), (2, "", True)], "one voltage: as the map says")
        self.assertEqual([np.at_the_top("420000;132000", "2", None), np.at_the_top("132000;420000;420000", None, "9")], [(1, "132", True), (2, "132", True)], "a voltage for every circuit")
        self.assertEqual([np.at_the_top("420000;132000", "4", None), np.at_the_top("420000;132000;22000", None, "18"), np.at_the_top("132000;66000", None, None)], [(1, "132", False), (1, "132/22", False), (1, "66", False)], "not told which are which")


class Grid(unittest.TestCase):
    def row(self, cls, kv, g, **more):
        return {"class": cls, "voltage": kv, "operator": None, "name": None, "kind": None, "circuits": None, "cables": None, "frequency": None, "g": json.dumps(g), **more}

    @unittest.skipUnless(__import__("importlib").util.find_spec("shapely"), "shapely is only needed to build the file")
    def test_what_is_left_out(self):
        point, line = {"type": "Point", "coordinates": [10, 60]}, {"type": "LineString", "coordinates": [[10, 60], [10.1, 60.1], [10.3, 60.1]]}
        # real tags: Seinäjoki-Tuovila in Finland, the line at Trige in Denmark, Flesaker-Mjøndalen in Norway
        real = [self.row("line", v, {"type": "LineString", "coordinates": [[10, 60 + i], [10.1, 60 + i]]}, cables=c, circuits=n) for i, (v, c, n) in enumerate((("400000;110000", "6", None), ("400000;150000;150000", "9", "3"), ("132000;55000;132000", "8", "3")))]
        _, l, shared = np.grid(real, lambda x, y: True)
        self.assertEqual([x[0:3:2] for x in l], [[132, 2], [400, 1], [400, 1]], "only the circuits at the highest voltage")
        self.assertEqual(shared, [[0, "55", 1], [1, "110", 1], [2, "150", 1]])
        s, l, _ = np.grid([self.row("substation", "132000", point, name="A"), self.row("substation", "22000", point), self.row("substation", "132000", point, kind="industrial"),
                        self.row("substation", "132000", point, kind="traction"), self.row("power_line", "300000", line), self.row("cable", "450000", line), self.row("power_line", "132000", line, frequency="16.7"),
                        self.row("cable", "350000", line)], lambda x, y: True)
        self.assertEqual(s, [[10, 60, "132", "A", "", 0]])
        self.assertEqual(l, [[300, 0, 1, 100000, 600000, 1000, 1000, 2000, 0]])
        self.assertEqual(np.grid([self.row("substation", "132000", point), self.row("power_line", "300000", line)], lambda x, y: False), ([], [], []))


class Unattended(unittest.TestCase):
    def test_the_newest_plant_list_is_found_backwards_over_new_year(self):
        from datetime import date
        self.assertEqual(np.newest_plants(date(2027, 1, 5), lambda url: "2026-09" in url), "2026-09")
        with self.assertRaises(RuntimeError):
            np.newest_plants(date(2027, 1, 5), lambda url: False)

    def test_a_much_smaller_file_is_noticed(self):
        old = {"stations": [0] * 100, "lines": [0] * 100, "plants": [0] * 100}
        self.assertEqual(np.shrunk(old, {**old, "stations": [0] * 95}), [])
        self.assertEqual(np.shrunk(old, {**old, "lines": [0] * 80}), ["lines: 80 left of 100"])


class Published(unittest.TestCase):
    def test_file(self):
        d = json.loads(FILE.read_text(encoding="utf-8"))
        self.assertEqual({a["zone"] for a in d["areas"]}, set(np.ZONES))
        self.assertTrue("ODbL" in d["sources"]["grid"] and "CC BY 4.0" in d["sources"]["plants"] and "MIT" in d["sources"]["areas"])
        self.assertGreater(len(d["stations"]), 3000)
        self.assertGreater(len(d["lines"]), 5000)
        for s in d["stations"]:
            self.assertTrue(3 <= s[0] <= 33 and 54 <= s[1] <= 72 and int(s[2].split("/")[0]) >= 45, s)
        for x in d["lines"]:
            self.assertTrue(45 <= x[0] <= 430 and x[0] not in np.DIRECT and len(x) >= 7 and len(x) % 2 == 1, x[:6])
        self.assertTrue(all(p[3] >= 20 for p in d["plants"]))
        self.assertLess(FILE.stat().st_size, 2_500_000)


if __name__ == "__main__":
    unittest.main()
