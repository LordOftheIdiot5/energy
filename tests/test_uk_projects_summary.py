import json, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from uk_projects import summary


def doc(rows):
    return {"rows": rows, "release": "r", "published": "p", "source": "s", "license": "l", "attribution": "a", "caveat": "c"}


ALL = [{"status": "Under Construction", "reported_mw": 10.5}, {"status": "Under Construction"},
       {"status": "Operational", "reported_mw": 3}, {"status": "Planning permission granted", "reported_mw": 4},
       {"status": "Appeal Granted", "reported_mw": 1}, {"status": "Planning Application Submitted", "reported_mw": 2},
       {"status": "Abandoned", "reported_mw": 900}]


class Summary(unittest.TestCase):
    def test_counts_and_missing_capacity(self):
        by = {s["label"]: s for s in summary(doc(ALL))["stages"]}
        self.assertEqual(by["Under construction"], {"label": "Under construction", "records": 2, "withCapacity": 1, "reportedMw": 10.5})
        self.assertEqual(by["Approved, not started"]["reportedMw"], 5)
        self.assertNotIn(900, [s["reportedMw"] for s in by.values()])

    def test_renamed_status_fails(self):
        with self.assertRaises(ValueError):
            summary(doc([r for r in ALL if r["status"] != "Operational"]))

    def test_published_register(self):
        d = json.loads((ROOT / "data/uk-repd-projects-v1.json").read_text(encoding="utf-8"))
        out = summary(d)
        self.assertEqual(out["stages"][0]["records"], sum(r["status"] == "Under Construction" for r in d["rows"]))
        self.assertTrue(all(s["withCapacity"] <= s["records"] and s["reportedMw"] > 0 for s in out["stages"]))


if __name__ == "__main__":
    unittest.main()
