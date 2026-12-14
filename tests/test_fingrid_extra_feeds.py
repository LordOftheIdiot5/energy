"""E2: four extra Fingrid feeds go to the monthly archive only, behind FINGRID_EXTRA_FEEDS. Offline fixtures."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import nordic_observations as n  # noqa: E402
from fingrid_profile import CORE, EXTRA  # noqa: E402

STAMP = "2026-12-14T01:17:32+00:00"


def get_factory(calls, bad=None, quota=None):
    def get(url, key):
        i = int(url.split("/datasets/")[1].split("/")[0])
        calls.append(i)
        if i == quota:
            raise HTTPError(url, 429, "quota", None, None)
        end = "2026-12-14T01:16:00Z" if i == bad else "2026-12-14T01:15:00Z"
        return {"data": [{"datasetId": i, "startTime": "2026-12-14T01:12:00Z", "endTime": end,
                          "value": -5 if i in (187, 194) else 100 + i}]}
    return get


class ExtraFeedsTests(unittest.TestCase):
    def run_refresh(self, extra, **kw):
        calls = []
        with tempfile.TemporaryDirectory() as d, mock.patch.object(n, "now", return_value=STAMP):
            n.refresh_fingrid(d, "fixture", get=get_factory(calls, **kw), extra=extra, pause=lambda s: None)
            month = json.loads((Path(d) / "observations/fingrid/2026-12.json").read_text(encoding="utf-8"))
            v1 = json.loads((Path(d) / "fingrid-v1.json").read_text(encoding="utf-8"))
        return calls, month, v1

    def feeds(self, doc):
        return sorted({r["datasetId"] for r in doc["rows"]})

    def test_switch_off_is_todays_behaviour(self):
        for extra in (None, "off", ""):
            with mock.patch.dict("os.environ", {"FINGRID_EXTRA_FEEDS": ""}):
                calls, month, v1 = self.run_refresh(extra)
            self.assertEqual(calls, list(CORE))
            self.assertEqual(self.feeds(month), sorted(CORE))
            self.assertEqual(self.feeds(v1), sorted(CORE))

    def test_switch_on_archives_eight_but_public_v1_stays_four(self):
        calls, month, v1 = self.run_refresh("on")
        self.assertEqual(calls, list(CORE) + list(EXTRA))
        self.assertEqual(self.feeds(month), sorted({**CORE, **EXTRA}))
        self.assertEqual(self.feeds(v1), sorted(CORE))
        self.assertEqual(sorted(r["value"] for r in month["rows"] if r["datasetId"] in (187, 194)), [-5, -5])
        self.assertEqual(len({r["revision"] for r in month["rows"]}), 8)

    def test_environment_switch(self):
        with mock.patch.dict("os.environ", {"FINGRID_EXTRA_FEEDS": "on"}):
            calls, month, _ = self.run_refresh(None)
        self.assertEqual(len(calls), 8)
        self.assertEqual(len(month["rows"]), 8)

    def test_core_rows_identical_with_or_without_extras(self):
        _, off, _ = self.run_refresh("off")
        _, on, _ = self.run_refresh("on")
        core = lambda doc: sorted(r["revision"] for r in doc["rows"] if r["datasetId"] in CORE)
        self.assertEqual(core(off), core(on))

    def test_bad_extra_feed_never_blocks_core(self):
        for kw in ({"bad": 183}, {"quota": 188}):
            calls, month, v1 = self.run_refresh("on", **kw)
            self.assertEqual(self.feeds(month), sorted(CORE))
            self.assertEqual(self.feeds(v1), sorted(CORE))


if __name__ == "__main__":
    unittest.main()
