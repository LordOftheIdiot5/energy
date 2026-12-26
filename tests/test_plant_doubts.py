"""Plants that we show but could not confirm: what is said about them, and that the published files say it."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import plant_doubts as d  # noqa: E402


class Doubts(unittest.TestCase):
    def test_the_owners_size_goes_in_and_both_are_named(self):
        rows = [[0, 0, "gas", 201.0, "Stallbacka power station"], [0, 0, "wind", 105.0, "Klukowo/Samborsko wind farm", 1], [0, 0, "gas", 50.0, "Other"]]
        notes = d.said(rows)
        self.assertEqual([r[3] for r in rows], [140.0, 105.0, 50.0], "a doubt changes no number")
        self.assertEqual([n[1] for n in notes], ["doubt", "size"])
        self.assertRegex(notes[1][2], r"^140 MW is the owner's figure.*Global Energy Monitor has 201 MW")
        self.assertEqual(d.said([[0, 0, "gas", 140.0, "Stallbacka power station"]]), [], "nothing to say when the two agree")

    def test_a_wrong_place_is_put_right_and_said(self):
        rows = [[19.3903, 51.62506, "coal", 474.0, "Patnow power station", 1], [7.682, 54.444, "wind", 332.0, "Nordsee One wind farm", 2]]
        notes = d.said(rows)
        self.assertEqual([r[:2] + r[5:] for r in rows], [[18.2392, 52.3033, 0], [6.8247, 53.9787, 2]])
        self.assertTrue(all("OpenStreetMap" in n[2] and "https:" in n[3] for n in notes))
        for name, land in (("Patnow power station", "pl"), ("Nordsee One wind farm", "de")):
            f = json.loads((ROOT / f"data/world-map/real-{land}-v1.json").read_text(encoding="utf-8"))
            self.assertEqual([p[:2] for p in f["plants"] if p[4] == name], [list(d.PLACE[name][:2])])

    def test_the_published_files_say_it(self):
        want = {"nordic-power": {"Stallbacka power station", "Anjalankoski Mill power station"}, "real-de": {"Uckermark wind farm"}, "real-pl": {"Klukowo/Samborsko wind farm"}}
        for name, plants in want.items():
            f = json.loads((ROOT / f"data/world-map/{name}-v1.json").read_text(encoding="utf-8"))
            self.assertLessEqual(plants, {n[0] for n in f["plantNotes"]}, name)
            self.assertLessEqual({n[0] for n in f["plantNotes"]}, {p[4] for p in f["plants"]}, "only about plants that are shown")
            if name == "nordic-power":
                self.assertEqual([p[3] for p in f["plants"] if p[4] == "Stallbacka power station"], [140.0])


if __name__ == "__main__":
    unittest.main()
