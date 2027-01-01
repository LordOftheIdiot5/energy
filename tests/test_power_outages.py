"""Power cuts now: how each company's feed is read (on small real samples), what happens when one fails, and the privacy rules."""
import copy
import datetime as dt
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import power_outages as po  # noqa: E402

SAMPLES = ROOT / "tests/fixtures/power-outages"
FILE = ROOT / "data/outages-live-v1.json"
NOW = dt.datetime(2026, 12, 23, 16, 30, tzinfo=po.UTC)


def saved(ident):
    return {name: (SAMPLES / f"{ident}-{name}.txt").read_text(encoding="utf-8") for name in po.SOURCES[ident]["ask"]}


def tensio_answers(now=(), planned=()):
    base = {"num_ab": 20, "num_ab_regained": 0, "starttime": 1798041600000, "timelimit": 1798052400000, "municipal_txt": "INDRE FOSEN", "reason_txt": None, "type_txt": "Driftsforstyrrelse"}
    page = lambda rows: json.dumps({"features": [{"attributes": {**base, **r}} for r in rows]})
    return {"ts-now": page(now), "ts-planned": page(planned), "tn-now": page([]), "tn-planned": page([])}


def more_answers(ident, now=(), planned=()):
    """Elvia, Arva, Linja and Finland. Made here; no real cut is kept in the tests."""
    page = lambda base, rows: json.dumps({"features": [{"attributes": {**base, **r}} for r in rows]})
    if ident == "finland":
        firms = [{"name": f"Company {i} Oy", "customers": 1000, "working": i > 0, "message": ""} for i in range(60)]
        return {"summary": json.dumps({"timestamp": 1798043100000, "companies": firms, "areas": list(now)})}
    if ident == "elvia":
        return {"all": page({"kommune": "Ringsaker", "antallkunder": 20, "avbruddstype": "Unplanned", "statusavbrudd": "deenergized", "utkoblingstart": 1798041600000, "utkoblingslutt": 1798052400000, "geoevent_receivedtime": 1798043100000}, now)}
    base = {"STARTTIME": 1798041600000, "TIMELIMIT": 1798052400000, "MUNICIPAL_TXT": "TROMSØ", "TYPE_TXT": "Driftsforstyrrelse", "STATE_TXT": "Pågående", "NUM_AB": 20}
    return {"now": page(base, now), "planned": page({**base, "TYPE_TXT": "Utkobling", "STATE_TXT": "Godkjent", "NUM_AB": 0}, planned)}


def eredes_answers(*rows):
    base = {"municipality": "Vila Nova de Gaia", "startdatetime": "2026-12-24T09:00:29", "enddatetime": "2026-12-24T11:00:29", "updatedatetime": "2026-12-23", "interrupcao_programada": 1}
    return {"planned": json.dumps([{**base, **r} for r in rows])}


class Portugal(unittest.TestCase):
    """E-REDES: planned cuts only, by municipality."""
    SEEN = "2026-12-23T16:30:00Z"

    def file(self, answer):
        return po.collect(lambda i: tensio_answers() if i == "tensio" else answer if i == "e-redes" else saved(i), NOW)

    def test_asks_only_for_what_is_shown(self):
        for never in ("zipcode", "parish"):
            self.assertNotIn(never, po.PORTUGAL["ask"]["planned"])

    def test_rows(self):
        made, cuts = po.eredes(eredes_answers({}, {}, {"municipality": "Rua 4"}, {"startdatetime": "2026-12-20T09:00:00", "enddatetime": "2026-12-20T11:00:00"},
                                              {"municipality": "Braga", "startdatetime": "2027-07-01T09:00:00", "enddatetime": "2027-07-01T10:00:00"}), self.SEEN)
        self.assertEqual(made, "2026-12-23")
        self.assertEqual([(c["municipality"], c["start"]) for c in cuts], [(None, "2026-12-24T09:00:00Z"), ("Vila Nova de Gaia", "2026-12-24T09:00:00Z"), ("Braga", "2027-07-01T08:00:00Z")])

    def test_file(self):
        doc = self.file(eredes_answers({}))
        po.validate(doc)
        self.assertEqual((doc["portugal"]["status"], len(doc["portugal"]["planned"])), ("ok", 1))
        for change in ({"zipcode": "2925-393"}, {"municipality": "Rua 4"}, {"expectedEnd": "2026-12-24T08:00:00Z"}):
            bad = copy.deepcopy(doc)
            bad["portugal"]["planned"][0].update(change)
            with self.assertRaises(ValueError):
                po.validate(bad)

    def test_empty_old_or_changed_is_not_no_cuts(self):
        for answer in (eredes_answers(), eredes_answers({"updatedatetime": "2026-12-18"}), eredes_answers({"interrupcao_programada": 0}), {"planned": '{"error_code":"x"}'}):
            doc = self.file(answer)
            po.validate(doc)
            self.assertEqual((doc["portugal"]["status"], doc["portugal"]["readAt"], doc["portugal"]["planned"]), ("failed", None, []))
            self.assertTrue(all(s["status"] == "ok" for s in doc["sources"]) and doc["norway"]["status"] == "ok", "the others are not touched")


class NorwayMoreAndFinland(unittest.TestCase):
    def setUp(self):                    # Finland is off; its reader stays tested, for the day it may be asked again
        po.FINLAND_ON = True
        self.addCleanup(setattr, po, "FINLAND_ON", False)

    SEEN = "2026-12-23T16:30:00Z"

    def file(self, **given):
        def answers(i):
            if i in given and given[i] is None:
                raise OSError("403")
            return given.get(i) or (tensio_answers() if i == "tensio" else eredes_answers({}) if i == "e-redes" else saved(i) if i in po.SOURCES else more_answers(i))
        return po.collect(answers, NOW)

    def test_asks_only_for_what_is_shown(self):
        for n in po.NORWAY_MORE:
            for url in n["ask"].values():
                self.assertIn("returnGeometry=false", url)
                for never in ("EVENTID", "nettstasjon", "postnummer", "poststed", "MIDPOINT", "CUSTOMER_WEB_TEXT", "outFields=*", "/MapServer/1", "/FeatureServer/1"):
                    self.assertNotIn(never, url)
                for never in ("glitrenett", "fagne", "lyse"):       # their robots.txt says no, or there is no municipality
                    self.assertNotIn(never, url)

    def test_arva_and_linja(self):
        later = {"STARTTIME": 1798441200000, "TIMELIMIT": 1798455600000}
        now, planned = po.volue(more_answers("arva", [{}, {"NUM_AB": 3}], [later, {}, {"TIMELIMIT": None}, {"TIMELIMIT": 1798042000000}]), self.SEEN)
        self.assertEqual(sorted((o["municipality"], o["customers"] or 0, o["few"]) for o in now), [("Tromsø", 0, True), ("Tromsø", 20, False)], "a planned cut that is in both lists, is over or has no end is not counted again")
        self.assertEqual([(o["kind"], o["customers"], o["start"]) for o in planned], [("planned", None, "2026-12-28T07:00:00Z")])
        for odd in ({"STATE_TXT": "Noe nytt"}, {"TYPE_TXT": "x"}, {"STARTTIME": None}):
            with self.assertRaises(ValueError):
                po.volue(more_answers("arva", [odd]), self.SEEN)

    def test_elvia_adds_the_substations_of_one_cut(self):
        now, planned = po.elvia(more_answers("elvia", [{"antallkunder": 2}, {"antallkunder": 7}, {"kommune": "Gran", "antallkunder": 3}, {"kommune": "Moss", "antallkunder": None}, {"statusavbrudd": "energized"},
                                                       {"avbruddstype": "Planned", "utkoblingstart": 1798441200000, "utkoblingslutt": 1798455600000}]), self.SEEN)
        self.assertEqual([(o["municipality"], o["customers"], o["few"]) for o in now], [("Gran", None, True), ("Moss", None, False), ("Ringsaker", 9, False)])
        self.assertEqual([(o["kind"], o["customers"]) for o in planned], [("planned", 20)])
        for odd in ({"statusavbrudd": "ny"}, {"geoevent_receivedtime": 1798000000000}):
            with self.assertRaises(ValueError):
                po.elvia(more_answers("elvia", [odd]), self.SEEN)

    def test_finland(self):
        areas = [{"name": "Lohja", "total": 1, "fault": 1}, {"name": "Espoo", "total": 40, "fault": 10}, {"name": "Oulu", "total": 0, "fault": 0}]
        as_of, out, silent = po.finland(more_answers("finland", areas), self.SEEN)
        self.assertEqual(out, [{"municipality": "Espoo", "customers": 40, "few": False, "kind": "both"}, {"municipality": "Lohja", "customers": None, "few": True, "kind": "fault"}])
        self.assertEqual((as_of, silent), ("2026-12-23T16:25:00Z", ["Company 0 Oy"]))
        doc = json.loads(more_answers("finland")["summary"])
        for odd in ({"timestamp": 1798000000000}, {"companies": doc["companies"][:5]}, {"companies": [{**c, "working": False} for c in doc["companies"]]}):
            with self.assertRaises(ValueError):
                po.finland({"summary": json.dumps({**doc, **odd})}, self.SEEN)

    def test_file(self):
        doc = self.file(elvia=more_answers("elvia", [{}]), arva=None, finland=more_answers("finland", [{"name": "Lohja", "total": 1, "fault": 1}]))
        po.validate(doc)
        self.assertEqual([(n["id"], n["status"], len(n["now"])) for n in doc["norwayMore"]], [("elvia", "ok", 1), ("arva", "failed", 0), ("linja", "ok", 0)], "one that refuses does not touch the others")
        self.assertEqual((doc["norway"]["status"], doc["finland"]["status"]), ("ok", "ok"))
        for path, change in ((("norwayMore", 0, "now", 0), {"customers": 3}), (("norwayMore", 0, "now", 0), {"lon": 10.4}), (("finland", "areas", 0), {"customers": 1}), (("finland", "areas", 0), {"municipality": "Katu 4"})):
            bad = copy.deepcopy(doc)
            row = bad
            for k in path:
                row = row[k]
            row.update(change)
            with self.assertRaises(ValueError):
                po.validate(bad)
        failed = self.file(finland=None)
        po.validate(failed)
        self.assertEqual((failed["finland"]["status"], failed["finland"]["areas"]), ("failed", []))


class Norway(unittest.TestCase):
    """Tensio: by municipality only. The rows are made here; no real cut is kept in the tests."""
    SEEN = "2026-12-23T16:30:00Z"

    def test_asks_only_for_what_is_shown(self):
        self.assertEqual(len(po.NORWAY["ask"]), 4)
        for url in po.NORWAY["ask"].values():
            self.assertIn("returnGeometry=false", url)
            for never in ("eventid", "original_wkt", "user", "customer_web_text", "outFields=*", "/1/", "/3/"):
                self.assertNotIn(never, url)

    def test_rows(self):
        later = {"num_ab": 0, "starttime": 1798441200000, "timelimit": 1798455600000, "type_txt": "Utkobling", "municipal_txt": "Rennebu", "reason_txt": "Reparasjon"}
        now, planned = po.tensio(tensio_answers([{}, {"num_ab": 3, "reason_txt": "Hos Ola Nordmann"}, {"num_ab": 0, "num_ab_regained": 40}, {"municipal_txt": None}], [later]), self.SEEN)
        self.assertEqual([o["customers"] for o in now].count(20), 2)
        few = [o for o in now if o["few"]]
        self.assertEqual([(o["customers"], o["cause"]) for o in few], [(None, None)], "fewer than five is not a number, and free text is not kept")
        self.assertEqual({o["municipality"] for o in now}, {"Indre Fosen", None})
        self.assertEqual(planned, [{"kind": "planned", "municipality": "Rennebu", "customers": None, "few": False, "start": "2026-12-28T07:00:00Z", "expectedEnd": "2026-12-28T11:00:00Z", "cause": "repair"}])

    def test_file(self):
        doc = po.collect(lambda i: tensio_answers([{}], []) if i == "tensio" else saved(i), NOW)
        po.validate(doc)
        self.assertEqual((doc["norway"]["status"], len(doc["norway"]["now"]), doc["norway"]["readAt"]), ("ok", 1, self.SEEN))
        for change in ({"customers": 3}, {"lon": 10.4}, {"municipality": "Street 4"}, {"cause": "Hos Ola"}):
            bad = copy.deepcopy(doc)
            bad["norway"]["now"][0].update(change)
            with self.assertRaises(ValueError):
                po.validate(bad)

    def test_a_refusal_or_an_error_is_not_no_cuts(self):
        def refused(i):
            if i == "tensio":
                raise OSError("403")
            return saved(i)
        broken = lambda i: {**tensio_answers(), "tn-now": '{"error":{"code":500}}'} if i == "tensio" else saved(i)
        for answers in (refused, broken):
            doc = po.collect(answers, NOW)
            po.validate(doc)
            self.assertEqual((doc["norway"]["status"], doc["norway"]["readAt"]), ("failed", None))
            self.assertTrue(all(s["status"] == "ok" for s in doc["sources"]), "the UK is not touched")


class Helpers(unittest.TestCase):
    def test_districts_never_a_full_postcode(self):
        self.assertEqual(po.districts(["TN18 4AB", "TN17 2", "TN17", "SW1P 2AA", "nonsense", None]), "SW1P, TN17, TN18")
        self.assertEqual(po.districts(["LU49JY", "S36  1DQ", "M11AA"]), "LU4, M1, S36")
        self.assertEqual(po.districts([f"HA{n} 1AA" for n in range(1, 10)]), "HA1, HA2, HA3, HA4 and 5 more")

    def test_times(self):
        self.assertEqual(po.when("2026-12-23T16:00:00", po.UK), "2026-12-23T16:00:00Z")
        self.assertEqual(po.when("2026-07-23T16:00:00", po.UK), "2026-07-23T15:00:00Z", "summer time")
        self.assertEqual(po.when("2026-07-23T16:00:00.12+00:00", po.UK), "2026-07-23T16:00:00Z")
        self.assertIsNone(po.when(""))

    def test_zero_is_not_counted_yet(self):
        self.assertEqual([po.number("0", "18"), po.number(0, None), po.number("", "0"), po.number(4, 9)], [18, None, None, 4])

    def test_few_homes_get_a_rough_place(self):
        few, many = (po.outage("ssen", "1", False, ["SP11 1AA"], -1.50797, 51.25007, n, "s", None) for n in (1, 50))
        self.assertEqual((few["lon"], few["lat"], few["precision"]), (-1.5, 51.3, "region"))
        self.assertEqual((many["lon"], many["lat"], many["precision"]), (-1.51, 51.25, "postcode district"))
        with self.assertRaises(ValueError):
            po.outage("ssen", "1", False, [], 51.2, -1.5, 50, "s", None)


class Companies(unittest.TestCase):
    def read(self, ident):
        as_of, rows = po.READ[ident](saved(ident))
        self.assertTrue(as_of.startswith("2026-12-23T16:1"))
        return {o["id"].split(":")[1]: o for o in rows}

    def test_uk_power_networks(self):
        d = self.read("ukpn")
        self.assertEqual(set(d), {"INCD-655896-Z", "INCD-474225-G", "INCD-474207-G", "INCD-474159-G"}, "no restored cuts and no group rows")
        self.assertIsNone(d["INCD-655896-Z"]["customers"], "15 people called, so zero is not a count")
        self.assertEqual((d["INCD-474225-G"]["customers"], d["INCD-474225-G"]["place"]), (64, "TN17, TN18"))
        self.assertIsNotNone(d["INCD-474207-G"]["lon"], "takes the point of its group")

    def test_northern_powergrid(self):
        d = self.read("npg")
        self.assertEqual(set(d), {"INCD-851249-A", "INCD-851558-A", "INCD-851501-A"}, "one per cut, and none where every postcode has power again")
        self.assertEqual((d["INCD-851558-A"]["customers"], d["INCD-851249-A"]["place"]), (75, "TS18"))
        self.assertTrue(d["INCD-851558-A"]["place"], "two spaces inside the postcode")

    def test_national_grid(self):
        d = self.read("nged")
        self.assertEqual({k: o["customers"] for k, o in d.items()}, {"INCD-122145-l": 106, "INCD-122159-l": 18, "INCD-122092-l": 1})
        self.assertEqual((d["INCD-122145-l"]["expectedEnd"], d["INCD-122159-l"]["expectedEnd"]), ("2026-12-23T17:00:00Z", None))

    def test_ssen(self):
        d = self.read("ssen")
        self.assertEqual({k: (o["kind"], o["customers"]) for k, o in d.items()}, {"UR1463": ("fault", 358), "UR1435": ("fault", 3), "255910": ("planned", 1)})


class California(unittest.TestCase):
    """The rows are made up in the shape of the feed; nothing of the real feed is kept here."""
    def read(self, change=lambda d: None):
        raw = saved("caloes")
        doc = json.loads(raw["rows"])
        change(doc)
        return {o["id"].split(":")[1]: o for o in po.caloes({**raw, "rows": json.dumps(doc)})[1]}

    def test_rows(self):
        d = self.read()
        self.assertEqual(set(d), {"SCE-1", "SCE-2", "SCE-3", "PGE-4", "PGE-5", "SMUD-6"}, "nothing that is restored")
        self.assertEqual((d["SCE-2"]["kind"], d["SCE-2"]["place"], d["SCE-2"]["precision"], d["SCE-2"]["customers"]), ("planned", "San Bernardino County", "point", 300))
        self.assertEqual((d["SCE-3"]["precision"], d["SCE-3"]["lon"]), ("region", -117.8))
        self.assertIsNone(d["PGE-5"]["customers"], "zero on an open outage")

    def test_each_company_has_its_own_clock(self):
        d = self.read()
        self.assertEqual(d["PGE-4"]["start"], "2026-12-23T11:00:00Z")
        self.assertEqual(d["SCE-1"]["start"], "2026-12-23T09:00:00Z", "01:00 in California")
        self.assertEqual((d["SMUD-6"]["start"], d["SMUD-6"]["expectedEnd"]), (None, None), "clock not known")

    def test_times_that_cannot_be_right_are_left_out(self):
        def later(doc):
            doc["features"][0]["attributes"]["StartDate"] += 9 * 3600_000
        d = self.read(later)
        self.assertEqual({d[k]["start"] for k in d if k.startswith("SCE")}, {None})
        self.assertIsNotNone(d["PGE-4"]["start"])

    def test_a_cut_off_answer_is_refused(self):
        with self.assertRaises(ValueError):
            self.read(lambda doc: doc.update(exceededTransferLimit=True))

    def test_it_is_off_and_not_even_asked(self):
        asked = []
        doc = po.collect(lambda ident: asked.append(ident) or (tensio_answers() if ident == "tensio" else eredes_answers({}) if ident == "e-redes" else saved(ident) if ident in po.SOURCES else more_answers(ident)), NOW)
        self.assertEqual(asked, ["ukpn", "npg", "nged", "ssen", "tensio", "elvia", "arva", "linja", "e-redes"], "Finland refuses us, so it is not asked either")
        self.assertNotIn("finland", doc)
        po.validate(doc)
        for d in (doc, json.loads(FILE.read_text(encoding="utf-8"))):
            self.assertEqual({s["country"] for s in d["sources"]}, {"GB"})
            self.assertFalse([o for o in d["outages"] if o["source"] == "caloes"])
            self.assertEqual([x["why"] for x in d["notRead"] if "PG&E" in x["area"]], ["Not used: the feed states no permission to reuse it."])

    def test_it_can_be_switched_on_alone(self):
        s = po.SOURCES["caloes"]
        s["on"] = True
        self.addCleanup(s.update, on=False)
        doc = po.collect(saved, NOW)
        po.validate(doc)
        self.assertEqual(len([o for o in doc["outages"] if o["source"] == "caloes"]), 6)


class File(unittest.TestCase):
    def collect(self, change=lambda ident, raw: raw, now=NOW):
        return po.collect(lambda ident: change(ident, saved(ident)), now)

    def status(self, doc):
        return {s["id"]: s["status"] for s in doc["sources"]}

    def test_all_is_well(self):
        doc = self.collect()
        po.validate(doc)
        self.assertEqual(set(self.status(doc).values()), {"ok"})
        self.assertEqual(doc["goodUntil"], "2026-12-23T17:30:00Z")

    def test_a_source_that_fails_has_no_outages_and_says_so(self):
        def silent(ident, raw):
            if ident == "nged":
                raise OSError("no answer")
            return {**raw, "rows": raw["rows"].replace("isaffected", "affected")} if ident == "npg" else raw
        doc = self.collect(silent)
        po.validate(doc)
        self.assertEqual(self.status(doc), {"ukpn": "ok", "npg": "failed", "nged": "failed", "ssen": "ok"})
        self.assertEqual({o["source"] for o in doc["outages"]}, {"ukpn", "ssen"})

    def test_a_feed_that_stands_still_is_stopped(self):
        doc = self.collect(now=NOW + dt.timedelta(hours=4))
        self.assertEqual((set(self.status(doc).values()), doc["outages"]), ({"stopped"}, []))
        self.assertTrue(all(s["asOf"] for s in doc["sources"]))

    def test_an_empty_answer_without_a_time_is_not_no_outages(self):
        doc = self.collect(lambda i, raw: {**raw, "rows": raw["rows"].splitlines()[0]} if i == "nged" else raw)
        self.assertEqual(self.status(doc)["nged"], "failed")

    def test_planned_work_counts_from_its_start(self):
        later = lambda i, raw: {**raw, "rows": raw["rows"].replace("2026-02-08T09:00:00Z", "2026-12-24T09:00:00Z")} if i == "ssen" else raw  # noqa: E731
        self.assertNotIn("ssen:255910", {o["id"] for o in self.collect(later)["outages"]})
        self.assertIn("ssen:255910", {o["id"] for o in self.collect()["outages"]})

    def test_the_build_refuses_a_bad_file(self):
        good = self.collect()
        for change in ({"place": "TN17 9ZZ"}, {"customers": 0}, {"lon": -1.23456}, {"kind": "x"}, {"start": "today"}, {"source": "gone"}):
            bad = copy.deepcopy(good)
            bad["outages"][0].update(change)
            with self.assertRaises((ValueError, TypeError), msg=change):
                po.validate(bad)

    def test_the_published_file(self):
        doc = json.loads(FILE.read_text(encoding="utf-8"))
        po.validate(doc)
        self.assertTrue(doc["notRead"], "areas we cannot read are named")

    def test_a_file_left_behind_by_failed_runs_runs_out(self):
        """When later runs fail before they write, the last file stays on the branch. Its own goodUntil must end it within the hour, whatever is in it."""
        doc = self.collect()
        made, until = (dt.datetime.fromisoformat(doc[k].replace("Z", "+00:00")) for k in ("generatedAt", "goodUntil"))
        self.assertEqual((made, until - made), (NOW, dt.timedelta(hours=1)))
        for far in ("2026-12-23T17:30:01Z", "2027-12-23T16:30:00Z", doc["generatedAt"]):
            with self.assertRaises(ValueError, msg=far):
                po.validate({**doc, "goodUntil": far})

    def test_when_nothing_answers_the_new_file_has_no_outages(self):
        def silent(ident, raw):
            raise OSError("no answer")
        doc = self.collect(silent)
        po.validate(doc)
        self.assertEqual((set(self.status(doc).values()), doc["outages"], doc["generatedAt"]), ({"failed"}, [], "2026-12-23T16:30:00Z"))

    def test_the_job_writes_only_to_its_own_branch(self):
        text = (ROOT / ".github/workflows/power-outages.yml").read_text(encoding="utf-8")
        code = "\n".join(line for line in text.splitlines() if not line.strip().startswith("#"))
        self.assertEqual([line.strip() for line in code.splitlines() if "git push" in line], ['git push --force origin "$commit:refs/heads/live-outages"'])
        self.assertEqual(code.count("contents: write"), 1)
        self.assertNotRegex(code, "git (commit |merge|checkout|switch)|gh (pr|api|release)|schedule:")
        self.assertLess(code.index("test -s"), code.index("git push"), "no file, no push")

    def test_the_site_build_checks_it(self):
        text = (ROOT / "scripts/build_public_site.py").read_text(encoding="utf-8")
        self.assertIn("validate_outages(load(cuts))", text)


if __name__ == "__main__":
    unittest.main()
