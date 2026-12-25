"""Page wiring that broke before: shared fuel pages, project figures and gas storage countries."""
import re, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))


def text(name):
    return (ROOT / name).read_text(encoding="utf-8")


class Pages(unittest.TestCase):
    def test_each_commodity_link_opens_its_own_panel(self):
        portal = text("index.html")   # the list of sections per address
        for key in ("fuels", "pump", "market"):
            self.assertIn(f"{key}:['{key}']", portal)
        # The spot price chart sits in the fuels panel, so it must load when that panel opens.
        self.assertIn("when(['fuels']", text("market-reference.js"))

    def test_every_collected_gas_country_has_a_place_on_the_map(self):
        from fetch import GAS_AREAS
        places = set(re.findall("([A-Z]{2}):\\[", text("infrastructure.js").split("const gasLoc=")[1].split("};")[0]))
        codes = [code.upper() for param, code, _ in GAS_AREAS if param == "country"]
        self.assertEqual(len(codes), len(set(codes)))
        self.assertLessEqual(set(codes), places)

    def test_project_tiles_are_filled_by_published_files(self):
        self.assertIn('id="ukProjectKpis"', text("index.html"))
        self.assertIn("uk-projects-summary-v1.json", text("infrastructure.js"))
        self.assertIn("uk-projects-summary-v1.json", text("scripts/build_public_site.py"))


if __name__ == "__main__":
    unittest.main()
