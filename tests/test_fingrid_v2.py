import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from fingrid_profile import NAMES
from fingrid_projection import LICENCE, revision
import fingrid_v2


def row(i, value, time, end, known):
    raw = dict(id=str(i), datasetId=i, name=NAMES[i], unit="MW", time=time, endTime=end, value=value)
    return dict(raw, revision=revision(raw), firstRetrievedAt=known)


def archive(month, rows):
    return dict(schema_version=1, provider="fingrid", license=LICENCE,
                attribution="Fingrid / data.fingrid.fi", month=month, rows=rows)


def write(root, month, rows):
    d = Path(root) / "observations" / "fingrid"
    d.mkdir(parents=True, exist_ok=True)
    (d / (month + ".json")).write_text(json.dumps(archive(month, rows)), encoding="utf-8")


NOV = row(192, 100, "2026-11-30T23:57:00+00:00", "2026-12-01T00:00:00+00:00", "2026-12-01T00:08:00+00:00")
DEC = row(192, 110, "2026-12-01T00:21:00+00:00", "2026-12-01T00:24:00+00:00", "2026-12-01T00:30:00+00:00")
LATE = row(188, 4000, "2026-12-01T00:24:00+00:00", "2026-12-01T00:27:00+00:00", "2026-12-01T00:40:00+00:00")
CUTOFF = "2026-12-01T00:31:10+00:00"


class FingridV2Tests(unittest.TestCase):
    def test_months_cross_year(self):
        self.assertEqual(fingrid_v2.months(datetime(2027, 1, 1, 0, 5, tzinfo=timezone.utc)), ["2026-12", "2027-01"])
        self.assertEqual(fingrid_v2.months(datetime(2026, 12, 14, 16, tzinfo=timezone.utc)), ["2026-11", "2026-12"])

    def test_interval_end_uses_only_known_rows(self):
        cutoff = datetime.fromisoformat(CUTOFF)
        docs = [archive("2026-11", [NOV]), archive("2026-12", [DEC, LATE])]
        self.assertEqual(fingrid_v2.interval_end(docs, cutoff).isoformat(), "2026-12-01T00:24:00+00:00")
        later = datetime.fromisoformat("2026-12-01T00:41:00+00:00")
        self.assertEqual(fingrid_v2.interval_end(docs, later).isoformat(), "2026-12-01T00:27:00+00:00")
        with self.assertRaises(ValueError):
            fingrid_v2.interval_end(docs, datetime.fromisoformat("2026-12-01T00:05:00+00:00"))

    def test_build_spans_two_months_without_filling(self):
        with tempfile.TemporaryDirectory() as tmp:
            write(tmp, "2026-11", [NOV])
            write(tmp, "2026-12", [DEC, LATE])
            doc = fingrid_v2.build(tmp, CUTOFF)
        feeds = {f["datasetId"]: f for f in doc["feeds"]}
        self.assertEqual(len(feeds), 8)
        self.assertFalse(doc["publicAuthorized"])
        self.assertEqual(doc["intervalEnd"], "2026-12-01T00:24:00+00:00")
        self.assertEqual(feeds[192]["status"], "recent")
        self.assertEqual(feeds[192]["value"], 110)
        self.assertEqual(feeds[192]["coverage"], 2)
        values = [p["value"] for p in feeds[192]["points"]]
        self.assertEqual(values.count(None), 478)
        self.assertEqual(feeds[188]["status"], "missing")  # LATE was not known at the cutoff
        self.assertIsNone(feeds[188]["value"])

    def test_missing_previous_month_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            write(tmp, "2026-12", [DEC])
            doc = fingrid_v2.build(tmp, CUTOFF)
        self.assertEqual({f["datasetId"]: f for f in doc["feeds"]}[192]["coverage"], 1)

    def test_cli_writes_outside_data_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data"
            write(data, "2026-12", [DEC])
            with self.assertRaises(SystemExit):
                fingrid_v2.main(["--data", str(data), "--out", str(data / "fingrid-v2.json"), "--known-at", CUTOFF])
            self.assertFalse((data / "fingrid-v2.json").exists())
            out = Path(tmp) / "run" / "fingrid-v2.json"
            fingrid_v2.main(["--data", str(data), "--out", str(out), "--known-at", CUTOFF])
            doc = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(doc["schema_version"], 2)
            self.assertFalse(doc["publicAuthorized"])

    def test_publish_marks_public_with_notes(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp) / "data"
            write(data, "2026-12", [DEC])
            out = Path(tmp) / "site" / "data" / "fingrid-v2.json"
            doc = fingrid_v2.publish(data, out, CUTOFF)
            saved = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(doc, saved)
        self.assertTrue(saved["publicAuthorized"])
        self.assertFalse(saved["aggregateAuthorized"])
        self.assertEqual(set(saved["notes"]), {"183", "187", "193", "194"})
        self.assertEqual(saved["attribution"], "Fingrid / data.fingrid.fi")
        self.assertEqual(len(saved["feeds"]), 8)

    def test_publish_skips_when_no_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "site" / "data" / "fingrid-v2.json"
            self.assertIsNone(fingrid_v2.publish(Path(tmp) / "data", out, CUTOFF))
            self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
