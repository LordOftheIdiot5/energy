"""The history of what the live files overwrite: nothing stored twice, corrections beside the old row, gaps left as gaps, and what happens when a run fails."""
import base64
import io
import json
import sys
import tempfile
import unittest
import urllib.error
from contextlib import redirect_stdout
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import live_history as lh  # noqa: E402

NOW = datetime(2026, 12, 24, 12, tzinfo=timezone.utc)


def at(hour, day=24, month="2026-12", minute=0):
    return f"{month}-{day:02}T{hour:02}:{minute:02}:00Z"


def grid(read, hours, flows=None, missing=None):
    """hours: {hour: load}. A small Europe file with one country."""
    def values(load):
        return [load] + [None] * (len(lh.FIELDS) - 1)
    return {"hourlyFields": lh.FIELDS, "countries": {"NO": {"fetchedAt": read, "hourly": [[h, *values(v)] for h, v in hours.items()], "hourlyMissing": missing or {}}},
            "flows": {"NO": {"fetchedAt": read, "neighbours": [{"id": "sweden", "code": "SE"}, {"id": "kosovo", "code": None}], "hourly": [[h, *v] for h, v in (flows or {}).items()]}},
            "backup": {"countries": {"RS": {"fetchedAt": read, "hourly": [[at(1), 1.0]]}}}}


def cut(ident, customers=10, end=None):
    return {"id": ident, "source": ident.split(":")[0], "kind": "fault", "place": "TA10", "lon": -2.83, "lat": 51.04, "precision": "postcode district",
            "customers": customers, "start": at(1), "expectedEnd": end}


def cuts(read, outages, status="ok"):
    return {"generatedAt": read, "outages": outages, "sources": [
        {"id": "nged", "name": "NGED", "area": "West", "url": "https://x", "licence": "Open", "credit": "Supported by NGED Open Data", "status": status}]}


class GitHub:
    """Answers like GitHub. files: [(time, file or an error)]"""

    def __init__(self, what, files):
        self.what, self.files, self.asked = what, files, []

    def __call__(self, url):
        self.asked.append(url)
        if "/commits?" in url:
            return [{"sha": f"s{i}", "commit": {"committer": {"date": t}}} for i, (t, _) in reversed(list(enumerate(self.files)))], ""
        if "/activity?" in url:      # one row per page
            page = int(url.split("page=")[-1]) if "&page=" in url else 0
            rows = [{"after": f"s{i}", "timestamp": t} for i, (t, _) in reversed(list(enumerate(self.files)))]
            return rows[page:page + 1], f'<{url.split("&page=")[0]}&page={page + 1}>; rel="next"' if page + 1 < len(rows) else ""
        sha = next(p for p in url.replace("?", "/").split("/") if p[:1] == "s" and p[1:].isdigit())
        file = self.files[int(sha[1:])][1]
        if isinstance(file, Exception):
            raise file
        return file, ""


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def run_it(self, what, files, now=NOW, every=0):
        self.github = GitHub(what, files)
        with redirect_stdout(io.StringIO()) as out:
            try:
                return lh.run(what, self.root, every, self.github, now)
            finally:
                self.said = out.getvalue()

    def file(self, kind, month="2026-12"):
        return json.loads((self.root / "history" / kind / f"{month}.json").read_text(encoding="utf-8"))

    def rows(self, kind, month="2026-12"):
        return self.file(kind, month)["rows"]


class EuropeHours(Case):
    def loads(self, month="2026-12"):
        return [[hour, read, rev, v and v[0]] for _, hour, read, rev, v in self.rows("europe-generation", month)]

    def test_new_hours_once_and_corrections_beside_the_old_row(self):
        self.run_it("europe", [(at(3), grid(at(3), {at(1): 100, at(2): 200}))])
        self.run_it("europe", [(at(3), grid(at(3), {at(1): 100, at(2): 200})), (at(4), grid(at(4), {at(1): 100, at(2): 210, at(3): 300}))])
        self.assertEqual(self.loads(), [[at(1), at(3), 1, 100], [at(2), at(3), 1, 200], [at(2), at(4), 2, 210], [at(3), at(4), 1, 300]])
        before = (self.root / "history/europe-generation/2026-12.json").read_text(encoding="utf-8")
        self.assertEqual(self.run_it("europe", [(at(4), grid(at(4), {at(2): 210}))]), 0)
        self.assertEqual(before, (self.root / "history/europe-generation/2026-12.json").read_text(encoding="utf-8"))

    def test_every_version_since_the_last_run_counts_not_only_the_newest(self):
        self.run_it("europe", [(at(3), grid(at(3), {at(1): 100, at(2): 200})), (at(9), grid(at(9), {at(8): 800}))])
        self.assertEqual([r[0] for r in self.loads()], [at(1), at(2), at(8)])
        self.assertEqual(self.file("europe-generation")["upTo"], at(9))

    def test_a_withdrawn_hour_is_marked_and_a_gap_stays_a_gap(self):
        self.run_it("europe", [(at(4), grid(at(4), {at(1): 100, at(3): 300}))])
        self.assertNotIn(at(2), [r[0] for r in self.loads()])
        self.run_it("europe", [(at(5), grid(at(5), {at(1): 100, at(4): 400}))])
        self.assertIn([at(3), at(5), 2, None], self.loads())
        self.run_it("europe", [(at(6), grid(at(6), {at(3): 300, at(4): 400}))])
        self.assertIn([at(3), at(6), 3, 300], self.loads())
        self.assertNotIn([at(1), at(6), 2, None], self.loads())     # older than the file reaches: not withdrawn

    def test_months_missing_groups_and_neighbours(self):
        self.run_it("europe", [(at(1, 1, "2027-01"), grid(at(1, 1, "2027-01"), {at(23, 31): 1, at(0, 1, "2027-01"): 2}, {at(23, 31): [5.0, None]}, {at(23, 31): ["gas"]}))])
        self.assertEqual([r[0] for r in self.loads()], [at(23, 31)])
        self.assertEqual([r[0] for r in self.loads("2027-01")], [at(0, 1, "2027-01")])
        self.assertEqual(self.rows("europe-generation")[0][4][-1], ["gas"])
        self.assertEqual(self.rows("europe-flows")[0], ["NO", at(23, 31), at(1, 1, "2027-01"), 1, {"SE": 5.0, "kosovo": None}])

    def test_the_part_that_may_not_be_passed_on_stays_out(self):
        self.run_it("europe", [(at(3), grid(at(3), {at(1): 100}))])
        self.assertEqual({r[0] for r in self.rows("europe-generation")}, {"NO"})
        doc = self.file("europe-generation")
        self.assertIn("CC BY 4.0", doc["attribution"])
        self.assertTrue(doc["license"] and doc["source"] and doc["unit"])

    def test_other_fields_stop_it_before_anything_is_mixed_up(self):
        doc = grid(at(3), {at(1): 100})
        doc["hourlyFields"] = ["other"]
        with self.assertRaises(ValueError):
            self.run_it("europe", [(at(3), doc)])
        self.assertFalse((self.root / "history").exists())


class Runs(Case):
    def test_a_fault_keeps_what_was_read_and_the_next_run_goes_on(self):
        files = [(at(3), grid(at(3), {at(1): 100})), (at(4), urllib.error.URLError("down")), (at(5), grid(at(5), {at(4): 400}))]
        with self.assertRaises(OSError):
            self.run_it("europe", files)
        self.assertEqual((len(self.rows("europe-generation")), self.file("europe-generation")["upTo"]), (1, at(3)))
        files[1] = (at(4), grid(at(4), {at(2): 200}))
        self.run_it("europe", files)
        self.assertEqual([r[1] for r in self.rows("europe-generation")], [at(1), at(2), at(4)])

    def test_a_version_github_no_longer_has_is_counted_and_skipped(self):
        gone = urllib.error.HTTPError("u", 404, "", {}, None)
        self.run_it("europe", [(at(3), gone), (at(4), grid(at(4), {at(1): 100}))])
        self.assertIn("1 versions no longer available", self.said)
        self.assertEqual(len(self.rows("europe-generation")), 1)

    def test_a_false_404_is_checked_at_the_second_address(self):
        def get(url):
            if url.startswith(lh.RAW):
                raise urllib.error.HTTPError(url, 404, "", {}, None)
            return ({"tree": [{"path": "f.json", "url": "blob"}]}, "") if "trees" in url else ({"content": base64.b64encode(b'{"a":1}').decode()}, "")
        self.assertEqual(lh.version("s0", "f.json", get), {"a": 1})

    def test_not_more_often_than_asked(self):
        self.run_it("europe", [(at(3), grid(at(3), {at(1): 100}))], NOW)
        self.run_it("europe", [(at(9), grid(at(9), {at(8): 100}))], NOW.replace(hour=17), every=6)
        self.assertEqual(self.github.asked, [])
        self.run_it("europe", [(at(9), grid(at(9), {at(8): 100}))], NOW.replace(hour=18), every=6)
        self.assertEqual(len(self.rows("europe-generation")), 2)

    def test_a_broken_file_is_left_alone(self):
        path = self.root / "history/europe-flows/2026-12.json"
        path.parent.mkdir(parents=True)
        path.write_text('{"kind":"something else"}', encoding="utf-8")
        with self.assertRaises(ValueError):
            self.run_it("europe", [(at(3), grid(at(3), {at(1): 100}))])
        self.assertEqual(path.read_text(encoding="utf-8"), '{"kind":"something else"}')


class PowerCuts(Case):
    def test_appears_changes_and_goes(self):
        a = "nged:1"
        self.run_it("outages", [(at(2), cuts(at(2), [cut(a)])), (at(2, minute=15), cuts(at(2, minute=15), [cut(a)])), (at(2, minute=30), cuts(at(2, minute=30), [cut(a, 4)]))])
        self.run_it("outages", [(at(2, minute=30), cuts(at(2, minute=30), [cut(a, 4)])), (at(2, minute=45), cuts(at(2, minute=45), []))])
        first, change, gone = self.rows("outages-gb")
        self.assertEqual((first["customers"], first["place"], first["read"]), (10, "TA10", at(2)))
        self.assertEqual(change, {"id": a, "read": at(2, minute=30), "customers": 4})
        self.assertEqual(gone, {"id": a, "gone": at(2, minute=45), "lastSeen": at(2, minute=30)})
        self.assertEqual(self.file("outages-gb")["companies"]["nged"]["credit"], "Supported by NGED Open Data")

    def test_a_company_that_could_not_be_read_is_a_gap_not_an_end(self):
        a = "nged:1"
        self.run_it("outages", [(at(2), cuts(at(2), [cut(a)])), (at(2, minute=15), cuts(at(2, minute=15), [], "failed")), (at(3), cuts(at(3), [cut(a)]))])
        self.assertEqual(self.rows("outages-gb")[1:], [{"gap": "nged", "from": at(2), "to": at(3)}])

    def test_a_new_month_starts_with_what_is_still_open(self):
        self.run_it("outages", [(at(23, 31), cuts(at(23, 31), [cut("nged:1"), cut("nged:2")]))])
        later = at(0, 1, "2027-01")
        self.run_it("outages", [(later, cuts(later, [cut("nged:1")]))], datetime(2027, 1, 1, 6, tzinfo=timezone.utc))
        self.assertEqual(len(self.rows("outages-gb")), 2)
        rows = self.rows("outages-gb", "2027-01")
        self.assertEqual([(r["id"], r.get("carried"), "gone" in r) for r in rows if "id" in r], [("nged:1", True, False), ("nged:2", True, False), ("nged:2", None, True)])

    def test_all_pages_of_the_list_are_read_in_order(self):
        times = [at(2, minute=m) for m in (0, 15, 30, 45)]
        self.run_it("outages", [(t, cuts(t, [cut("nged:1", 10 + i)])) for i, t in enumerate(times)])
        self.assertEqual([r["customers"] for r in self.rows("outages-gb")], [10, 11, 12, 13])


class Kept(unittest.TestCase):
    """The files in the repository."""

    def test_every_file_reads_and_no_hour_is_there_twice(self):
        for kind in ("europe-generation", "europe-flows", "outages-gb"):
            files = sorted((ROOT / "data/history" / kind).glob("*.json"))
            self.assertTrue(files, kind)
            for path in files:
                doc = json.loads(path.read_text(encoding="utf-8"))
                self.assertEqual((doc["kind"], doc["month"]), (kind, path.stem))
                self.assertTrue(doc["source"] and doc["license"] and doc["unit"])
                if kind != "outages-gb":
                    keys = [tuple(r[:2]) + (r[3],) for r in doc["rows"]]
                    self.assertEqual(len(keys), len(set(keys)))
                    self.assertTrue(all(r[1].startswith(path.stem) for r in doc["rows"]))


if __name__ == "__main__":
    unittest.main()
