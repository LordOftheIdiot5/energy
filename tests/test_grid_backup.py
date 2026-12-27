import copy, json, sys, tempfile, unittest, urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import europe_grid as g
import grid_backup as b
from test_europe_grid import NOW, FakeClock, power

GROUPS = list(g.GROUPS)
TYPES = {"B01": 500.0, "B02": 4000.0, "B04": 3000.0, "B10": 200.0, "B11": 1000.0, "B14": 5000.0, "B16": 0.0,
         "B17": 100.0, "B18": 1500.0, "B19": 3000.0}


def hour(back):   # `back` whole hours before 07:00 UTC, NOW being 07:40
    return b._iso(datetime(2026, 12, 21, 7, tzinfo=timezone.utc) - timedelta(hours=back))


def document(newest=2, areas=None, load=20000.0, types=TYPES, generated=None):
    """Whole hours up to `newest` hours before 07:00."""
    hours = [hour(n) for n in range(newest + 23, newest - 1, -1)]
    one = {"load": {"status": "ok", "hourly": [[h, load] for h in hours]},
           "generation": {"status": "ok", "types": {p: {"name": p, "hourly": [[h, v] for h in hours]} for p, v in types.items()}}}
    names = areas or [a for c in b.COUNTRIES.values() for a in c]
    return {"schemaVersion": 1, "source": b.PROVIDER, "units": "MW", "generated": generated or "2026-12-21T07:36:00Z",
            "areas": {a: copy.deepcopy(one) for a in names}}


def series(doc, area, kind):
    return doc["areas"][area]["load"]["hourly"] if kind == "load" else doc["areas"][area]["generation"]["types"][kind]["hourly"]


def project(doc, code="FR", now=NOW):
    return b.project(doc, code, GROUPS, g.HOURLY_FIELDS, now)


def main_row(back):
    return {"latest": {"timeUtc": hour(back)}}


def choose(main, previous=None, doc=None, now=NOW):
    return b.choose(main, (previous or {}).get("countries"), doc, b.COUNTRIES, lambda d, c: b.project(d, c, GROUPS, g.HOURLY_FIELDS, now), now)


def with_flows(doc, newest=2, **own):
    """Every border: 300 MW from the first area to the second, the other direction not reported. own: "FR>BE" as FR_BE."""
    hours = [hour(n) for n in range(newest + 23, newest - 1, -1)]
    doc["flows"] = {x: {"from": x.split(">")[0], "to": x.split(">")[1], "aToB": {"hourly": [[h, 300.0] for h in hours]},
                        "bToA": {"hourly": []}} for v in b.LINKS.values() for x in v}
    for name, change in own.items():
        doc["flows"][name.replace("_", ">")].update(change)
    return doc


class FlowTests(unittest.TestCase):
    def test_import_is_positive_on_both_sides_and_links_of_a_border_are_added(self):
        d = with_flows(document())
        se, no, de, at = (b.project_flows(d, c, NOW)["latest"] for c in ("SE", "NO", "DE", "AT"))
        self.assertEqual(no["byNeighbourMw"]["SE"], -600)    # SE3>NO1 in, three links out
        self.assertEqual(se["byNeighbourMw"]["NO"], 600)
        self.assertEqual(de["byNeighbourMw"]["AT"], -300)    # DE-LU is Germany
        self.assertEqual(at["byNeighbourMw"]["DE"], 300)
        self.assertEqual(at["netImportMw"], round(sum(at["byNeighbourMw"].values()), 1))

    def test_both_directions_are_netted(self):
        d = with_flows(document(), CH_AT={"bToA": {"hourly": [[hour(2), 1000.0]]}})
        self.assertEqual(b.project_flows(d, "AT", NOW)["latest"]["byNeighbourMw"]["CH"], -700)

    def test_a_missing_border_is_named_and_net_import_is_not_known(self):
        d = with_flows(document())
        fr = b.project_flows(d, "FR", NOW)
        self.assertEqual((fr["missing"], fr["latest"]["netImportMw"]), (["GB"], None))
        d["flows"]["FR>ES"]["aToB"]["hourly"] = []
        fr = b.project_flows(d, "FR", NOW)
        self.assertEqual(fr["missing"], ["ES", "GB"])
        self.assertNotIn("ES", fr["latest"]["byNeighbourMw"])
        self.assertIsNone(fr["hourly"][-1][1 + [n["code"] for n in fr["neighbours"]].index("ES")])

    def test_one_missing_link_makes_the_whole_border_unknown(self):
        d = with_flows(document())
        d["flows"]["NO4>SE1"]["aToB"]["hourly"].pop()
        self.assertEqual(b.border_hours(d, "SE", "NO-SE", NOW).get(hour(2)), None)
        self.assertEqual(b.border_hours(d, "SE", "NO-SE", NOW)[hour(3)], 600)

    def test_a_lone_zero_is_not_a_figure(self):
        d = with_flows(document(), CH_AT={"aToB": {"hourly": [[hour(2), 0.0]]}})
        self.assertEqual(b.project_flows(d, "AT", NOW)["missing"], ["CH"])
        d["flows"]["CH>AT"]["bToA"] = {"hourly": [[hour(2), 0.0]]}
        self.assertEqual(b.project_flows(d, "AT", NOW)["latest"]["byNeighbourMw"]["CH"], 0)

    def test_the_hour_with_most_borders_is_shown(self):
        d = with_flows(document())
        d["flows"]["AT>IT"]["aToB"]["hourly"].append([hour(1), 300.0])    # one border is an hour ahead of the rest
        at = b.project_flows(d, "AT", NOW)
        self.assertEqual((at["latest"]["timeUtc"], at["hourly"][-1][0], at["missing"]), (hour(2), hour(2), []))

    def test_no_country_of_an_unlisted_border_claims_a_net_import(self):
        d = with_flows(document())
        for code in b.UNSEEN:
            self.assertIsNone(b.project_flows(d, code, NOW)["latest"]["netImportMw"], code)

    def test_every_border_energy_charts_lists_is_known_or_named_as_missing(self):
        # the neighbours in Energy-Charts' files, 20-24 Dec 2026
        listed = """DE AT BE CZ DK FR LU NL NO PL SE CH|FR BE DE IT ES CH GB|ES FR PT|IT AT FR GR MT ME SI CH|PL CZ DE LT SK SE UA
            |NL BE DK DE NO GB|BE FR DE LU NL GB|AT CZ DE HU IT SI CH|CH AT FR DE IT|CZ AT DE PL SK|DK DE NL NO SE GB|SE DK FI DE LT NO PL
            |NO DK FI DE NL SE GB|FI EE NO RU SE|PT ES|GR AL BG IT MK TR|RO BG HU MD RS UA|HU AT HR RO RS SK SI UA|BG GR MK RO RS TR
            |SK CZ HU PL UA|SI AT HR HU IT|HR BA HU RS SI|EE FI LV|LV EE LT|LT LV PL SE|RS BA BG HR HU XK ME MK RO|BA HR ME RS
            |ME AL BA IT XK RS|MK BG GR XK RS|IE GB"""
        accepted = {("DE", "LU"), ("BE", "LU"), ("FI", "RU")}   # Luxembourg is counted with Germany; Finland-Russia is closed
        rows = [r.split() for r in listed.split("|")]
        self.assertEqual({r[0] for r in rows}, set(b.BORDERS))
        for code, *others in rows:
            ours = {o for o, _ in b.BORDERS[code]} | set(b.UNSEEN.get(code, []))
            self.assertEqual({(code, o) for o in set(others) - ours} - accepted, set())

    def test_spain_names_morocco_which_neither_source_has(self):
        es = b.project_flows(with_flows(document()), "ES", NOW)
        self.assertEqual((es["missing"], es["latest"]["netImportMw"]), (["MA"], None))
        self.assertEqual(set(es["latest"]["byNeighbourMw"]), {"FR", "PT"})

    def test_taken_over_country_by_country_and_given_back(self):
        d = with_flows(document())
        s = lambda flows, before=None: b.section({}, flows, before, GROUPS, g.HOURLY_FIELDS, NOW, lambda: d)
        first = s({"FR": main_row(4), "AT": main_row(12)})
        self.assertNotIn("FR", first["flows"])
        self.assertIn("AT", first["flows"])
        self.assertTrue(b.validate(first, GROUPS, g.HOURLY_FIELDS, NOW))
        self.assertIn("AT", s({"AT": main_row(4)}, first)["flows"])
        self.assertNotIn("AT", s({"AT": main_row(3)}, first)["flows"])

    def test_a_sum_over_missing_borders_is_refused(self):
        s = b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: with_flows(document()))
        s["flows"]["FR"]["latest"]["netImportMw"] = 12.0
        with self.assertRaises(ValueError):
            b.validate(s, GROUPS, g.HOURLY_FIELDS, NOW)

    def test_a_file_without_flows_or_with_negative_flows_gives_none(self):
        for d in (document(), with_flows(document(), CH_AT={"aToB": {"hourly": [[hour(2), -5.0]]}})):
            s = b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: d)
            self.assertNotIn("AT", s["flows"])
            self.assertIn("AT", s["countries"])


def british(newest=2, hours=24, **own):
    """Elexon's half-hours: every cable brings 200 MW into Great Britain. own: a cable's own (first half, second half), None = not sent."""
    out = []
    for n in range(newest + hours - 1, newest - 1, -1):
        for c in [c for v in b.CABLES.values() for c in v]:
            for half, v in zip(("00", "30"), own.get(c, (200, 200))):
                if v is not None:
                    out.append({"dataset": "FUELHH", "startTime": hour(n)[:14] + half + ":00Z", "fuelType": c, "generation": v})
    return out


class BritishCableTests(unittest.TestCase):
    def flows(self, code, rows, doc=None):
        return b.project_flows({**(doc or with_flows(document())), "cables": b.cable_hours(rows, NOW)}, code, NOW)

    def test_into_great_britain_is_out_of_the_neighbour_and_cables_are_added(self):
        fr, no = self.flows("FR", british()), self.flows("NO", british(INTNSL=(-1000, -1400)))
        self.assertEqual(fr["latest"]["byNeighbourMw"]["GB"], -600)     # IFA, IFA2 and ElecLink
        self.assertEqual(no["latest"]["byNeighbourMw"]["GB"], 1200)     # out of Great Britain; the mean of two half-hours
        self.assertEqual((fr["missing"], fr["latest"]["netImportMw"]), ([], round(sum(fr["latest"]["byNeighbourMw"].values()), 1)))

    def test_half_an_hour_or_one_cable_too_few_is_not_known_and_never_taken_from_entsoe(self):
        d = with_flows(document())
        d["flows"]["GB>FR"] = {"aToB": {"hourly": [[hour(2), 77.0]]}, "bToA": {"hourly": [[hour(2), 0.0]]}}
        for own in ({"INTIFA2": (200, None)}, {"INTIFA2": (None, None)}):
            fr = self.flows("FR", british(**own), d)
            self.assertEqual((fr["missing"], fr["latest"]["netImportMw"]), (["GB"], None))
            self.assertTrue(all(r[-1] is None for r in fr["hourly"]))
        self.assertEqual(self.flows("NO", british(INTIFA2=(None, None)))["missing"], [])

    def test_an_impossible_value_is_not_known_and_a_strange_answer_is_refused(self):
        self.assertEqual(self.flows("BE", british(INTNEM=(200, 99999)))["missing"], ["GB"])
        for change in ({"dataset": "X"}, {"fuelType": "CCGT"}, {"startTime": hour(2)[:14] + "15:00Z"}):
            with self.assertRaises(ValueError):
                b.cable_hours([{**british()[0], **change}], NOW)
        with self.assertRaises(ValueError):
            b.cable_hours([british()[0], {**british()[0], "generation": 5}], NOW)

    def test_a_half_hour_that_is_not_over_does_not_count(self):
        self.assertNotIn(hour(0), b.cable_hours(british(newest=0), NOW)["INTNEM"])
        self.assertIn(hour(1), b.cable_hours(british(newest=0), NOW)["INTNEM"])

    def test_elexon_being_hours_ahead_does_not_empty_the_other_borders(self):
        fr = self.flows("FR", british(newest=1), with_flows(document(), newest=7))
        self.assertEqual((fr["latest"]["timeUtc"], fr["missing"], fr["hourly"][-1][0]), (hour(7), [], hour(7)))

    def test_ireland_has_only_british_cables_without_the_one_to_northern_ireland(self):
        ie = self.flows("IE", british(INTEW=(-300, -300), INTGRNL=(-500, -500)))
        self.assertEqual((ie["source"], ie["latest"]["netImportMw"], ie["latest"]["byNeighbourMw"]), ("Elexon", 800, {"GB": 800}))
        self.assertNotIn("INTIRL", [c for v in b.CABLES.values() for c in v])

    def test_each_link_names_its_source_and_credit(self):
        s = b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: with_flows(document()), british)
        fr = s["flows"]["FR"]
        self.assertEqual({n["code"]: n["source"] for n in fr["neighbours"]}["GB"], "Elexon")
        self.assertEqual({n["source"] for n in fr["neighbours"] if n["code"] != "GB"}, {"ENTSO-E"})
        self.assertIn("Great Britain from Elexon", fr["area"])
        self.assertEqual(s["otherSources"]["Elexon"]["status"], "ok")
        self.assertIn("BMRS data", s["otherSources"]["Elexon"]["attribution"])
        self.assertTrue(b.validate(s, GROUPS, g.HOURLY_FIELDS, NOW))
        fr["neighbours"][-1]["source"] = "ENTSO-E"
        with self.assertRaises(ValueError):
            b.validate(s, GROUPS, g.HOURLY_FIELDS, NOW)

    def test_without_elexon_only_the_british_borders_are_missing(self):
        def down():
            raise OSError("no answer")
        for cables in (down, lambda: [], None):
            s = b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: with_flows(document()), cables)
            self.assertEqual((s["otherSources"]["Elexon"]["status"], s["flows"]["FR"]["missing"]), ("unavailable", ["GB"]))
            self.assertNotIn("IE", s["flows"])
            self.assertTrue(b.validate(s, GROUPS, g.HOURLY_FIELDS, NOW))


class MoreBorderTests(unittest.TestCase):
    def test_the_new_borders_count_in_the_right_direction(self):
        d = with_flows(document())   # 300 MW from the first area to the second
        by = {c: b.project_flows(d, c, NOW)["latest"]["byNeighbourMw"] for c in ("PL", "RO", "GR", "RS", "MK", "IT")}
        self.assertEqual([by[c][o] for c, o in (("PL", "UA"), ("RO", "UA"), ("RO", "MD"), ("GR", "TR"), ("RS", "XK"), ("MK", "XK"), ("IT", "MT"))], [-300] * 7)

    def test_a_file_without_them_yet_names_them_as_missing(self):
        d = with_flows(document())
        for name in [x for v in b.LINKS.values() for x in v if x.split(">")[1] in ("UA", "TR", "MD", "XK", "MT")]:
            del d["flows"][name]
        self.assertEqual(b.project_flows(d, "RO", NOW)["missing"], ["MD", "UA"])
        self.assertEqual(b.project_flows(d, "RS", NOW)["missing"], ["XK"])

    def test_zero_both_ways_between_albania_and_greece_is_not_a_figure(self):
        zero = {"aToB": {"hourly": [[hour(2), 0.0]]}, "bToA": {"hourly": [[hour(2), 0.0]]}}
        d = with_flows(document(), GR_AL=zero, CH_AT=zero)
        self.assertIn("AL", b.project_flows(d, "GR", NOW)["missing"])
        self.assertEqual(b.project_flows(d, "AT", NOW)["latest"]["byNeighbourMw"]["CH"], 0)

    def before(self):   # a file as it was before the new borders: no sources on the links, the new borders named as missing
        new = ("GB", "UA", "TR", "MD", "XK", "MT")
        s = json.loads(json.dumps(b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: with_flows(document()), british)))
        del s["otherSources"], s["flows"]["IE"]
        for r in s["flows"].values():
            keep = [i for i, n in enumerate(r["neighbours"]) if n["code"] not in new]
            r["missing"] = sorted({*r["missing"], *(n["code"] for n in r["neighbours"] if n["code"] in new)})
            r["hourly"] = [[h[0], *(h[1 + i] for i in keep)] for h in r["hourly"]]
            r["neighbours"] = [{"id": r["neighbours"][i]["id"], "code": r["neighbours"][i]["code"]} for i in keep]
            r["latest"]["byNeighbourMw"] = {k: v for k, v in r["latest"]["byNeighbourMw"].items() if k not in new}
            if r["missing"]:
                r["latest"]["netImportMw"] = None
        return s

    def test_the_file_on_the_site_stays_valid_until_the_next_run(self):
        old = self.before()
        self.assertTrue(b.validate(old, GROUPS, g.HOURLY_FIELDS, NOW))
        old["flows"]["FR"]["missing"] = []          # a border that is neither there nor named
        with self.assertRaises(ValueError):
            b.validate(old, GROUPS, g.HOURLY_FIELDS, NOW)
        d = json.loads((Path(__file__).resolve().parents[1] / "data/europe-grid-v1.json").read_text(encoding="utf-8"))
        self.assertTrue(b.validate(d["backup"], list(d["groups"]) if "groups" in d else GROUPS, g.HOURLY_FIELDS, datetime.now(timezone.utc)))

    def test_the_first_run_after_an_old_file_is_valid_and_keeps_what_it_can(self):
        old = self.before()
        for r in old["flows"].values():
            r["latest"]["timeUtc"] = hour(1)
        def down():
            raise OSError("no answer")
        for get in (lambda: with_flows(document()), down):
            new = b.section({}, {}, old, GROUPS, g.HOURLY_FIELDS, NOW, get, british)
            self.assertTrue(b.validate(new, GROUPS, g.HOURLY_FIELDS, NOW))
            self.assertIn("AT", new["flows"])
            self.assertEqual({n["source"] for n in new["flows"]["AT"]["neighbours"]}, {"ENTSO-E"})

    def test_rows_from_before_a_border_was_added_are_not_read_as_the_new_columns(self):
        s = b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: with_flows(document()), british)
        old = json.loads(json.dumps(s))
        for r in old["flows"].values():     # last run: one border fewer, and a newer hour
            r["neighbours"].pop()
            r["latest"]["timeUtc"] = hour(1)
        new = b.section({}, {}, old, GROUPS, g.HOURLY_FIELDS, NOW, lambda: with_flows(document()), british)
        self.assertTrue(b.validate(new, GROUPS, g.HOURLY_FIELDS, NOW))
        self.assertEqual({c: r["latest"]["timeUtc"] for c, r in new["flows"].items()}, {c: hour(2) for c in s["flows"]})


class ProjectTests(unittest.TestCase):
    def test_every_type_lands_in_energy_charts_group(self):
        same = {"B01": "biomass", "B02": "fossil_brown_coal_lignite", "B03": "fossil_coal_derived_gas", "B04": "fossil_gas",
                "B05": "fossil_hard_coal", "B06": "fossil_oil", "B07": "fossil_oil_shale", "B08": "fossil_peat",
                "B09": "geothermal", "B10": "hydro_pumped_storage", "B11": "hydro_run_of_river",
                "B12": "hydro_water_reservoir", "B14": "nuclear", "B15": "other_renewables", "B16": "solar", "B17": "waste",
                "B18": "wind_offshore", "B19": "wind_onshore", "B20": "others", "B25": "battery"}
        for psr, ec in same.items():
            self.assertEqual(b.GROUP[psr], g.SERIES_GROUP[ec], psr)
        self.assertLessEqual(set(b.COUNTRIES), set(g.COUNTRIES))

    def test_same_figures_as_energy_charts_for_the_same_power(self):
        ours = project(document(types={"B14": 5000.0, "B04": 9095.0, "B19": 4000.0, "B16": 0.0, "B10": 50.0}))["latest"]
        theirs = g.project_power(power(), "de", NOW)["latest"]
        for x in ("nuclear", "windOnshore", "solar", "hydro"):
            self.assertEqual(ours["mixMw"][x], theirs["mixMw"][x])
        self.assertEqual(ours["loadMw"], theirs["loadMw"])

    def test_partly_reported_hours_are_left_out(self):
        whole = project(document())["latest"]["timeUtc"]
        self.assertEqual(whole, hour(2))
        for kind in ("B02", "B18", "load"):          # a big type, or demand, has not arrived for the newest hour
            d = document()
            series(d, "FR", kind).pop()
            self.assertEqual(project(d)["latest"]["timeUtc"], hour(3), kind)
        d = document()
        series(d, "FR", "B14")[-1][1] = 0.0          # nuclear reported as zero
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(3))
        d = document()
        series(d, "FR", "B02")[-1][1] = 100.0        # lignite plants that have not reported yet
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(3))
        d = document()
        series(d, "FR", "load")[-1][1] = 13000.0
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(3))

    def test_small_missing_type_is_named_and_storage_may_be_silent(self):
        d = document()
        series(d, "FR", "B17").pop()
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(2))
        self.assertEqual(project(d)["latest"]["missingSeries"], ["B17"])
        d = document()
        series(d, "FR", "B10").pop()                 # ran an hour ago, nothing now: wait
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(3))
        series(d, "FR", "B10").pop()                 # silent for two hours: not giving power back
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(2))

    def test_a_real_fall_is_shown_after_the_wait(self):
        d = document()
        for r in series(d, "FR", "B02")[-2:]:
            r[1] = 100.0
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(4))
        for r in series(d, "FR", "B02")[-3:]:
            r[1] = 100.0
        self.assertEqual(project(d)["latest"]["timeUtc"], hour(2))

    def test_country_of_several_areas_needs_all_of_them(self):
        r = project(document(), "NO")
        self.assertEqual(r["latest"]["loadMw"], 100000.0)
        self.assertEqual(r["latest"]["mixMw"]["nuclear"], 25000.0)
        d = document()
        series(d, "NO3", "load").pop()
        self.assertEqual(project(d, "NO")["latest"]["timeUtc"], hour(3))
        del d["areas"]["NO5"]
        self.assertIsNone(project(d, "NO"))

    def test_germany_says_luxembourg_is_included_and_net_import_is_empty(self):
        r = project(document(), "DE")
        self.assertEqual((r["source"], r["area"]), ("ENTSO-E", "Germany and Luxembourg together"))
        self.assertIsNone(r["latest"]["netImportMw"])
        self.assertNotIn("area", project(document(), "FR"))

    def test_unknown_type_is_refused(self):
        self.assertIsNone(project(document(types={**TYPES, "B99": 10.0})))


class ChoiceTests(unittest.TestCase):
    def test_takes_over_only_when_hours_newer(self):
        d = document(newest=2)
        self.assertNotIn("FR", choose({"FR": main_row(4)}, None, d))
        self.assertIn("FR", choose({"FR": main_row(5)}, None, d))
        self.assertIn("FR", choose({}, None, d))

    def test_no_jumping_back_and_forth(self):
        on = {"countries": choose({"FR": main_row(12)}, None, document())}
        since = on["countries"]["FR"]["since"]
        later = choose({"FR": main_row(4)}, on, document())       # two hours behind: stays, although it would not start
        self.assertEqual(later["FR"]["since"], since)
        self.assertNotIn("FR", choose({"FR": main_row(3)}, on, document()))   # Energy-Charts has caught up
        self.assertNotIn("FR", choose({"FR": main_row(4)}, None, document()))  # and does not lose it again at once

    def test_unreadable_backup_file_keeps_the_last_good_rows(self):
        on = {"countries": choose({"FR": main_row(12)}, None, document())}
        kept = choose({"FR": main_row(12)}, on, None)
        self.assertEqual(kept["FR"]["latest"], on["countries"]["FR"]["latest"])
        self.assertNotIn("FR", choose({"FR": main_row(1)}, on, None))
        self.assertEqual(choose({"FR": main_row(12)}, on, None, NOW + timedelta(hours=80)), {})

    def test_an_older_file_never_takes_the_clock_back(self):
        on = {"countries": choose({"FR": main_row(12)}, None, document(newest=2))}
        self.assertEqual(choose({"FR": main_row(12)}, on, document(newest=5))["FR"]["latest"]["timeUtc"], hour(2))

    def test_earlier_hours_are_kept_up_to_36(self):
        first = {"countries": choose({}, None, document(newest=14))}
        second = choose({"FR": main_row(12)}, first, document(newest=2))["FR"]
        times, new = [r[0] for r in second["hourly"]], [r[0] for r in b.project(document(newest=2), "FR", GROUPS, g.HOURLY_FIELDS, NOW)["hourly"]]
        old = [r[0] for r in first["countries"]["FR"]["hourly"]]
        self.assertEqual(times, [t for t in old if t < new[0]][-(b.HOURS - len(new)):] + new)
        self.assertGreater(len(times), len(new))
        self.assertLessEqual(len(times), b.HOURS)
        self.assertEqual(second["latest"]["timeUtc"], hour(2))
        self.assertTrue(b.validate({"provider": b.PROVIDER, "attribution": b.ATTRIBUTION, "countries": {"FR": second}}, GROUPS, g.HOURLY_FIELDS, NOW))

    def test_an_hour_the_source_leaves_out_now_does_not_come_back(self):
        row = b.project(document(), "FR", GROUPS, g.HOURLY_FIELDS, NOW)
        without = {**row, "hourly": row["hourly"][:5] + row["hourly"][6:]}
        self.assertEqual(b.keep_earlier(without, row)["hourly"], without["hourly"])

    def test_countries_that_do_not_agree_stay_out(self):
        for code in ("CH", "NL", "GR", "IE", "RS", "ME", "BG", "EE", "LU"):
            self.assertNotIn(code, b.COUNTRIES)

    def test_foreign_file_is_refused(self):
        s = b.section({}, {}, None, GROUPS, g.HOURLY_FIELDS, NOW, lambda: {**document(), "source": "someone else"})
        self.assertEqual((s["status"], s["countries"]), ("unavailable", {}))


class RefreshTests(unittest.TestCase):
    def run_refresh(self, tmp, get, backup, now=NOW, budget=600):
        clock = FakeClock()
        return g.refresh(tmp, get=get, now=now, clock=clock, sleep=clock.sleep, budget=budget, backup=backup)

    def down(self, calls):
        def get(path):
            calls.append(path)
            raise TimeoutError("down")
        return get

    def test_main_source_down_shows_the_backup_and_stops_asking(self):
        with tempfile.TemporaryDirectory() as tmp:
            calls = []
            d = self.run_refresh(tmp, self.down(calls), document)
            self.assertEqual(set(d["backup"]["countries"]), set(b.COUNTRIES))
            self.assertEqual(d["countries"], {})
            self.assertEqual(d["backup"]["flows"], {})
            for endpoint in ("public_power", "cbpf"):
                self.assertEqual(sum(c.startswith(endpoint) for c in calls), g.GIVE_UP_AFTER)
            self.assertTrue(g.validate(json.loads((Path(tmp) / g.NAME).read_text(encoding="utf-8")), NOW))

    def test_refused_country_does_not_close_the_endpoint(self):
        calls = []
        def get(path):
            calls.append(path)
            raise urllib.error.HTTPError(path, 404, "no such country", {}, None)
        clock = FakeClock()
        g.collect({}, NOW, get=get, clock=clock, sleep=clock.sleep, budget=600)
        self.assertGreater(sum(c.startswith("public_power") for c in calls), g.GIVE_UP_AFTER)

    def test_both_down_keeps_the_previous_file(self):
        def broken():
            raise OSError("down")
        with tempfile.TemporaryDirectory() as tmp:
            self.run_refresh(tmp, self.down([]), document)
            before = (Path(tmp) / g.NAME).read_text(encoding="utf-8")
            with self.assertRaises(RuntimeError):
                self.run_refresh(tmp, self.down([]), broken, now=NOW + timedelta(minutes=30))
            self.assertEqual((Path(tmp) / g.NAME).read_text(encoding="utf-8"), before)

    def test_energy_charts_rows_are_kept_and_come_back(self):
        def up(path):
            if path.startswith("public_power?country=de&"):
                return power()
            raise ValueError("not in this test")
        with tempfile.TemporaryDirectory() as tmp:
            first = self.run_refresh(tmp, up, lambda: document())
            self.assertNotIn("DE", first["backup"]["countries"])
            late = NOW + timedelta(hours=8)
            newer = lambda: json.loads(json.dumps(document(newest=-5, generated="2026-12-21T15:36:00Z")))
            second = self.run_refresh(tmp, self.down([]), newer, now=late)
            self.assertIn("DE", second["backup"]["countries"])
            self.assertEqual(second["countries"]["DE"], first["countries"]["DE"])
            self.assertEqual(second["collectedAt"], first["collectedAt"])

    def stored_half_reported(self, tmp, short=2):
        """A file from an earlier run whose newest hours (05:00 and 06:00) hold only part of the gas plants."""
        up = lambda path: power() if path.startswith("public_power?country=de&") else {}
        doc = self.run_refresh(tmp, up, lambda: document())
        row, gas = doc["countries"]["DE"], 1 + g.HOURLY_FIELDS.index("gasMw")
        for r in row["hourly"][-short:]:
            r[gas] = 3000.0
        row["latest"].update(timeUtc=row["hourly"][-1][0], mixMw={**row["latest"]["mixMw"], "gas": 3000.0})
        g.write(Path(tmp) / g.NAME, doc)
        return doc["countries"]["DE"]

    def test_stored_half_reported_hour_is_corrected_without_a_new_answer(self):
        with tempfile.TemporaryDirectory() as tmp:
            before = self.stored_half_reported(tmp)
            self.assertEqual(before["latest"]["timeUtc"], "2026-12-21T06:00:00Z")
            d = self.run_refresh(tmp, self.down([]), document, now=NOW + timedelta(minutes=30))
            self.assertNotIn("DE", d["backup"]["countries"])
            after = d["countries"]["DE"]
            self.assertEqual(after["latest"]["timeUtc"], "2026-12-21T04:00:00Z")      # that hour's own time
            hour_row = dict(zip(g.HOURLY_FIELDS, next(r for r in after["hourly"] if r[0] == after["latest"]["timeUtc"])[1:]))
            for x, mw in after["latest"]["mixMw"].items():
                self.assertEqual(mw, hour_row[x + "Mw"])
            self.assertEqual(after["latest"]["loadMw"], hour_row["loadMw"])
            for k in set(before) - {"latest"}:                                        # hours and fetch time untouched
                self.assertEqual(after[k], before[k], k)
            again = self.run_refresh(tmp, self.down([]), document, now=NOW + timedelta(minutes=60))
            self.assertEqual(again["countries"]["DE"], after)

    def test_stored_reading_is_left_alone_while_the_backup_shows_the_country(self):
        with tempfile.TemporaryDirectory() as tmp:
            before = self.stored_half_reported(tmp)
            newer = lambda: document(newest=-5, generated="2026-12-21T15:36:00Z")
            d = self.run_refresh(tmp, self.down([]), newer, now=NOW + timedelta(hours=8))
            self.assertIn("DE", d["backup"]["countries"])
            self.assertEqual(d["countries"]["DE"], before)

    def test_stored_reading_that_fits_or_has_changed_for_good_is_left_alone(self):
        good = {"name": "Germany", **g.project_power(power(), "de", NOW)}
        self.assertEqual(g.recheck(good), good)
        with tempfile.TemporaryDirectory() as tmp:
            lasting = self.stored_half_reported(tmp, short=10)       # longer than SHORT_HOURS: a new level, not late plants
            self.assertEqual(g.recheck(lasting), lasting)

    def test_backup_failure_never_stops_the_main_source(self):
        def broken():
            raise OSError("down")
        with tempfile.TemporaryDirectory() as tmp:
            d = self.run_refresh(tmp, lambda p: power() if p.startswith("public_power?country=de&") else {}, broken)
            self.assertIn("DE", d["countries"])
            self.assertEqual(d["backup"]["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
