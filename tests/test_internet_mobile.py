import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import broadband_coverage as bb  # noqa: E402
import outage_rules as rules  # noqa: E402
import telecom_map as tm  # noqa: E402

H = 3600
NOW = 1000 * 24 * H


def event(place, signal, hours_ago, minutes):
    start = NOW - round(hours_ago * H)
    return {"place": place, "signal": signal, "start": start, "end": start + minutes * 60}


def many(n, signal, hours_ago, minutes):
    return [event(f"c{i:03}", signal, hours_ago, minutes) for i in range(n)]


def sort(countries, regions=(), newest=None):
    return rules.sort_events(countries, list(regions), {"a": NOW - 600, "b": NOW - 600, "c": NOW - 600} if newest is None else newest, NOW - 24 * H, NOW)


class OutageRules(unittest.TestCase):
    """Made-up events. No source is connected."""

    def test_very_many_countries_at_once_is_not_measured(self):
        d = sort(many(190, "a", 3, 90) + [event("one", "a", 20, 60)])
        self.assertEqual(d["outages"], [])
        self.assertEqual([r["place"] for r in d["oneSignal"]], ["one"])
        self.assertEqual(d["notMeasured"], [{"signal": "a", "from": NOW - 3 * H, "to": NOW - H, "countries": 190, "text": "Not measured"}])

    def test_a_failed_signal_confirms_nothing_but_the_others_still_count(self):
        rows = many(190, "a", 3, 60) + [event("x", "a", 3, 60), event("x", "b", 3, 60)]
        d = sort(rows, [event("region", "a", 3, 60), event("region", "b", 3, 60)])
        self.assertEqual(d["outages"], [])
        self.assertEqual({(r["place"], tuple(r["signals"])) for r in d["oneSignal"]}, {("x", ("b",)), ("region", ("b",))})
        self.assertEqual(sort(rows + [event("x", "c", 3, 60)])["outages"], [{"place": "x", "from": NOW - 3 * H, "to": NOW - 2 * H, "signals": ["b", "c"]}])

    def test_a_year_long_low_is_neither_outage_nor_normal(self):
        d = sort([event("x", "a", 352 * 24, 352 * 24 * 60), event("x", "b", 2, 60)])
        self.assertEqual((d["outages"], len(d["longLow"]), d["longLow"][0]["text"]), ([], 1, "Signal has been low for a long time, reason unknown"))
        self.assertEqual(d["oneSignal"][0]["signals"], ["b"])
        d = sort(many(120, "a", 60 * 24, 60 * 24 * 60))
        self.assertEqual((d["notMeasured"], len(d["longLow"])), ([], 120))

    def test_the_limits_themselves(self):
        n, h = rules.LIMITS["wideCountries"], rules.LIMITS["longHours"]
        self.assertEqual((n, h), (50, 168))
        self.assertEqual([len(sort(many(k, "a", 2, 30))["notMeasured"]) for k in (n, n + 1)], [0, 1])
        self.assertEqual([len(sort([event("x", "a", h, h * 60 + m)])["longLow"]) for m in (0, 1)], [0, 1])
        self.assertEqual([len(sort([event("x", s, 2, m) for s in "ab"])["outages"]) for m in (10, 20)], [0, 1])

    def test_different_times_do_not_confirm_each_other(self):
        d = sort([event("x", "a", 4, 60), event("x", "b", 2, 60)])
        self.assertEqual((d["outages"], len(d["oneSignal"])), ([], 2))

    def test_what_zero_means(self):
        self.assertEqual(sort([])["summary"], "No outage confirmed by two signals")
        d = sort([], newest={"a": NOW - 600, "b": NOW - 181 * 60, "c": None})
        self.assertEqual((d["known"], d["summary"]), (False, "Not measured"))
        d = sort([], newest={})
        self.assertEqual((d["known"], d["summary"]), (False, "We have no source for internet outages that we may use."))

    def test_no_outage_figures_in_the_repository(self):
        names = [p.name for p in (ROOT / "data" / "internet").rglob("*")]
        self.assertFalse([n for n in names if "outage" in n], "No outage source has been approved")


class Cables(unittest.TestCase):
    row = lambda self, i, wkt, **k: {"o": {"value": f"https://www.openstreetmap.org/way/{i}"}, "w": {"value": wkt}, **{a: {"value": b} for a, b in k.items()}}

    def test_lines_only_and_no_invented_cable(self):
        d = tm.cables([self.row(1, "LINESTRING(5 60,5 61)", name="Farice", start="2004-01"), self.row(1, "LINESTRING(5 60,5 61)", name="Farice"),
                       self.row(2, "POINT(5 60)", name="MAREA"), self.row(4, "POLYGON((0 0,1 0,1 1,0 0))", name="Dunant"), self.row(3, "LINESTRING(0 0,1 0)", chart="AAE-1", disused="yes")], "now")
        self.assertEqual([(r["name"], r["from"], r["disused"], r["km"]) for r in d["rows"]], [("Farice", 2004, False, 111), ("AAE-1", None, True, 111)])
        self.assertEqual(d["found"], ["AAE-1", "Farice"])
        self.assertIn("MAREA", d["notFound"])
        self.assertIn("28 of 30", d["note"])
        self.assertFalse(d["complete"])

    def test_an_older_cable_of_the_same_company_is_not_the_new_one(self):
        self.assertNotIn("Hibernia Express", tm.looked_for(["Hibernia 'A'", "Hibernia Atlantic"])[0])

    def test_simplify_keeps_ends_and_bends(self):
        self.assertEqual(tm.simplify([(0, 0), (1, 0.001), (2, 0), (2, 2)]), [(0, 0), (2, 0), (2, 2)])

    def test_published_file(self):
        d = json.loads((ROOT / "data/internet/sea-cables-v1.json").read_text(encoding="utf-8"))
        self.assertEqual((d["lines"], d["km"]), (len(d["rows"]), sum(r["km"] for r in d["rows"])))
        self.assertEqual(sorted(d["found"] + d["notFound"]), sorted(n for n, _ in tm.KNOWN))
        self.assertIn("incomplete", d["note"])
        self.assertIn("ODbL", d["attribution"])


class Masts(unittest.TestCase):
    cell = lambda self, x, y, n: {"x": {"value": str(x)}, "y": {"value": str(y)}, "n": {"value": str(n)}}

    def test_density_per_area(self):
        d = tm.density({"towers": [self.cell(0, 0, 31), self.cell(0, 120, 31)], "mobile": [self.cell(0, 0, 5)], "exchanges": []}, "now")
        self.assertEqual(d["rows"][0][:5], [0, 0, 31, 5, 0])
        self.assertAlmostEqual(d["rows"][0][5], 10.03, 1)
        self.assertAlmostEqual(d["rows"][1][5] / d["rows"][0][5], 2.02, 1)      # squares at 60 degrees north are half as wide

    def test_published_file_has_squares_not_masts(self):
        d = json.loads((ROOT / "data/internet/mast-density-v1.json").read_text(encoding="utf-8"))
        self.assertTrue(all(r[0] * 2 % 1 == 0 and r[1] * 2 % 1 == 0 for r in d["rows"]))
        self.assertEqual(d["totals"]["towers"], sum(r[2] for r in d["rows"]))
        self.assertGreater(d["totals"]["towers"], tm.MIN_MASTS)

    def test_a_broken_answer_keeps_the_published_file(self):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / "x.json"
            p.write_text('{"lines": 1000}')
            tm.enough(p, 800, 700, lambda d: d["lines"])
            self.assertRaises(SystemExit, tm.enough, p, 799, 700, lambda d: d["lines"])


class Coverage(unittest.TestCase):
    def doc(self, value):
        geo = ["EU27_2020", "EL", "UK"] + [f"C{i}" for i in range(24)]
        dim = lambda codes: {"category": {"index": {c: i for i, c in enumerate(codes)}, "label": {c: c for c in codes}}}
        tech, area = [c for _, c, _ in bb.TECH], ["TOTAL", "DEG3"]
        size = [1, 1, len(tech), 2, len(geo), 2]
        cells = {str(((t * 2 + a) * len(geo) + g) * 2 + y): value(t, a, g, y) for t in range(len(tech)) for a in range(2) for g in range(len(geo)) for y in range(2)}
        return {"id": ["freq", "unit", "inet_tec", "terrtypo", "geo", "time"], "size": size, "updated": "u", "value": {k: v for k, v in cells.items() if v is not None},
                "dimension": {"freq": dim(["A"]), "unit": dim(["PC_HH"]), "inet_tec": dim(tech), "terrtypo": dim(area), "geo": dim(geo), "time": dim(["2024", "2025"])}}

    def test_right_cell_and_missing_stays_missing(self):
        d = bb.build(self.doc(lambda t, a, g, y: None if (t, a, g, y) == (1, 1, 2, 1) else 0 if g == 1 else t * 10 + a * 5 + g / 10 + y), "now")
        rows = {r["code"]: r["figures"] for r in d["rows"]}
        self.assertEqual(rows["GB"]["5g"], {"total": [10.2, 11.2], "rural": [15.2, None]})
        self.assertEqual(rows["GR"]["fibre"]["total"], [0, 0])
        self.assertIn("EU", rows)

    def test_impossible_share_or_other_unit_stops(self):
        self.assertRaises(ValueError, bb.build, self.doc(lambda *a: 101), "now")
        d = self.doc(lambda *a: 1)
        d["dimension"]["unit"]["category"]["index"] = {"THS_HH": 0}
        self.assertRaises(ValueError, bb.build, d, "now")

    def test_published_file(self):
        d = json.loads((ROOT / "data/internet/broadband-coverage-v1.json").read_text(encoding="utf-8"))
        rows = {r["code"]: r["figures"] for r in d["rows"]}
        self.assertEqual(d["years"][-1], 2025)
        self.assertEqual((rows["NO"]["fibre"]["total"][-1], rows["NO"]["5g"]["rural"][-1]), (91.0, 98.1))
        self.assertIsNone(rows["GB"]["5gMidBand"]["total"][-1])


if __name__ == "__main__":
    unittest.main()
