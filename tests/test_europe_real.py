"""Real things in more of Europe (scripts/europe_real.py): what is kept, how the shares are worked out, and the files the page reads."""
import gzip
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import europe_real as e  # noqa: E402

FOLDER = ROOT / "data/world-map"


def read(name):
    return json.loads((FOLDER / name).read_text(encoding="utf-8"))


class Rules(unittest.TestCase):
    def test_direct_current_and_railway_supply_are_left_out(self):
        self.assertTrue(all(e.ordinary(kv, "Operator") for kv in ([110], [220], [225], [330], [380, 110], [400])))
        self.assertFalse(any(e.ordinary([kv], None) for kv in (250, 300, 320, 450, 525, 600)))
        self.assertFalse(e.ordinary([110], "DB Energie GmbH") or e.ordinary([], None))

    @unittest.skipUnless(__import__("importlib").util.find_spec("shapely"), "shapely is only needed to build the files")
    def test_shared_masts_keep_their_number_in_each_country(self):
        class Land:
            at = staticmethod(lambda x, y: ("EST" if y < 59 else "LVA", 0))
        row = lambda y, v, n: {"class": "line", "voltage": v, "circuits": n, "cables": None, "operator": None, "name": None, "kind": None, "frequency": None, "g": json.dumps({"type": "LineString", "coordinates": [[25, y], [25.1, y]]})}  # noqa: E731
        got = e.grid_of([row(58, "110000", "2"), row(58.5, "330000;110000", "2"), row(60, "330000;110000", "4")], Land, {"stations": [], "lines": []})
        self.assertEqual([[x[0:3:2] for x in got["EST"][1]], got["EST"][2]], [[[110, 2], [330, 1]], [[1, "110", 1]]])
        self.assertEqual([[x[0:3:2] for x in got["LVA"][1]], got["LVA"][2]], [[[330, 1]], [[0, "110", 0]]])

    def test_the_newest_year_without_the_sums(self):
        row = lambda y, s, total, gw: {"ISO 3 code": "EST", "Year": y, "Electricity source": s, "Is aggregated source": total, "Capacity (GW)": gw}  # noqa: E731
        got = e.installed([row("2024", "Solar", "False", "9"), row("2025", "Solar", "False", "1"), row("2025", "Wind", "False", "0.5"), row("2025", "Clean", "True", "7"), row("2026", "Solar", "False", "")], {"EST"})
        self.assertEqual(got, {"EST": (2025, {"Solar": 1000, "Wind": 500})})

    def test_shares(self):
        plants = [[0, 0, "solar", 100, "", 0], [0, 0, "wind", 100, "", 0], [0, 0, "gas", 300, "", 0]]
        self.assertEqual(e.share(plants, (2025, {"Solar": 1000, "Wind": 200, "Gas": 300})), {"year": 2025, "all": 33, "missing": [["solar", 10], ["wind", 50]]}, "the largest gap first")
        self.assertEqual(e.share(plants, (2025, {"Wind": 50})), {"year": 2025, "all": 100, "missing": []}, "never over 100")
        self.assertIsNone(e.share(plants, (2025, {}))["all"], "nothing known is not zero")
        self.assertEqual(e.share(plants, (2025, {"Gas": 200, "Other fossil": 400, "Coal": 400, "Nuclear": 5}))["missing"], [["coal", 0], ["gas", 50]], "a kind that is not here at all is named, a tiny one is not")
        # too much gas here does not hide that the coal is missing, and pumped storage is on neither side
        self.assertEqual(e.share([*plants, [0, 0, "hydro", 900, "Pumped", 0], [0, 0, "hydro", 10, "River", 0]], (2025, {"Gas": 100, "Coal": 80, "Hydro": 20}), {"Pumped"}), {"year": 2025, "all": 55, "missing": [["coal", 0], ["hydro", 50]]})

    def test_large_plants_the_source_does_not_have(self):
        self.assertRegex(e.gone("EST", [[0, 0, "wind", 39, "Narva wind farm", 0]]), "oil shale power plants near Narva")
        self.assertEqual(e.gone("EST", [[0, 0, "gas", 270, "Auvere power station", 0]]), "", "not said any more when one of them is there")
        self.assertEqual(e.gone("LVA", []), "")


class Files(unittest.TestCase):
    def test_the_list(self):
        raw = (FOLDER / "real-countries-v1.json").read_bytes()
        d = json.loads(raw)
        self.assertLess(len(gzip.compress(raw)), 18000, "small: it is read in the Nordic countries too")
        self.assertEqual([c["code"] for c in d["countries"] if c.get("nordic")], ["NO", "SE", "FI", "DK"])
        self.assertEqual([c["code"] for c in d["countries"] if not c.get("nordic")], [two for two, _ in e.COUNTRIES.values()])
        for c in d["countries"]:
            self.assertTrue(c["rings"] and all(len(r) > 3 for r in c["rings"]), c["name"])
            if not c.get("nordic"):
                self.assertTrue((FOLDER / c["file"]).exists() and 0 < c["share"]["all"] <= 100 and c["share"]["year"] >= 2024, c["name"])
                self.assertEqual(c.get("gone", ""), e.gone(next(k for k, v in e.COUNTRIES.items() if v[0] == c["code"]), json.loads((FOLDER / c["file"]).read_text(encoding="utf-8"))["plants"]), c["name"])

    def test_every_country(self):
        north = read("nordic-power-v1.json")
        there = {tuple(s[:2]) for s in north["stations"]}
        for two, name in e.COUNTRIES.values():
            d = read(f"real-{two.lower()}-v1.json")
            self.assertEqual((d["schemaVersion"], d["country"], d["name"]), (1, two, name))
            self.assertIn("OpenStreetMap contributors (ODbL)", d["sources"]["grid"])
            self.assertRegex(d["sources"]["plants"], r"^Global Energy Monitor, .*[(]20[0-9-]{5}[)], CC BY 4[.]0$")
            for k, n in e.LEAST.items():
                self.assertGreaterEqual(len(d[k]), n, name)
            for s in d["stations"]:
                kv = [int(v) for v in s[2].split("/")]
                self.assertTrue(e.ordinary(kv, s[4]) and kv[0] >= 45 and tuple(s[:2]) not in there, s)
            for x in d["lines"]:
                self.assertTrue(e.ordinary([x[0]], None) and 45 <= x[0] and x[1] in (0, 1) and x[2] >= 1 and len(x) >= 7 and len(x) % 2, x[:6])
            self.assertGreaterEqual(len(d["shared"]), 5, name)
            for i, others, known in d["shared"]:      # a lower voltage on the same masts, and one circuit where the map does not say how many
                self.assertTrue(int(others.split("/")[0]) < d["lines"][i][0] and (known or d["lines"][i][2] == 1), (name, i))
            for lon, lat, kind, mw, title, flags in d["plants"]:
                self.assertTrue(e.BOX[0] < lon < e.BOX[2] and e.BOX[1] < lat < e.BOX[3] and mw >= 20 and title and flags in (0, 1, 2, 3), title)


if __name__ == "__main__":
    unittest.main()
