"""Grid and water power projects from NVE as one row per project (scripts/planned_projects.py), and the published list."""
import json
import re
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import planned_projects as p  # noqa: E402

DAY = 1735689600000      # 1 January 2025
POWER = {"lines": [[132, 0, 1, 100000, 600000, 2000, 0]], "stations": [[10.5, 60, 132, "", "", 0]]}


def piece(case, status, path, kv=132, alt=None, title="Ny ledning", who="NETT AS", kind="Luftledning"):
    return {"attributes": {"saksID": case, "saksTittel": title, "konsesjonsStatus": status, "konsesjonsStatusDato": DAY, "tiltakshaver": who, "anleggsNavn": "", "alternativ": alt, "spenning_Kv": kv, "objektType": kind}, "geometry": {"paths": [path]}}


def plan(number, status, case=None):
    return {"attributes": {"Id": number, "Navn": f"Plan {number}", "EierSelskapsnavn": "NETT AS", "Status": status, "KonsesjonsakId": case, "Spenningsnivaa": 132, "ForventetOppstartAvslutningsfaseMin": 2028, "ForventetOppstartAvslutningsfaseMax": 2030, "SistOppdatertDato": DAY},
            "geometry": {"rings": [[[10, 60], [10.1, 60], [10.1, 60.1], [10, 60]]]}}


class Grid(unittest.TestCase):
    def rows(self, lines, plans=()):
        rows, left = p.grid_cases(lines, [], list(plans), p.Standing(POWER))
        return {r["id"]: r for r in rows}, left

    def test_the_pieces_of_a_case_are_one_project_and_alternatives_are_possible_routes(self):
        rows, _ = self.rows([piece(1, 7, [[11, 61], [11.1, 61]], alt="1.0"), piece(1, 7, [[11, 61], [11.1, 61.1]], alt="2.0", kind="Jordkabel"), piece(2, 7, [[12, 61], [12.1, 61]], alt="1.0")])
        self.assertEqual(set(rows), {"G1", "G2"})
        self.assertTrue(rows["G1"]["routes"])
        self.assertEqual(rows["G1"]["has"], ["line", "cable"])
        self.assertNotIn("routes", rows["G2"], "one route is no choice")

    def test_granted_is_compared_with_what_stands(self):
        rows, _ = self.rows([piece(1, 11, [[10.02, 60.0002], [10.18, 60.0002]]), piece(2, 11, [[10.02, 60.05], [10.18, 60.05]]), piece(3, 11, [[10.02, 60], [10.18, 60]], kv=22), piece(4, 7, [[10.02, 60], [10.18, 60]]), piece(5, 11, [[10.02, 60], [10.18, 60]], kv=300)])
        self.assertEqual([rows[f"G{n}"].get("stands", "-") for n in (1, 2, 3, 4, 5)], [100, 0, None, "-", 0], "same voltage and place; far away; too low to compare; no permission yet; another voltage")

    def test_what_is_over_is_left_out_and_counted(self):
        lines = [piece(1, 12, [[11, 61], [11.1, 61]]), piece(2, 11, [[11, 61], [11.1, 61]]), piece(3, 11, [[11, 61], [11.1, 61]]), piece(None, None, [[11, 61], [11.1, 61]])]
        rows, left = self.rows(lines, [plan(8, "Avsluttet", 2), plan(9, "Avsluttet", 3), plan(10, "Gjennomføringsfase", 3)])
        self.assertEqual(set(rows), {"G3"})
        self.assertEqual((rows["G3"]["step"], rows["G3"]["ready"]), ("building", [2028, 2030]))
        self.assertEqual(sum(left.values()), 3)

    def test_a_plan_with_a_case_is_shown_once(self):
        rows, left = p.plan_rows([plan(1, "Planleggingsfase", 5), plan(2, "Planleggingsfase"), plan(3, "Avsluttet")], {"G5"})
        self.assertEqual([r["id"] for r in rows], ["P2"])
        self.assertEqual(sum(left.values()), 2)


class People(unittest.TestCase):
    def test_only_companies_and_public_bodies_are_named(self):
        self.assertEqual([p.owner(n) for n in ("STATNETT SF", "Kari Nordmann", "KARI NORDMANN", None, "ASKER OG BÆRUM VANNVERK IKS", "Vikøyr", "Sameiet Astrid Asdal")], ["Statnett SF", "", "", "", "Asker og Bærum Vannverk IKS", "", ""])

    def test_names_of_contact_people_are_never_asked_for(self):
        for _, fields, _ in p.LAYERS.values():
            self.assertNotRegex(fields, r"(?i)kontakt|epost|telefon|behandler|beskrivelse")


class Water(unittest.TestCase):
    def test_under_way_and_not_already_running(self):
        r = lambda i, status, name, at=(10, 60): {"id": i, "kdbNr": i, "geometry": list(at), "vannkraftStasjonNavn": name, "konsesjonStatus": status, "konsesjonStatusDato": DAY, "maksYtelse_MW": 0, "vannkraftverkEier": "Kari Nordmann", "kommuneNavn": "X"}
        rows, left = p.water_rows({"rows": [r(1, 5, "Elva kraftverk"), r(2, 7, "Rest"), r(3, 6, "Refused"), r(4, 5, "Fossen minikraftverk"), r(5, 5, "Fossen kraftverk", (12, 62))]}, [[10.01, 60, 2, "Fossen"]])
        self.assertEqual([x["id"] for x in rows], ["W1", "W5"])
        self.assertEqual((rows[0]["owner"], rows[0]["mw"]), ("", None), "a private owner is not named, and no size is not zero")
        self.assertEqual(sum(left.values()), 3)


class Website(unittest.TestCase):
    rows = staticmethod(lambda: [{"id": "G7", "of": "grid", "link": "https://www.nve.no/x?id=7&type=A-1"}, {"id": "W900", "of": "water", "link": "https://www.nve.no/x?id=7&type=V-1"}, {"id": "P3", "of": "plan", "link": "https://plannett.nve.no/nettplaner"}])

    def test_a_case_without_a_page_gets_no_link_and_the_two_kinds_have_their_own_numbers(self):
        rows = self.rows()
        p.links(rows, {"A": {1}, "V": {7}})
        self.assertEqual([(r.get("page"), r.get("case"), "link" in r) for r in rows], [(False, 7, False), (True, 7, True), (None, None, True)])

    def test_when_the_list_does_not_answer_we_do_not_know(self):
        rows = self.rows()
        p.links(rows, None)
        self.assertEqual([(r.get("page"), "link" in r) for r in rows], [(None, False), (None, False), (None, True)])

    def test_half_a_list_is_not_used(self):
        real, p.ask = p.ask, lambda url: {"TotalCount": 9000, "Licenses": [{"Type": "A-1", "SoknadId": 1}]}
        try:
            self.assertIsNone(p.on_website())
        finally:
            p.ask = real


class Published(unittest.TestCase):
    d = json.loads((ROOT / "data/planned-near-v1.json").read_text(encoding="utf-8"))

    def test_every_project_has_a_place_a_step_and_a_link_to_nve(self):
        rows = self.d["projects"]
        self.assertGreater(len(rows), 700)
        self.assertEqual({r["of"] for r in rows}, {"grid", "plan", "water"})
        for r in rows:
            self.assertIn(r["step"], p.STEPS)
            if r["of"] == "plan" or r["page"]:
                self.assertRegex(r["link"], r"^https://(www|plannett)\.nve\.no/")
            else:
                self.assertNotIn("link", r, "no link that leads nowhere")
                self.assertTrue(r["case"])
            self.assertTrue(r["name"] and r["status"])
            for path in r.get("at") or r["area"]:
                self.assertTrue(len(path) >= 2 and len(path) % 2 == 0)
                self.assertTrue(-2000 < min(path[::2]) and max(path[::2]) < 32000 and 55000 < min(path[1::2]) and max(path[1::2]) < 72000, r["id"])
            self.assertLessEqual(datetime.strptime(r["since"] or "2000-01-01", "%Y-%m-%d").replace(tzinfo=timezone.utc), datetime.now(timezone.utc).replace(year=2100))

    def test_no_people(self):
        text = json.dumps(self.d, ensure_ascii=False)
        self.assertNotRegex(text, r"[\w.]+@[\w.]+")
        for r in self.d["projects"]:
            self.assertTrue(not r["owner"] or p.COMPANY.search(r["owner"]), r["owner"])

    def test_places(self):
        d = json.loads((ROOT / "data/norway-places-v1.json").read_text(encoding="utf-8"))
        self.assertTrue(350 < len(d["places"]) < 400)
        self.assertEqual(len({tuple(x[:2]) for x in d["places"]}), len(d["places"]))


if __name__ == "__main__":
    unittest.main()
