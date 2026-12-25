"""The record of how much a country's first figures are corrected later (scripts/grid_corrections.py). Made-up figures only."""
import json, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import europe_grid as g
import grid_corrections as c

FIELDS, T0 = ["loadMw", "netImportMw", "renewableShareOfLoadPct", "hydroMw", "gasMw"], datetime(2026, 12, 1, tzinfo=timezone.utc)


def name(i):
    return (T0 + timedelta(hours=i)).isoformat().replace("+00:00", "Z")


def answer(newest, total, first=None):
    """The last 24 hours up to `newest`; total(hour, age) is the generation the source gives now."""
    rows = [[name(i), 100, 0, 50, total(i, newest - i) / 2, total(i, newest - i) / 2] for i in range(newest - 23, newest + 1)]
    return {"groupsReported": ["hydro", "gas"], "hourly": rows}


def run(total, hours=80, start=24):
    s = {}
    for n in range(start, start + hours):
        s = c.add(s, answer(n, total), FIELDS)
    return s


class Corrections(unittest.TestCase):
    def test_first_and_last_value_are_kept(self):
        s = run(lambda i, age: 1000 if age > 12 else 1600)
        self.assertEqual(s["done"][-1][1:], [1600, 1000])
        v = c.verdict(s)
        self.assertEqual((v["over"], v["early"]), (v["hours"], True))

    def test_too_low_first_figures_count_too(self):
        self.assertIs(c.verdict(run(lambda i, age: 1000 if age >= 12 else 700))["early"], True)

    def test_one_hour_in_three_is_enough_and_fewer_is_not(self):
        self.assertIs(c.verdict(run(lambda i, age: 1300 if age < 12 and i % 3 == 0 else 1000, 96))["early"], True)
        v = c.verdict(run(lambda i, age: 1300 if age < 12 and i % 4 == 0 else 1000, 96))
        self.assertGreater(v["over"], 0)
        self.assertIs(v["early"], False)

    def test_small_corrections_do_not_count(self):
        v = c.verdict(run(lambda i, age: 1090 if age < 12 else 1000))
        self.assertEqual((v["over"], v["early"]), (0, False))

    def test_unknown_until_there_are_enough_hours(self):
        short = run(lambda i, age: 1600 if age < 12 else 1000, 30)
        v = c.verdict(short)
        self.assertTrue(0 < v["hours"] < c.ENOUGH)
        self.assertIsNone(v["early"])
        self.assertEqual(c.verdict({}), {"hours": 0, "over": 0, "early": None})

    def test_a_source_that_stands_still_teaches_nothing(self):
        s = {}
        for _ in range(60):
            s = c.add(s, answer(40, lambda i, age: 1000), FIELDS)
        self.assertEqual(s["done"], [])

    def test_an_hour_first_seen_late_is_not_a_first_figure(self):
        s = c.add({}, answer(40, lambda i, age: 1000), FIELDS)
        self.assertEqual(min(s["open"]), name(40 - c.FIRST_HOURS))

    def test_an_hour_with_a_group_missing_is_not_compared(self):
        a = answer(40, lambda i, age: 1000)
        a["hourly"][-1][4] = None
        self.assertNotIn(name(40), c.add({}, a, FIELDS)["open"])

    def test_an_hour_is_compared_once_and_the_record_stays_small(self):
        s = run(lambda i, age: 1000, 200)
        self.assertEqual(len(s["done"]), c.KEEP)
        self.assertEqual(len({d[0] for d in s["done"]}), c.KEEP)
        self.assertLessEqual(len(s["open"]), 24)

    def test_a_country_without_an_answer_keeps_its_record(self):
        old = {"CH": run(lambda i, age: 1000)}
        self.assertEqual(c.update(old, {}, FIELDS), old)

    def test_a_broken_record_starts_again(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(c.read(tmp, {"CH"}), {})
            rec = {"CH": run(lambda i, age: 1000)}
            c.write(tmp, rec)
            self.assertEqual(c.read(tmp, {"CH"}), rec)
            self.assertEqual(c.read(tmp, {"DE"}), {})
            for bad in ("{", '{"countries":{"CH":{"open":{},"done":[["x",1,1]]}}}', '{"countries":[]}'):
                (Path(tmp) / c.NAME).write_text(bad, encoding="utf-8")
                self.assertEqual(c.read(tmp, {"CH"}), {})

    def test_no_country_is_named_in_the_rule(self):
        code = (ROOT / "scripts/grid_corrections.py").read_text(encoding="utf-8")
        for k in g.COUNTRIES:
            self.assertNotIn(f'"{k}"', code)

    def test_the_collector_writes_the_record_and_the_verdict(self):
        import test_europe_grid as t
        with tempfile.TemporaryDirectory() as tmp:
            clock = t.FakeClock()
            get = t.Run().fake_get([])
            d = g.refresh(tmp, get=get, now=t.NOW, clock=clock, sleep=clock.sleep, budget=600)
            self.assertIn("DE", d["corrections"])
            self.assertIsNone(d["corrections"]["DE"]["early"])
            self.assertTrue(c.read(tmp, g.COUNTRIES)["DE"]["open"])
            g.validate(d)

    def test_the_stored_record_marks_only_countries_with_enough_hours(self):
        rec = c.read(ROOT / "data", g.COUNTRIES)
        self.assertTrue(rec)
        for k, s in rec.items():
            v = c.verdict(s)
            self.assertTrue(v["early"] is None or v["hours"] >= c.ENOUGH, k)


if __name__ == "__main__":
    unittest.main()
