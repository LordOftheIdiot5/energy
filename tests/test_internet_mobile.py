import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import broadband_coverage as bb  # noqa: E402
import internet_outages as io  # noqa: E402
import telecom_map as tm  # noqa: E402

T = io.seconds
FRESH = lambda now: {s: now - 600 for s in io.SIGNALS}


def event(place, signal, start, minutes, name=None):
    return {"location": place, "location_name": name or place, "datasource": signal, "start": T(start), "duration": minutes * 60}


def many(n, signal, start, minutes):
    return [event(f"country/{i:03}", signal, start, minutes) for i in range(n)]


class Outages(unittest.TestCase):
    def test_20_june_is_not_measured_and_nobody_is_out(self):
        # seen in IODA: 191 countries, ping, 20 June 2026; Norway at 12:20 for 90 minutes. One country the day before.
        now = T("2026-06-20T15:00:00Z")
        rows = many(190, "ping-slash24", "2026-06-20T12:20:00Z", 90) + [event("country/NO", "ping-slash24", "2026-06-20T12:20:00Z", 90, "Norway"),
                                                                       event("country/BZ", "ping-slash24", "2026-06-19T16:00:00Z", 60, "Belize")]
        d = io.build(rows, [], FRESH(now), now)
        self.assertEqual(d["outages"], [])
        self.assertEqual([r["place"] for r in d["oneSignal"]], ["country/BZ"])
        self.assertEqual(d["notMeasured"], [{"signal": "ping-slash24", "from": "2026-06-20T12:00:00Z", "to": "2026-06-20T14:00:00Z", "countries": 191, "text": "Not measured"}])

    def test_18_october_other_signals_still_count(self):
        # seen: 190 countries, ping, 00:00 for 60 minutes; seven countries had routing trouble of their own at the time
        now = T("2026-10-18T03:00:00Z")
        rows = many(190, "ping-slash24", "2026-10-18T00:00:00Z", 60) + [
            event("country/SS", "bgp", "2026-10-18T00:00:00Z", 60, "South Sudan"), event("country/SS", "ping-slash24", "2026-10-18T00:00:00Z", 60, "South Sudan")]
        d = io.build(rows, [event("region/3012", "ping-slash24", "2026-10-18T00:00:00Z", 60, "Oslo"), event("region/3012", "bgp", "2026-10-18T00:00:00Z", 60, "Oslo")], FRESH(now), now)
        self.assertEqual(d["outages"], [], "a failed signal must not confirm another one, in countries or regions")
        self.assertEqual({(r["place"], tuple(r["signals"])) for r in d["oneSignal"]}, {("country/SS", ("bgp",)), ("region/3012", ("bgp",))})
        self.assertEqual(d["notMeasured"][0]["countries"], 191)
        rows.append(event("country/SS", "merit-nt", "2026-10-18T00:00:00Z", 60, "South Sudan"))
        self.assertEqual(io.build(rows, [], FRESH(now), now)["outages"][0]["signals"], ["bgp", "merit-nt"])

    def test_norway_352_days_is_neither_outage_nor_normal(self):
        # seen: Google traffic for Norway low since 8 January 2026 22:30, 507,150 minutes
        now = T("2026-12-27T03:00:00Z")
        rows = [event("country/NO", "gtr-sarima", "2026-01-08T22:30:00Z", 507150, "Norway"), event("country/NO", "bgp", "2026-12-27T01:00:00Z", 60, "Norway")]
        d = io.build(rows, [], FRESH(now), now)
        self.assertEqual(d["outages"], [])
        self.assertEqual(len(d["longLow"]), 1)
        self.assertEqual(d["longLow"][0]["text"], "Signal has been low for a long time, reason unknown")
        self.assertEqual(d["oneSignal"][0]["signals"], ["bgp"])

    def test_long_events_do_not_make_an_hour_fail(self):
        now = T("2026-12-27T03:00:00Z")
        d = io.build(many(120, "gtr", "2026-11-01T00:00:00Z", 60 * 24 * 60), [], FRESH(now), now)
        self.assertEqual((d["notMeasured"], len(d["longLow"])), ([], 120))

    def test_the_limits_themselves(self):
        now = T("2026-12-27T03:00:00Z")
        at = "2026-12-27T01:00:00Z"
        n = io.LIMITS["wideCountries"]
        self.assertEqual(io.build(many(n, "bgp", at, 30), [], FRESH(now), now)["notMeasured"], [])
        self.assertEqual(len(io.build(many(n + 1, "bgp", at, 30), [], FRESH(now), now)["notMeasured"]), 1)
        h = io.LIMITS["longHours"] * 60
        self.assertEqual([len(io.build([event("country/X", "bgp", "2026-12-20T02:00:00Z", m)], [], FRESH(now), now)["longLow"]) for m in (h, h + 1)], [0, 1])
        pair = lambda m: [event("country/X", "bgp", at, m), event("country/X", "merit-nt", at, m)]
        self.assertEqual([len(io.build(pair(m), [], FRESH(now), now)["outages"]) for m in (10, 20)], [0, 1])

    def test_two_versions_of_one_signal_do_not_confirm_each_other(self):
        now = T("2026-12-27T03:00:00Z")
        d = io.build([event("country/X", s, "2026-12-27T01:00:00Z", 60) for s in ("gtr", "gtr-norm", "gtr-sarima")], [], FRESH(now), now)
        self.assertEqual((d["outages"], d["oneSignal"][0]["signals"]), ([], ["gtr"]))

    def test_signals_at_different_times_do_not_confirm_each_other(self):
        now = T("2026-12-27T03:00:00Z")
        d = io.build([event("country/X", "bgp", "2026-12-27T00:00:00Z", 60), event("country/X", "merit-nt", "2026-12-27T01:10:00Z", 60)], [], FRESH(now), now)
        self.assertEqual((d["outages"], len(d["oneSignal"])), ([], 2))

    def test_what_zero_means(self):
        now = T("2026-12-27T03:00:00Z")
        self.assertEqual(io.build([], [], FRESH(now), now)["summary"], "No outage confirmed by two signals")
        old = {**{s: None for s in io.SIGNALS}, "bgp": now - 600, "gtr": now - 181 * 60}
        d = io.build([], [], old, now)
        self.assertEqual((d["known"], d["summary"]), (False, "Not measured"))
        self.assertEqual({s: v["status"] for s, v in d["signals"].items()}, {"bgp": "ok", "gtr": "old", "ping-slash24": "not read", "merit-nt": "not read"})

    def test_norwegian_counties_and_places_that_are_none(self):
        now = T("2026-12-27T03:00:00Z")
        two = lambda p, n: [event(p, s, "2026-12-27T01:00:00Z", 60, n) for s in ("bgp", "merit-nt")]
        rows = two("region/3004", "Hordaland") + two("region/2996", "[Invalid Region (2996)]") + two("region/4841", "Unknown Region in Norway")
        d = io.build([], rows, FRESH(now), now, {"region/3004": "NO"})
        self.assertEqual([(r["name"], r["today"], r["country"], r["level"]) for r in d["outages"]], [("Hordaland", "Vestland", "NO", "region")])

    def test_same_place_same_time(self):
        now = T("2026-12-27T03:00:00Z")
        d = io.build([event("country/GB", s, "2026-12-27T01:00:00Z", 60, "United Kingdom") for s in ("bgp", "merit-nt")], [], FRESH(now), now)
        cut = lambda **k: {"source": "ukpn", "kind": "fault", "customers": 10, "start": "2026-12-27T01:30:00Z", "expectedEnd": None, **k}
        power = {"generatedAt": "2026-12-27T02:50:00Z", "sources": [{"id": "ukpn", "country": "GB", "status": "ok"}, {"id": "ssen", "country": "GB", "status": "old"}, {"id": "caloes", "country": "US", "status": "ok"}],
                 "outages": [cut(), cut(customers=None), cut(start="2026-12-27T02:10:00Z"), cut(kind="planned"), cut(source="ssen"), cut(source="caloes"),
                             cut(start="2026-12-26T20:00:00Z", expectedEnd="2026-12-27T00:30:00Z")]}
        both = io.together(d, power)
        self.assertEqual([(b["powerOutages"], b["customersKnown"], b["withoutCustomerFigure"], b["text"]) for b in both], [(2, 10, 1, "At the same time")])
        self.assertEqual(io.together(d, {**power, "generatedAt": "2026-12-23T16:31:46Z", "outages": [cut(start="2026-12-23T10:00:00Z", expectedEnd="2026-12-28T00:00:00Z")]}), [], "an old power file is never compared")
        self.assertNotIn("because", json.dumps(both).lower())

    def test_own_history(self):
        now = T("2026-12-27T03:00:00Z")
        pair = lambda m: [event("country/X", s, "2026-12-27T01:00:00Z", m) for s in ("bgp", "merit-nt")]
        first = io.add_history(None, io.build(pair(30), [], FRESH(now), now))
        second = io.add_history(first, io.build(pair(90), [], FRESH(now), now + 3600))
        self.assertEqual((second["since"], second["reads"], len(second["outages"])), ("2026-12-27T03:00:00Z", 2, 1))
        self.assertEqual(second["outages"][0]["to"], "2026-12-27T02:30:00Z")
        other = [{**e, "location": "country/Y"} for e in pair(90)]
        third = io.add_history(second, io.build(other, [], {s: None for s in io.SIGNALS}, now + 7200))
        self.assertEqual((third["reads"], third["unknownReads"], len(third["outages"])), (3, 1, 1))
        self.assertEqual(len(first["outages"]), 1, "the older version is not changed")

    def test_a_full_answer_is_refused(self):
        with mock.patch.object(io, "ask", return_value=[{}] * io.ROWS):
            self.assertRaises(RuntimeError, io.events, "region", 0)

    def test_no_ioda_figures_are_published_yet(self):
        names = [p.name for p in (ROOT / "data" / "internet").rglob("*.json")]
        self.assertFalse([n for n in names if "outage" in n], "IODA marks its data All Rights Reserved: the owner decides first")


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
