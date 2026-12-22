"""Tests for scripts/region_power.py (operating capacity per country for the region power maps)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import region_power as rp  # noqa: E402

EMBER = {"yearly": {"geographies": [
    {"name": "Viet Nam", "code": "VNM", "type": "Country or economy", "continent": "Asia", "rows": []},
    {"name": "Norway", "code": "NOR", "type": "Country or economy", "continent": "Europe", "rows": []},
    {"name": "Europe", "code": "EUR", "type": "Region", "continent": "", "rows": []}]}}


def row(country, asset, cap, status="operating", lat="60", lon="10", pid="P1", fuel=""):
    return {"country-area1": country, "asset-type": asset, "capacity": cap, "status": status, "Latitude": lat,
            "Longitude": lon, "project-id": pid, "name": pid, "fuel": fuel}


class RegionPowerTest(unittest.TestCase):
    def test_sums_operating_capacity_by_fuel_and_counts_plants(self):
        out = rp.build([row("Norway", "hydropower", "1000", pid="A"), row("Norway", "hydropower", "500", pid="A"),
                        row("Norway", "wind", "300", pid="B", lat="62", lon="6"),
                        row("Norway", "wind", "999", status="construction", pid="C")], EMBER)
        n = out["NOR"]
        self.assertEqual(n["gw"], {"hydro": 1.5, "wind": 0.3})
        self.assertEqual(n["plants"], 2)
        self.assertEqual(n["continent"], "Europe")
        self.assertEqual(n["at"], [10.0, 60.0])  # median of each unit's position

    def test_gem_names_join_ember_names(self):
        out = rp.build([row("Vietnam", "coal", "1200", lat="21", lon="106")], EMBER)
        self.assertIn("VNM", out)
        self.assertEqual(out["VNM"]["name"], "Viet Nam")

    def test_oil_gas_units_split_by_fuel_and_unknown_rows_skipped(self):
        out = rp.build([row("Norway", "oil/gas", "100", fuel="fossil liquids: diesel", pid="O"),
                        row("Norway", "oil/gas", "200", fuel="fossil gas: natural gas", pid="G"),
                        row("Atlantis", "coal", "100"), row("Norway", "coal", "n/a")], EMBER)
        self.assertEqual(out["NOR"]["gw"], {"gas": 0.2, "oil": 0.1})
        self.assertNotIn("Atlantis", str(out))


if __name__ == "__main__":
    unittest.main()
