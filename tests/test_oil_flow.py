import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))
import oil_flow as of

HEAD = "REF_AREA,TIME_PERIOD,ENERGY_PRODUCT,FLOW_BREAKDOWN,UNIT_MEASURE,OBS_VALUE,ASSESSMENT_CODE\n"
PRIMARY = HEAD + "\n".join([
    "JP,2026-08,CRUDEOIL,CLOSTLV,KBBL,264376.64,1",
    "JP,2026-08,CRUDEOIL,CLOSTLV,KBD,x,3",
    "JP,2026-08,CRUDEOIL,REFINOBS,KBD,2345.4381,1",
    "JP,2026-08,CRUDEOIL,INDPROD,KBD,0.0000,1",
    "CN,2026-08,CRUDEOIL,CLOSTLV,KBBL,-,3",
    "CN,2026-08,CRUDEOIL,REFINOBS,KBD,13247.07,3",
    "IN,2026-08,CRUDEOIL,REFINOBS,KBD,-,3",
]) + "\n"
SECONDARY = HEAD + "\n".join([
    "JP,2026-08,TOTPRODS,CLOSTLV,KBBL,60000,1",
    "JP,2026-08,TOTPRODS,TOTDEMO,KBD,3000,1",
    "CN,2026-08,TOTPRODS,TOTDEMO,KBD,13288.6,3",
]) + "\n"
NOW = datetime(2026, 12, 20, tzinfo=timezone.utc)


def fake_fetch(url):
    if url.endswith("primaryyear2026.csv"):
        return PRIMARY.encode()
    if url.endswith("secondaryyear2026.csv"):
        return SECONDARY.encode()
    if url.endswith("/2025.csv"):
        return HEAD.encode()
    raise of.SourceError("HTTPError: 404")


class JodiTests(unittest.TestCase):
    def setUp(self):
        self.doc = of.collect_jodi(fetch=fake_fetch, now=NOW)
        self.by = {c["area"]: c for c in self.doc["countries"]}

    def test_missing_and_confidential_are_null_not_zero(self):
        self.assertNotIn("crude_stocks_kbbl", self.by["CN"]["latest"])
        self.assertEqual(self.by["CN"]["series"].get("crude_stocks_kbbl"), None)
        self.assertNotIn("IN", self.by)  # every value missing -> country left out

    def test_true_zero_kept(self):
        self.assertEqual(self.by["JP"]["latest"]["crude_production_kbd"]["value"], 0.0)

    def test_days_of_cover_same_month_only(self):
        self.assertEqual(self.by["JP"]["days_of_cover"], {"period": "2026-08", "days": round((264376.64 + 60000) / 3000, 1)})
        self.assertIsNone(self.by["CN"]["days_of_cover"])

    def test_quality_code_kept(self):
        self.assertEqual(self.by["CN"]["latest"]["refinery_intake_kbd"]["quality"], "3")

    def test_validates(self):
        of.validate(of.document(self.doc, None, now=NOW))

    def test_bad_columns_rejected(self):
        with self.assertRaises(of.SourceError):
            of.parse_jodi("primary", "A,B\n1,2\n", {})

    def test_missing_new_year_file_tolerated(self):
        def fetch(url):
            if "year2026" in url:
                raise of.SourceError("HTTPError: 404")
            return PRIMARY.replace("2026-08", "2025-08").encode() if "primary" in url else SECONDARY.replace("2026-08", "2025-08").encode()
        doc = of.collect_jodi(fetch=fetch, now=NOW)
        self.assertTrue(any(f["status"].startswith("unavailable") for f in doc["files"]))


class EiaTests(unittest.TestCase):
    def test_parse_and_errors_hide_url(self):
        calls = []

        def fetch(url):
            calls.append(url)
            if "WCSSTUS1" in url:
                return json.dumps({"response": {"data": [
                    {"period": "2026-12-12", "series": "WCSSTUS1", "value": "411000"},
                    {"period": "2026-12-05", "series": "WCSSTUS1", "value": "410500"},
                    {"period": "2026-11-28", "series": "WCSSTUS1", "value": None}]}}).encode()
            raise of.SourceError("HTTPError: 403")

        out = of.collect_eia("SECRETKEY", fetch=fetch, now=NOW)
        self.assertEqual(out["series"]["WCSSTUS1"]["points"], [["2026-12-05", 410500.0], ["2026-12-12", 411000.0]])
        self.assertEqual(len(out["errors"]), len(of.EIA_SERIES) - 1)
        self.assertNotIn("SECRETKEY", json.dumps(out))

    def test_retains_previous_series(self):
        new = {"series": {}, "errors": {"WCSSTUS1": "x"}}
        prev = {"us_weekly": {"series": {"WCSSTUS1": {"label": "a", "unit": "b", "points": [["2026-12-05", 1.0]]}}}}
        merged = of.merge_previous(new, prev, "us_weekly")
        self.assertTrue(merged["series"]["WCSSTUS1"]["retained"])


class StageTests(unittest.TestCase):
    def test_placeholder_when_missing(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "out" / "oil-flow-v1.json"
            of.stage(Path(d), out)
            self.assertEqual(json.loads(out.read_text())["status"], "awaiting_first_publication")

    def test_committed_file_is_valid(self):
        path = Path(__file__).parent.parent / "data" / "oil-flow-v1.json"
        doc = json.loads(path.read_text(encoding="utf-8"))
        if doc.get("status") != "awaiting_first_publication":
            of.validate(doc)


if __name__ == "__main__":
    unittest.main()
