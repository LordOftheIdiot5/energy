import json, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; sys.path.insert(0, str(ROOT / "scripts"))
from closed_us_plants import EIA, NAME, WRI, closed, without
read = lambda n: json.loads((ROOT / "data" / n).read_text(encoding="utf-8"))


class ClosedPlants(unittest.TestCase):
    def test_list_belongs_to_the_files(self):
        wri, eia, listed = read(WRI), read(EIA), read(NAME)
        self.assertEqual(closed(wri, eia), listed, "run python scripts/closed_us_plants.py")
        drawn = without(wri, listed); names = {r["name"] for r in drawn["rows"]}
        self.assertEqual(len(drawn["rows"]) + len(listed["rows"]), len(wri["rows"]))
        self.assertNotIn("Homer City Generating Station", names); self.assertIn("Homer City Generating Station", {r["name"] for r in wri["rows"]})
        with self.assertRaises(ValueError): without({**wri, "source_sha256": "other"}, listed)

    def test_rule(self):
        unit = lambda plant, inventory, date=None: {"plant_id": plant, "inventory": inventory, "date": date}
        plant = lambda i, country="USA": {"id": i, "country": country, "capacity_mw": 10.0}
        wri = {"source_sha256": "w", "rows": [plant("USA0000007"), plant("USA0000008"), plant("USA0000009"), plant("USA0000010"), plant("WRI0000007"), plant("USA0000007x"), plant("GBR0000007", "GBR")]}
        eia = {"source": "s", "attribution": "a", "release": "2026-09", "source_sha256": "e", "rows": [unit("7", "retired", "2022-01"), unit("7", "retired", "2023-05"), unit("8", "retired", "2022-01"), unit("8", "operating"), unit("9", "planned"), unit("10", "canceled_postponed")]}
        doc = closed(wri, eia)
        self.assertEqual(doc["rows"], [["USA0000007", "2023-05"]], "every unit closed; one that runs keeps the plant; a plan or no number says nothing")
        self.assertEqual((doc["matched"], doc["capacity_mw"]), (4, 10.0))


if __name__ == "__main__":
    unittest.main()
