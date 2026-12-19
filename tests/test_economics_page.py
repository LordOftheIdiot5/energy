import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_public_site as B  # noqa: E402


class EconomicsPage(unittest.TestCase):
    def test_overview_is_published_and_mounted(self):
        self.assertIn("economics-overview.js", B.SITE)
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="economicsOverview"', html)
        self.assertIn('src="economics-overview.js', html)
        # the calculator stays available, inside Advanced Scenario Analysis
        start = html.index('id="advancedScenario"')
        self.assertLess(start, html.index('id="margins"'))

    def test_page_never_calls_results_profit(self):
        js = (ROOT / "economics-overview.js").read_text(encoding="utf-8")
        self.assertIn("data/economics-v1.json", js)
        self.assertNotIn("profit margin", js.lower())


if __name__ == "__main__":
    unittest.main()
