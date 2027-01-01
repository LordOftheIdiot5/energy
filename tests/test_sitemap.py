"""Search engines: every page says its one fixed address, and the sitemap has the pages that may be found."""
import re
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from build_plant_pages import BASE, pages
from build_public_site import SITE

OLD = {"power-map.html", "solar-wind.html", "grid-supply.html"}     # these only lead to the pages that took over
HIDDEN = {"us-grid.html", "transformers.html"}                      # marked noindex
PUBLIC = sorted(f for f in SITE if f.endswith(".html") and "/" not in f)


class Sitemap(unittest.TestCase):
    def head(self, name):
        return (ROOT / name).read_text(encoding="utf-8").split("</head", 1)[0]

    def test_every_page_has_one_address(self):
        for name in PUBLIC:
            want = BASE + "/" + {"index.html": "", "power-map.html": "energy-map.html"}.get(name, name)
            self.assertEqual(re.findall('<link rel="canonical" href="([^"]*)"', self.head(name)), [want], name)

    def test_the_pages_that_may_be_found(self):
        found = {u.rsplit("/", 1)[1] or "index.html" for u in pages(ROOT)}
        self.assertEqual(found & set(PUBLIC), set(PUBLIC) - OLD - HIDDEN)
        self.assertGreater(len(found), 25)

    def test_what_stays_out(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            link = '<head><link rel="canonical" href="https://energy.nordl.dev/%s">%s</head>'
            (root / "index.html").write_text(link % ("", ""))
            (root / "good.html").write_text(link % ("good.html", ""))
            (root / "moved.html").write_text(link % ("good.html", ""))
            (root / "hidden.html").write_text(link % ("hidden.html", '<meta name="robots" content="noindex">'))
            (root / "odd.html").write_bytes(b"\xff\xfe no head")
            self.assertEqual(pages(root), ["https://energy.nordl.dev/good.html", "https://energy.nordl.dev/"])


if __name__ == "__main__":
    unittest.main()
