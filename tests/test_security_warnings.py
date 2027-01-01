import json, sys, tempfile, unittest
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import security_warnings as s


def notice(number="ICSA-26-351-09", day="2026-12-17", sectors="Energy, Communications", label="WHITE", cves=("CVE-2026-1000",), scores=(7.5,)):
    return {"document": {"title": " Some  product ", "distribution": {"tlp": {"label": label}}, "notes": [{"title": "Critical infrastructure sectors", "text": sectors}],
                         "tracking": {"id": number, "initial_release_date": day + "T07:00:00Z", "current_release_date": day + "T07:00:00Z"}},
            "vulnerabilities": [{"cve": c, "scores": [{"cvss_v3": {"baseScore": n}} for n in scores]} for c in cves]}


class Warnings(unittest.TestCase):
    def test_row(self):
        r = s.row(notice(scores=(7.5, 9.1)), {"CVE-2026-1000"})
        self.assertEqual((r["product"], r["score"], r["used"], r["weaknesses"]), ("Some product", 9.1, ["CVE-2026-1000"], 1))
        self.assertEqual(r["url"], "https://www.cisa.gov/news-events/ics-advisories/icsa-26-351-09")
        self.assertIn("ics-medical-advisories", s.row(notice("ICSMA-26-001-01"), set())["url"])

    def test_left_out(self):
        self.assertIsNone(s.row(notice(sectors="Healthcare"), set()))
        self.assertIsNone(s.row(notice(label="AMBER"), set()))
        self.assertIsNone(s.row(notice(number="../x"), set()))

    def test_missing_score_is_none(self):
        self.assertIsNone(s.row(notice(scores=()), set())["score"])

    def test_a_much_shorter_list_is_noticed(self):
        self.assertTrue(s.much_smaller([0] * 60, [0] * 100))
        self.assertFalse(s.much_smaller([0] * 80, [0] * 100))
        self.assertFalse(s.much_smaller([0] * 80, []))

    def test_build_keeps_a_year_and_counts_broken_files(self):
        with tempfile.TemporaryDirectory() as d:
            for name, text in {"a": json.dumps(notice()), "b": json.dumps(notice("ICSA-25-001-01", "2025-01-01")), "c": "{"}.items():
                Path(d, name).write_text(text, encoding="utf-8")
            rows, broken = s.build(sorted(Path(d).iterdir()), set(), date(2026, 12, 31))
        self.assertEqual(([r["id"] for r in rows], broken), (["ICSA-26-351-09"], 1))


if __name__ == "__main__":
    unittest.main()
