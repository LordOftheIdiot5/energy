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

    def test_daily_prices(self):
        def fetch(url):
            self.assertIn("frequency=daily", url)
            sid = "RBRTE" if "RBRTE" in url else "RWTC"
            return json.dumps({"response": {"data": [
                {"period": "2026-12-15", "series": sid, "value": 88.1},
                {"period": "2026-12-14", "series": sid, "value": "bad"}]}}).encode()
        out = of.collect_prices("K", fetch=fetch, now=NOW)
        self.assertEqual(out["series"]["RBRTE"]["points"], [["2026-12-15", 88.1]])
        self.assertEqual(out["errors"], {})
        of.validate(of.document(None, None, now=NOW, prices=out))

    def test_retains_previous_series(self):
        new = {"series": {}, "errors": {"WCSSTUS1": "x"}}
        prev = {"us_weekly": {"series": {"WCSSTUS1": {"label": "a", "unit": "b", "points": [["2026-12-05", 1.0]]}}}}
        merged = of.merge_previous(new, prev, "us_weekly")
        self.assertTrue(merged["series"]["WCSSTUS1"]["retained"])


class PortWatchTests(unittest.TestCase):
    def fetch(self, url):
        import urllib.parse as up
        q = dict(up.parse_qsl(up.urlsplit(url).query))
        if "PortWatch_chokepoints_database" in url:
            feats, more = [{"portid": "chokepoint6", "portname": "Strait of Hormuz", "lat": 26.29685349, "lon": 56.85984844},
                           {"portid": "chokepoint1", "portname": "Suez Canal", "lat": 999, "lon": 32.4}], False
        elif "PortWatch_ports_database" in url:
            feats, more = [{"portid": "port570", "portname": "Yanbu (King Fahd Port)", "lat": 23.95087468, "lon": 38.27170365}], False
        elif "Daily_Chokepoints_Data" in url:
            pages = {"0": ([{"date": "2026-12-12", "portname": "Strait of Hormuz", "n_tanker": 1, "capacity_tanker": 46684, "n_total": 2},
                            {"date": "2026-12-11", "portname": "Strait of Hormuz", "n_tanker": None, "capacity_tanker": 0, "n_total": 1}], True),
                     "2": ([{"date": "2026-12-12", "portname": "Suez Canal", "n_tanker": 11, "capacity_tanker": 566528, "n_total": 37},
                            {"date": "2026-12-12", "portname": "Unknown Strait", "n_tanker": 3, "capacity_tanker": 1, "n_total": 3}], False)}
            feats, more = pages[q["resultOffset"]]
        else:
            feats, more = [{"date": "2026-12-11", "portid": "port570", "portname": "Yanbu (King Fahd Port)", "country": "Saudi Arabia",
                            "portcalls_tanker": 0, "export_tanker": 0},
                           {"date": "2026-12-11", "portid": "port999", "portname": "Other", "country": "X", "portcalls_tanker": 4, "export_tanker": 9}], False
        return json.dumps({"features": [{"attributes": a} for a in feats], "exceededTransferLimit": more}).encode()

    def test_collect_pages_and_filters(self):
        pw = of.collect_portwatch(fetch=self.fetch, now=NOW)
        by = {c["name"]: c["days"] for c in pw["chokepoints"]}
        self.assertEqual(by["Strait of Hormuz"], [["2026-12-11", None, 0, 1], ["2026-12-12", 1, 46684, 2]])
        self.assertIn("Suez Canal", by)
        self.assertNotIn("Unknown Strait", by)
        self.assertEqual([p["id"] for p in pw["ports"]], ["port570"])
        self.assertEqual(pw["ports"][0]["days"], [["2026-12-11", 0, 0]])  # true zero kept
        self.assertEqual(pw["latest"], "2026-12-12")
        pos = {c["name"]: c.get("position") for c in pw["chokepoints"]}
        self.assertEqual(pos, {"Strait of Hormuz": [26.2969, 56.8598], "Suez Canal": None})  # out-of-range latitude dropped
        self.assertEqual(pw["ports"][0]["position"], [23.9509, 38.2717])
        of.validate(of.document(None, None, now=NOW, portwatch=pw))

    def test_positions_optional(self):
        def fetch(url):
            if "_database" in url:
                return b'{"error": {"code": 500}}'
            return self.fetch(url)
        pw = of.collect_portwatch(fetch=fetch, now=NOW)
        self.assertTrue(all("position" not in c for c in pw["chokepoints"]))

    def test_error_payload_raises(self):
        with self.assertRaises(of.SourceError):
            of.collect_portwatch(fetch=lambda url: b'{"error": {"code": 400}}', now=NOW)


class StageTests(unittest.TestCase):
    def test_placeholder_when_missing(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "out" / "oil-flow-v1.json"
            of.stage(Path(d), out)
            self.assertEqual(json.loads(out.read_text())["status"], "awaiting_first_publication")

    def test_summary_written_beside_full_file(self):
        path = Path(__file__).parent.parent / "data" / "oil-flow-v1.json"
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "data" / "oil-flow-v1.json"
            of.stage(path.parent, out)
            side = json.loads((out.parent / "oil-summary-v1.json").read_text())
            self.assertEqual(side["schemaVersion"], 1)
            self.assertLess(len(json.dumps(side)), 20000)
            if "jodi" in json.loads(path.read_text(encoding="utf-8")):
                cover = side["countries"]["days_of_cover"]
                self.assertTrue(all(c["period"] >= "2000-01" for c in cover))

    def test_summary_values(self):
        doc = {"generated": "x", "prices": {"series": {"RBRTE": {"points": [["2025-12-15", 70.0], ["2026-12-15", 88.0]]}}},
               "portwatch": {"chokepoints": [{"name": "Strait of Hormuz", "days": [[f"2026-12-{d:02d}", 2, 0, 3] for d in range(1, 14)]}],
                             "ports": [{"name": "Fujairah", "group": "Bypass outlet", "days": [[f"2026-12-{d:02d}", 1, 100] for d in range(1, 12)]}]}}
        s = of.summary(doc)
        self.assertEqual(s["prices"]["brent"], {"date": "2026-12-15", "usdPerBarrel": 88.0, "yearEarlier": 70.0, "source": "EIA"})
        self.assertEqual(s["chokepoints"][0]["tankersPerDay7d"], 2.0)
        self.assertIsNone(s["chokepoints"][0]["yearEarlier7d"])
        self.assertEqual(s["bypass"]["exportsTonnesPerDay7d"], {"Fujairah": 100.0})

    def test_committed_file_is_valid(self):
        path = Path(__file__).parent.parent / "data" / "oil-flow-v1.json"
        doc = json.loads(path.read_text(encoding="utf-8"))
        if doc.get("status") != "awaiting_first_publication":
            of.validate(doc)


if __name__ == "__main__":
    unittest.main()
