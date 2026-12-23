"""World infrastructure map: voltage parsing, zoom rules and the plant grouping."""
import csv
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import world_grid_extract as g  # noqa: E402
import gem_power_plants as gem  # noqa: E402
import world_water_network as net  # noqa: E402


class Voltage(unittest.TestCase):
    def test_osm_voltage_tags(self):
        self.assertEqual(g.kv_of("400000"), 400)
        self.assertEqual(g.kv_of("400000;220000"), 400)
        self.assertEqual(g.kv_of("132 kV"), 132)
        self.assertEqual(g.kv_of("515000"), 515)
        self.assertEqual(g.kv_of("20000/400"), 20)
        self.assertIsNone(g.kv_of("medium"))
        self.assertIsNone(g.kv_of(None))
        self.assertIsNone(g.kv_of("9999999"))

    def test_bands_and_zooms(self):
        self.assertEqual(g.band(765), "500+")
        self.assertEqual(g.band(400), "300-499")
        self.assertEqual(g.band(132), "100-199")
        self.assertEqual(g.band(None), "unknown")
        self.assertEqual(g.line_minzoom(400, "power_line"), 0)
        self.assertEqual(g.line_minzoom(132, "power_line"), 5)
        self.assertEqual(g.line_minzoom(None, "cable"), 8)
        self.assertLess(g.station_minzoom(380), g.station_minzoom(66))


class WaterNetwork(unittest.TestCase):
    def test_use_comes_from_tags_only(self):
        self.assertEqual(net.use_of("Va", "yes", None, None, None), "ship")
        self.assertEqual(net.use_of(None, None, "yes", None, None), "ship")
        self.assertEqual(net.use_of("0", "yes", None, None, None), "boat")
        self.assertEqual(net.use_of(None, "no", None, "irrigation", None), "irrigation")
        self.assertIsNone(net.use_of(None, "no", None, None, None))

    def test_long_and_ship_canals_come_first(self):
        z = net.canal_minzoom
        self.assertEqual([z(None, 700), z("ship", None), z(None, 50), z("boat", 1), z(None, 2), z(None, None)], [1, 3, 3, 5, 7, 8])

    def test_metres(self):
        self.assertEqual([net.metres(t) for t in ("22", "22.5 m", "70 ft", "0", "wide", None)], [22, 22.5, None, None, None, None])

    def test_towers_thin_out_per_zoom_but_none_is_lost(self):
        t = net.Thin()
        z = [t.minzoom(5 + i * .0001, 52) for i in range(50)]
        self.assertEqual((z[0], z[-1]), (0, net.ALL_TOWERS_ZOOM))      # the first stands for its neighbours
        self.assertTrue(all(0 <= v <= net.ALL_TOWERS_ZOOM for v in z))
        self.assertEqual(t.minzoom(-70, -33), 0)                         # far away: its own dot at once


ROWS = [
    {"project-id": "P1", "unit-id": "U1", "name": "Alpha", "country-area1": "Norway", "asset-type": "hydropower", "capacity": "300",
     "status": "operating", "start-year": "1970", "Latitude": "60.1", "Longitude": "7.2", "location-accuracy": "exact", "url": "https://www.gem.wiki/Alpha"},
    {"project-id": "P1", "unit-id": "U2", "name": "Alpha", "country-area1": "Norway", "asset-type": "hydropower", "capacity": "200",
     "status": "construction", "start-year": "2027", "Latitude": "60.1", "Longitude": "7.2", "location-accuracy": "exact", "url": ""},
    {"project-id": "P2", "unit-id": "U3", "name": "Beta", "country-area1": "Chile", "asset-type": "utility-scale solar", "capacity": "50",
     "status": "pre-construction", "start-year": "", "Latitude": "-23.5", "Longitude": "-70.1", "location-accuracy": "approximate", "url": ""},
    {"project-id": "P3", "unit-id": "U4", "name": "Nowhere", "country-area1": "X", "asset-type": "wind", "capacity": "5",
     "status": "operating", "Latitude": "", "Longitude": "", "url": ""},
]


class Plants(unittest.TestCase):
    def test_units_group_into_plants(self):
        ps = {p["id"]: p for p in gem.plants(ROWS)}
        self.assertEqual(set(ps), {"P1", "P2"})          # no coordinates, no plant
        a = ps["P1"]
        self.assertEqual((a["mw"], a["mw_operating"], a["units"], a["status"], a["type"], a["start"]), (300.0, 300.0, 2, "operating", "hydro", 1970))
        self.assertEqual(a["mw_construction"], 200.0)    # the part being built is kept apart
        self.assertEqual(ps["P2"]["status"], "planned")
        self.assertEqual(ps["P2"]["type"], "solar")

    def test_a_large_plan_does_not_hide_a_running_plant(self):
        unit = lambda cap, status: {**ROWS[0], "project-id": "B", "asset-type": "nuclear", "capacity": cap, "status": status}
        plant = lambda *u: gem.plants([unit(*x) for x in u])[0]
        b = plant(("485", "operating"), ("3330", "announced"))
        self.assertEqual((b["status"], b["mw"], b["mw_operating"], b["mw_planned"]), ("operating", 485.0, 485.0, 3330.0))
        self.assertEqual(plant(("10", "construction"), ("900", "announced"))["status"], "construction")
        r = plant(("441", "retired"), ("5", "cancelled"))
        self.assertEqual((r["status"], r["mw"], r["mw_operating"], r["mw_cancelled"]), ("retired", 441.0, 0.0, 5.0))
        self.assertEqual(plant(("", "operating"), ("900", "announced"))["status"], "operating")   # capacity not reported, still running

    def test_closed_units_do_not_decide_the_type(self):
        def unit(kind, cap, status, tech="", fuel="", owner=""):
            return {**ROWS[0], "project-id": "D", "asset-type": kind, "capacity": cap, "status": status, "tech-type": tech, "fuel": fuel, "owner": owner}
        d = gem.plants([unit("oil/gas", "1800", "cancelled", "combined cycle", "gas", "Old"), unit("coal", "4000", "retired", "steam", "coal", "Old"),
                        unit("bioenergy", "600", "operating", "", "wood", "Small"), unit("bioenergy", "645", "operating", "boiler", "pellets", "Now")])[0]
        self.assertEqual((d["type"], d["tech"], d["fuel"], d["owner"], d["mw"], d["mw_retired"]), ("bioenergy", "boiler", "pellets", "Now", 1245.0, 4000.0))
        self.assertEqual(gem.plants([unit("coal", "", "operating"), unit("oil/gas", "900", "announced")])[0]["type"], "coal")   # running, capacity not reported

    def test_outputs(self):
        with tempfile.TemporaryDirectory() as d:
            idx = gem.write(gem.plants(ROWS), Path(d), "2026-09")
            lines = [json.loads(l) for l in open(Path(d) / "plants.geojsonl", encoding="utf-8")]
            search = json.loads((Path(d) / "search-v1.json").read_text(encoding="utf-8"))
        self.assertEqual(idx["plants"], 2)
        self.assertIn("CC BY 4.0", idx["attribution"])
        self.assertEqual(lines[0]["tippecanoe"]["minzoom"], 2)   # 300 MW running
        self.assertEqual(lines[0]["geometry"]["coordinates"], [7.2, 60.1])
        self.assertEqual(search["fields"][:2], ["id", "name"])


if __name__ == "__main__":
    unittest.main()
