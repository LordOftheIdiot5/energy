"""Great Britain's index: pounds from Elexon, the ECB rate with its date, never another source, and never among the day-ahead prices."""
import json, sys, unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import gb_index as G
from publication_policy import project_snapshot
NOW = datetime(2026, 12, 27, 12, 10, tzinfo=timezone.utc)
XML = "<Cube time='2026-12-24'><Cube currency='USD' rate='1.17'/><Cube currency='GBP' rate='0.80000'/></Cube>"


def row(hours, price=50.0, **o):
    return {"startTime": (NOW.replace(minute=0) - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ"), "dataProvider": "APXMIDP", "price": price, "volume": 10.0, **o}


def fail(*_):
    raise OSError("no answer")


class Index(unittest.TestCase):
    def test_rows(self):
        got = G.half_hours([row(1, 40), row(2, -5.128), row(3, 0, dataProvider="N2EXMIDP"), row(4, 0, volume=0), row(30), row(-1), row(5, None), row(6, 0)], NOW)
        self.assertEqual([(r["startUtc"][11:16], r["gbpMwh"]) for r in got], [("06:00", 0.0), ("10:00", -5.13), ("11:00", 40.0)])

    def test_rate(self):
        self.assertEqual(G.ecb_rate(XML, date(2026, 12, 27)), {"gbpPerEur": .8, "date": "2026-12-24", "sourceUrl": G.ECB})
        self.assertIsNotNone(G.ecb_rate(XML, date(2026, 12, 31)))
        self.assertIsNone(G.ecb_rate(XML, date(2027, 1, 1)), "8 days old")
        self.assertIsNone(G.ecb_rate("<html>closed</html>", date(2026, 12, 27)))

    def test_collect_and_lost_answers(self):
        asked = []
        m = G.collect(None, lambda u: asked.append(u) or XML, lambda u: asked.append(u) or {"data": [row(1), row(2)]}, NOW)
        self.assertEqual((len(m["halfHours"]), m["ecb"]["date"], m["unit"]), (2, "2026-12-24", "GBP/MWh"))
        self.assertTrue(all(u.startswith((G.ELEXON, G.ECB)) for u in asked)); self.assertEqual(len(asked), 2)
        later = NOW + timedelta(hours=3)
        kept = G.collect(m, fail, fail, later)
        self.assertEqual((kept["halfHours"], kept["retrievedAt"], kept["ecb"]), (m["halfHours"], m["retrievedAt"], m["ecb"]), "what we had, with its own times")
        self.assertIsNone(G.collect(m, fail, fail, NOW + timedelta(days=2)), "yesterday's index is not kept")
        self.assertIsNone(G.collect(m, fail, lambda u: {"data": [{**row(-8 * 24 + 1), "startTime": "2027-01-03T11:00:00Z"}]}, datetime(2027, 1, 3, 12, tzinfo=timezone.utc))["ecb"], "an old rate is dropped, the pounds stay")
        self.assertIsNone(G.collect(None, fail, fail, NOW))

    def test_policy(self):
        m = G.collect(None, lambda u: XML, lambda u: {"data": [row(1), row(2)]}, NOW)
        d = json.loads((ROOT / "data/energy.json").read_text(encoding="utf-8"))
        p = project_snapshot({**d, "marketIndex": {**m, "secret": 1}})
        self.assertEqual(p["marketIndex"], m, "known fields only")
        self.assertEqual(project_snapshot(p)["marketIndex"], m)
        self.assertIn("marketIndex", p["publication"]["sources"]); self.assertNotIn("marketIndex", p["publication"]["unavailable"])
        self.assertNotIn("GB", {r["zone"] for r in p["europe"]})
        for bad in (None, [], {"zone": "GB", "cents": [5], "fx": 1.15}, {**m, "unit": "eurocent/kWh"}, {**m, "source": "other"}, {**m, "marketType": "day_ahead"}, {**m, "halfHours": []}, {**m, "halfHours": m["halfHours"][::-1]}, {**m, "halfHours": [{**m["halfHours"][0], "gbpMwh": "5"}]}, {**m, "retrievedAt": "2026-12-20T00:00:00+00:00"}):
            q = project_snapshot({**d, "marketIndex": bad})
            self.assertIsNone(q["marketIndex"]); self.assertIn("marketIndex", q["publication"]["unavailable"])
        self.assertIsNone(project_snapshot({**d, "marketIndex": {**m, "ecb": {**m["ecb"], "sourceUrl": "https://query1.finance.yahoo.com/"}}})["marketIndex"]["ecb"], "a rate from anywhere else is not published")


if __name__ == "__main__":
    unittest.main()
