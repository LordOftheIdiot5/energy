import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_public_site as B  # noqa: E402


class IntlFuelPublicBuild(unittest.TestCase):
    def test_files_are_allowlisted(self):
        self.assertIn("intl-fuel.js", B.SITE)
        self.assertIn("intl-fuel-v1.json", B.DATA)

    def test_validator(self):
        ok = {"schema": "nordl.intl-fuel.v1",
              "europe": {"source": "European Commission Weekly Oil Bulletin", "items": [{"region": "FR"}]},
              "france": {"source": "French government fuel price feed (prix-carburants)"}}
        B.validate_intl_fuel(ok)
        for bad in ({"schema": "x"}, {**ok, "europe": {"source": "other", "items": [1]}},
                    {**ok, "france": {"source": "unknown"}}):
            with self.assertRaises(ValueError):
                B.validate_intl_fuel(bad)

    def test_committed_file_passes(self):
        p = ROOT / "data" / "intl-fuel-v1.json"
        if p.exists():
            B.validate_intl_fuel(json.loads(p.read_text(encoding="utf-8")))


if __name__ == "__main__":
    unittest.main()
