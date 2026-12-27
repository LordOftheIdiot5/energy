import copy
import json
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import eia930_us_flows as f

NOW = datetime(2026, 12, 27, 3, 0, tzinfo=timezone.utc)
LAST = datetime(2026, 12, 25, 5, 0, tzinfo=timezone.utc)      # the start of the newest hour
FILES = [{"url": f.file_for(NOW.date()), "sha256": "0" * 64}]
# one authority per region, so that a link is one pair; Canada and Mexico do not report
BAS = {"CISO": "CAL", "DUK": "CAR", "SWPP": "CENT", "FPL": "FLA", "PJM": "MIDA", "MISO": "MIDW", "ISNE": "NE", "BPAT": "NW", "NYIS": "NY",
       "SOCO": "SE", "SRP": "SW", "TVA": "TEN", "ERCO": "TEX", "IESO": "CAN", "CEN": "MEX"}
PAIRS = [("CISO", "BPAT"), ("CISO", "SRP"), ("DUK", "PJM"), ("DUK", "SOCO"), ("DUK", "TVA"), ("SWPP", "MISO"), ("SWPP", "ERCO"), ("FPL", "SOCO"),
         ("PJM", "MISO"), ("PJM", "NYIS"), ("PJM", "TVA"), ("MISO", "SOCO"), ("MISO", "TVA"), ("ISNE", "NYIS"), ("SOCO", "TVA")]


def rows(hours=170, more=(), **own):
    """EIA's rows: the first of a pair sends 1000 MW to the second. own: "PJM_MISO" = function(hours back) -> MW, None (empty) or "gone"."""
    out = []
    for x, y in [p for a, b in PAIRS for p in ((a, b), (b, a))] + [("MISO", "IESO"), ("ERCO", "CEN"), *more]:
        for n in range(hours - 1, -1, -1):
            mw = 1000 if (x, y) in PAIRS or y in ("IESO", "CEN") else -1000
            if x + "_" + y in own:
                mw = own[x + "_" + y](n)
            if mw != "gone":
                out.append(row(x, y, n, mw))
    return out


def row(x, y, n, mw, region=None):
    end = LAST - timedelta(hours=n - 1)
    regions = {**BAS, "SEC": "FLA", "HQT": "CAN", "CPLE": "CAR"}
    return ",".join([x, f"{end:%m/%d/%Y}", "1", y, "" if mw is None else str(mw), "x", f"{end:%m/%d/%Y %I:%M:%S %p}", region or regions[x], regions[y]])


def doc(lines, now=NOW):
    data = f.empty()
    f.read(["Balancing Authority,Data Date,Hour Number,Directly Interconnected Balancing Authority,Interchange (MW),Local Time at End of Hour,"
            "UTC Time at End of Hour,Region,DIBA_Region", *lines], now, data)
    return f.build(data, now, FILES)


def link(d, a, b):
    return next(x for x in d["links"] if (x["a"], x["b"]) == (a, b))


class Links(unittest.TestCase):
    def test_import_into_the_first_region_is_positive_and_the_hour_is_its_start(self):
        d = doc(rows())
        self.assertEqual(d["lastHourUtc"], "2026-12-25T05:00:00Z")
        x = link(d, "CAL", "NW")                                    # California sends 1000 MW
        self.assertEqual((x["status"], x["latest"], x["hourly"][-1]), ("agree", {"hourUtc": "2026-12-25T05:00:00Z", "mw": -1000}, ["2026-12-25T05:00:00Z", -1000, -1000, -1000]))
        self.assertEqual(link(d, "NE", "NY")["latest"]["mw"], -1000)
        self.assertEqual(link(d, "MIDA", "MIDW")["latest"]["mw"], -1000)
        self.assertEqual(len(x["hourly"]), f.SHOW)

    def test_where_the_sides_disagree_there_is_no_value_only_both(self):
        x = link(doc(rows(MISO_PJM=lambda n: -3000)), "MIDA", "MIDW")
        self.assertEqual((x["status"], x["says"], x["latest"], x["medianDifferenceMw"]), ("disagree", "The two sides disagree", None, 2000))
        self.assertTrue(all(r[1:] == [None, -1000, -3000] for r in x["hourly"]))

    def test_the_limit(self):
        for theirs, status in ((-1050, "agree"), (-1053, "disagree"), (-950, "agree"), (-949, "disagree")):   # 50 MW, or 5 % of the larger
            self.assertEqual(link(doc(rows(MISO_PJM=lambda n: theirs)), "MIDA", "MIDW")["status"], status, theirs)
        self.assertTrue(f.near(10000, 9500))
        self.assertFalse(f.near(10000, 9499))

    def test_a_few_bad_hours_lose_only_their_own_value(self):
        x = link(doc(rows(MISO_PJM=lambda n: -3000 if n < 10 else -1000)), "MIDA", "MIDW")
        self.assertEqual((x["status"], x["hoursAgreed"], x["hoursCompared"]), ("agree", 158, 168))
        self.assertEqual([r[1] for r in x["hourly"][-11:]], [-1000] + [None] * 10)
        self.assertEqual(x["latest"]["hourUtc"], "2026-12-24T19:00:00Z")
        self.assertEqual(link(doc(rows(MISO_PJM=lambda n: -3000 if n < 20 else -1000)), "MIDA", "MIDW")["status"], "disagree")

    def test_canada_and_mexico_do_not_report(self):
        d = doc(rows())
        for a, b in (("MIDW", "CAN"), ("TEX", "MEX")):
            x = link(d, a, b)
            self.assertEqual((x["status"], x["says"], x["reportedBy"], x["latest"]["mw"], x["hourly"][-1][3]), ("one side", "Reported by one side", [a], -1000, None))

    def test_a_side_that_stopped_reporting_is_not_a_link_of_one_side(self):
        x = link(doc(rows(MISO_PJM=lambda n: "gone" if n < 140 else -1000)), "MIDA", "MIDW")
        self.assertEqual((x["status"], x["latest"], x["hourly"][-1][1:]), ("too few hours", None, [None, -1000, None]))


class Missing(unittest.TestCase):
    def test_a_missing_hour_is_null_and_zero_is_zero(self):
        d = doc(rows(CISO_BPAT=lambda n: None if n == 0 else "gone" if n == 1 else 1000, ISNE_NYIS=lambda n: 0, NYIS_ISNE=lambda n: 0))
        x = link(d, "CAL", "NW")
        self.assertEqual([r[1:] for r in x["hourly"][-3:]], [[-1000, -1000, -1000], [None, None, -1000], [None, None, -1000]])
        self.assertEqual(link(d, "NE", "NY")["latest"]["mw"], 0)

    def test_links_are_added_and_one_without_a_figure_makes_the_sum_unknown(self):
        more = [row("CPLE", "PJM", n, 200) for n in range(170)] + [row("PJM", "CPLE", n, -200) for n in range(170) if n != 3]
        x = link(doc(rows() + more), "CAR", "MIDA")
        self.assertEqual((x["latest"]["mw"], x["authorities"]), (-1200, ["CPLE-PJM", "DUK-PJM"]))
        self.assertEqual(x["hourly"][-4][1:], [None, -1200, None])

    def test_an_impossible_value_is_missing_with_the_reason_never_cut(self):
        d = doc(rows(PJM_MISO=lambda n: 53634 if n == 0 else 1000) + [row("FPL", "SEC", n, 53634) for n in range(5)])
        self.assertEqual(link(d, "MIDA", "MIDW")["hourly"][-1][1:], [None, None, -1000])
        self.assertEqual([(x["from"], x["to"], x["hours"], "20,000 MW" in x["reason"]) for x in d["leftOut"]], [("FPL", "SEC", 5, True), ("PJM", "MISO", 1, True)])

    def test_two_figures_for_one_hour_are_missing_in_any_order(self):
        for extra in ([row("PJM", "MISO", 0, 900)], [row("PJM", "MISO", 0, 900), row("PJM", "MISO", 0, 1000)]):
            d = doc(rows() + extra)
            self.assertEqual(link(d, "MIDA", "MIDW")["hourly"][-1][1:], [None, None, -1000])
            self.assertIn("two different", d["leftOut"][0]["reason"])
        self.assertEqual(doc(rows() + [row("PJM", "MISO", 0, 1000)])["leftOut"], [])


class File(unittest.TestCase):
    def test_the_age_is_in_the_file_and_old_files_are_refused(self):
        d = doc(rows())
        self.assertIn("never show these figures as now", d["note"])
        self.assertIn("50 MW or 5%", d["agreeRule"]["hour"])
        with self.assertRaises(ValueError):
            doc(rows(), NOW + timedelta(days=7))

    def test_a_value_on_a_link_that_disagrees_is_refused(self):
        d = doc(rows(MISO_PJM=lambda n: -3000))
        for change in ({"status": "agree", "says": f.STATUS["agree"]}, {}):
            bad = copy.deepcopy(d)
            x = link(bad, "MIDA", "MIDW")
            x.update(change)
            x["hourly"][-1][1] = -1000
            with self.assertRaises(ValueError):
                f.validate(bad)

    def test_unknown_regions_and_headers_are_refused(self):
        with self.assertRaises(ValueError):
            doc(rows() + [row("PJM", "MISO", 0, 1000, region="XX")])
        with self.assertRaises(ValueError):
            f.read(["a,b", "1,2"], NOW, f.empty())

    def test_the_first_days_of_a_half_year_need_two_files(self):
        self.assertEqual([u[-12:-4] for u in f.files_for(NOW)], ["_Jul_Dec"[-8:]])
        self.assertEqual([u.rsplit("INTERCHANGE_")[1] for u in f.files_for(datetime(2027, 1, 3, tzinfo=timezone.utc))], ["2026_Jul_Dec.csv", "2027_Jan_Jun.csv"])

    def test_the_published_file(self):
        p = ROOT / "data" / f.NAME
        if not p.exists():
            self.skipTest("not collected yet")
        d = json.loads(p.read_text(encoding="utf-8"))
        self.assertTrue(f.validate(d))
        self.assertLess(p.stat().st_size, 200_000)


if __name__ == "__main__":
    unittest.main()
