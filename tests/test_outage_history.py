import copy
import functools
import gzip
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_public_site as B  # noqa: E402
import outage_history as O  # noqa: E402
import outage_history_norway as N  # noqa: E402
import outage_history_norway_companies as NC  # noqa: E402


MAPS = ("se", "us", "no", "no-companies")


class OutageHistory(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads((ROOT / "data/outage-history-v1.json").read_text(encoding="utf-8"))

    @staticmethod
    @functools.lru_cache(None)
    def outlines(country):
        return json.loads((ROOT / f"data/world-map/outage-areas-{country}-v1.json").read_text(encoding="utf-8"))

    def pick(self, ident, year, definition):
        return next(r for r in self.d["areas"] if (r["id"], r["year"], r["definition"]) == (ident, year, definition))

    def test_file_is_valid_and_published(self):
        self.assertTrue(O.validate(self.d))
        self.assertIn("outage-history-v1.json", B.DATA)

    def test_agreed_shape(self):
        fields = {"id", "name", "country", "level", "geo", "year", "minutes", "times", "energyNotSupplied", "definition", "source"}
        self.assertTrue(all(set(r) == fields for r in self.d["areas"]))
        self.assertTrue(all({"id", "name", "url", "licence", "credit"} <= set(s) for s in self.d["sources"]))
        self.assertEqual({s["id"] for s in self.d["sources"]}, {r["source"] for r in self.d["areas"]})
        self.assertEqual(set(self.d["definitions"]), {r["definition"] for r in self.d["areas"]})

    def test_areas_only(self):
        self.assertEqual({r["level"] for r in self.d["areas"]}, {"country", "county", "municipality", "grid company", "state"})

    def test_every_code_has_an_outline_and_every_outline_is_used(self):
        used = {r["geo"] for r in self.d["areas"] if r["geo"]}
        self.assertEqual(used - O.outlines(), set())
        drawn = [f["properties"]["id"] for c in MAPS for f in self.outlines(c)["features"]]
        self.assertEqual(len(drawn), len(set(drawn)))
        self.assertEqual({r["geo"] for r in self.d["areas"] if r["geo"] and r["level"] != "country"}, set(drawn))
        self.assertEqual({r["level"] for r in self.d["areas"] if r["geo"] is None}, {"grid company", "country"})
        self.assertEqual({r["id"] for r in self.d["areas"] if r["geo"] is None and r["level"] == "country"}, {"MT"})

    def test_outline_and_row_are_the_same_place(self):
        names = {f["properties"]["id"]: f["properties"] for c in MAPS for f in self.outlines(c)["features"]}
        for r in self.d["areas"]:
            if r["geo"] in names:
                p = names[r["geo"]]
                self.assertEqual(p["name"], r["name"])
                if r["level"] == "county":
                    self.assertEqual(p["code"], r["id"])
                if r["country"] == "NO":
                    self.assertTrue(p["from"] <= r["year"] <= (p["to"] or 9999))

    def test_outlines_are_light_valid_and_credited(self):
        for country, x0, y0, x1, y1 in (("se", 10, 55, 25, 70), ("us", -180, 18, 180, 72), ("no", 4, 57, 32, 72), ("no-companies", 4, 57, 32, 72)):
            path = ROOT / f"data/world-map/outage-areas-{country}-v1.json"
            self.assertLess(len(gzip.compress(path.read_bytes())), 500_000)
            d = self.outlines(country)
            self.assertTrue(all(s[k] for s in d["sources"] for k in ("name", "url", "licence", "credit")))
            for f in d["features"]:
                self.assertTrue(f["geometry"]["coordinates"])
                for ring in (r for p in f["geometry"]["coordinates"] for r in p):
                    self.assertGreater(len(ring), 3)
                    self.assertEqual(ring[0], ring[-1])
                    self.assertTrue(all(x0 <= x <= x1 and y0 <= y <= y1 for x, y in ring))

    def test_known_places_fall_in_the_right_area(self):
        def at(country, x, y):
            def inside(ring):
                return sum((a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] for a, b in zip(ring, ring[1:])) % 2
            return {f["properties"]["id"] for f in self.outlines(country)["features"] if any(sum(map(inside, p)) % 2 for p in f["geometry"]["coordinates"])}
        self.assertEqual(at("no", 10.40, 63.40), {"NO-2019-50", "NO-2020-50", "NO-2024-50"})
        self.assertEqual(at("no", 10.75, 59.95), {"NO-2019-03", "NO-2020-03", "NO-2024-03"})
        for x, y, name in ((10.75, 59.95, "elvia-as"), (10.40, 63.40, "tensio-ts-as"), (11.384, 62.575, "roros-e-verk-nett-as"), (7.95, 58.18, "glitre-nett-sor"),
                           (10.20, 59.75, "glitre-nett-ost"), (10.95, 59.23, "norgesnett-as"), (8.63, 59.486, "telemark-nett-as")):
            self.assertEqual(at("no-companies", x, y), {"NO-company-" + name})
        for x, y in ((8.94, 60.72), (10.25, 60.17), (11.345, 59.427)):      # Gol, Hønefoss and Rakkestad: old borders not known, so grey
            self.assertEqual(at("no-companies", x, y), set())
        self.assertEqual(at("se", 17.5, 65.53), {"SE-2422"})
        self.assertEqual(at("us", -97.74, 30.27), {"US-TX"})

    def test_scales(self):
        for definition, scale in self.d["scales"].items():
            self.assertIn(definition, self.d["definitions"])
            self.assertEqual(len(scale["colours"]), 5)
            self.assertLess(len(scale["label"]), 60)
            for unit in ("minutes", "times"):
                self.assertEqual(scale[unit], sorted(set(scale[unit])))
                self.assertEqual(len(scale[unit]), 4)
        drawn = {r["definition"] for r in self.d["areas"] if r["geo"] and r["level"] != "country"}
        self.assertLessEqual(drawn, set(self.d["scales"]))
        both = [json.dumps([s["colours"], s["minutes"]]) for s in self.d["scales"].values()]
        self.assertEqual(len(both), len(set(both)))        # no two definitions share a scale

    def test_one_definition_belongs_to_one_kind_of_area(self):
        for definition in self.d["definitions"]:
            levels = {r["level"] for r in self.d["areas"] if r["definition"] == definition} - {"country"}
            self.assertLessEqual(len(levels), 1, definition)

    def test_known_published_values(self):
        norway = self.pick("NO", 2025, "no-long-all")
        self.assertEqual((norway["minutes"], norway["times"], norway["energyNotSupplied"]), (211.6, 2.0, 4633 + 19222))
        self.assertEqual(self.pick("NO-50", 2025, "no-long-all")["minutes"], 681.3)
        self.assertEqual(self.pick("SE", 2024, "ceer-unplanned-all")["minutes"], 63.12)
        self.assertEqual(self.pick("DE", 2024, "ceer-unplanned-normal")["minutes"], 7.48)
        self.assertEqual(self.pick("US-TX", 2024, "us-all")["minutes"], 1270.6)       # EIA Table 11.3
        self.assertEqual(self.pick("US-WY", 2025, "us-normal")["minutes"], 104.7)     # EIA Table 11.3

    def test_whole_countries_are_covered(self):
        for year in range(2016, 2026):
            self.assertEqual(sum(r["definition"] == "se-long-unplanned" and r["year"] == year for r in self.d["areas"]), 290)
        for year in range(2019, 2026):
            self.assertEqual(sum(r["definition"] == "us-all" and r["year"] == year for r in self.d["areas"]), 51)

    def test_copied_norwegian_numbers(self):
        N.check()
        good = N.YEARS[2025]
        try:
            N.YEARS[2025] = good.replace("681.3", "618.3")
            with self.assertRaises(ValueError):
                N.check()
            N.YEARS[2025] = good.replace("8202", "8022")
            with self.assertRaises(ValueError):
                N.check()
        finally:
            N.YEARS[2025] = good

    def test_copied_norwegian_companies(self):
        NC.check()
        national = {r[0]: r[3:6] for r in N.rows() if not r[1]}
        for year, name, times, minutes, _, per_cut, _ in NC.rows():
            if not name:        # the average printed under the company table is the one under the county table
                self.assertEqual((times, minutes, per_cut), national[year])
        good = NC.YEARS[2025]
        try:
            for wrong in (good.replace("1226.9", "1262.9"), good + "\nX|1.0|1.0|1.0|1.0|1.0", good.replace("BKK AS", "ALUT AS")):
                NC.YEARS[2025] = wrong
                with self.assertRaises(ValueError):
                    NC.check()
        finally:
            NC.YEARS[2025] = good

    def test_norwegian_companies_in_the_file(self):
        rows = [r for r in self.d["areas"] if r["definition"] == "no-long-all-company"]
        self.assertEqual([sum(r["year"] == y for r in rows) for y in range(2019, 2026)], [105, 99, 96, 91, 86, 85, 80])
        self.assertEqual(len({r["id"] for r in rows}), len({r["name"] for r in rows}))        # no two names share a code
        self.assertEqual({(r["level"], r["source"]) for r in rows}, {("grid company", "nve")})
        self.assertEqual({r["name"] for r in rows if r["year"] == 2025 and r["geo"] is None}, O.companies.NOT_DRAWN)
        self.assertEqual({(r["year"], r["geo"] == r["id"]) for r in rows if r["geo"]}, {(2025, True)})       # today's areas are not used for earlier years
        self.assertEqual(self.pick("NO-company-roros-e-verk-nett-as", 2025, "no-long-all-company")["minutes"], 1226.9)

    def test_validator_refuses(self):
        for change in (dict(minutes=-1), dict(minutes=True), dict(source="x"), dict(definition="x"), dict(year=1900), dict(minutes=None, times=None)):
            d = copy.deepcopy(self.d)
            d["areas"][0].update(change)
            with self.assertRaises(ValueError):
                O.validate(d)
        d = copy.deepcopy(self.d)
        d["areas"].append(d["areas"][0])
        with self.assertRaises(ValueError):
            O.validate(d)


class Reading(unittest.TestCase):
    def test_missing_is_not_zero(self):
        self.assertEqual([O.number(v, 2) for v in (",5", "3921,87", ".", "", None, 0, "0")], [.5, 3921.87, None, None, None, 0, 0])

    def test_swedish_row(self):
        r = {"\ufeffyear": "2019", "municipality_id": "188", "municipality": "Norrtälje", "saidi_unpl_gt3min_all": "3899,49", "saifi_unpl_gt3min_all": "4,44"}
        out = O.swedish([r, dict(r, municipality=" ")])
        self.assertEqual([(x["id"], x["year"], x["minutes"], x["times"]) for x in out], [("SE-0188", 2019, 3899.5, 4.44)])

    def test_finnish_hours_become_minutes(self):
        out = O.finnish(2025, [["", "(3.8) x", "(3.7) x"], [None, "2025", "2025"], ["Åbo Nät Oy", 1.5, .5], ["Tom Oy", "", None]])
        self.assertEqual([(x["id"], x["minutes"], x["times"]) for x in out], [("FI-abo-nat-oy", 30, 1.5), ("FI-tom-oy", None, None)])
        with self.assertRaises(ValueError):
            O.finnish(2025, [["", "(3.8) x"], ["A", 1]])

    def test_ceer_blank_years_stay_blank(self):
        words = [(700, 91, "Country"), (697, 147, "2019"), (697, 213, "2020"), (697, 279, "2021"), (684, 102, "12"), (680, 91, "EL"), (680, 213, "1,019.60"), (664, 91, "KS*"), (661, 147, "5"), (661, 279, "7.5")]
        self.assertEqual(O.ceer_table(words), {("EL", 2020): 1019.6, ("KS", 2019): 5, ("KS", 2021): 7.5})

    def test_us_state_is_weighted_by_customers(self):
        head = ["Data Year", "Utility Number", "Utility Name", "State"] + ["SAIDI", "SAIFI"] * 3 + ["Number of Customers"] + ["SAIDI", "SAIFI"] * 2 + ["Number of Customers"]
        lines = [[2025, 1, "A", "TX", 100, 1, 50, ".", ".", ".", 300, ".", ".", ".", ".", "."], [2025, 2, "B", "TX", ".", ".", ".", ".", ".", ".", ".", 200, 2, 60, 1, 100]]
        out = {(r["id"], r["definition"]): (r["minutes"], r["times"]) for r in O.american(2025, [["x"], head] + lines)}
        self.assertEqual(out["US-TX", "us-all"], (125, 1.25))
        self.assertEqual(out["US-TX", "us-normal"], (52.5, 1))
        self.assertEqual(out["US-OK", "us-all"], (None, None))

    def test_empty_rows_are_left_out(self):
        rows = [O.row("FI-a", "A", "FI", "grid company", 2025, None, None, "fi-mv-unplanned", "energiavirasto"), O.row("NO", "Norway", "NO", "country", 2025, 1, 1, "no-long-all", "nve")]
        self.assertEqual([(r["id"], r["geo"]) for r in O.build(rows)["areas"]], [("NO", "NO")])

    def test_rank_match(self):
        self.assertAlmostEqual(O.rank_match([1, 2, 3, 4], [10, 20, 30, 40]), 1)
        self.assertAlmostEqual(O.rank_match([1, 2, 3, 4], [4, 3, 2, 1]), -1)


if __name__ == "__main__":
    unittest.main()
