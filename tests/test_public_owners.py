"""No private person is published as an owner. Made-up names in the tests of the rule; the tests of the files print counts, never a name."""
import json
import os
import re
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import asset_reference  # noqa: E402
import energy_geography  # noqa: E402
import global_assets  # noqa: E402
import hydro_extended  # noqa: E402
from public_owners import FILES, HIDDEN, archive, clean, clean_file, left, norwegian  # noqa: E402

FETCH = os.environ.get("GITHUB_WORKFLOW") == "Fetch"      # it runs all tests before it collects, and cleans an older file itself: never stop it
MAIL = re.compile(r"[\w.+-]+@[\w-]+\.[a-z]{2,}", re.I)
OWNER = re.compile(r"owner|eier$|operator|developer|applicant|entity|tiltakshaver", re.I)
TITLED = re.compile(r"^(mr|mrs|miss|messrs)\.?\s", re.I)
now = lambda: datetime.now(timezone.utc).isoformat()  # noqa: E731


def owners(x):
    """Every text in a field that names an owner, at any depth."""
    stack = [x]
    while stack:
        x = stack.pop()
        for k, v in x.items() if isinstance(x, dict) else enumerate(x):
            if isinstance(v, (dict, list)):
                stack.append(v)
            elif isinstance(v, str) and isinstance(k, str) and OWNER.search(k):
                yield v


class Rule(unittest.TestCase):
    def test_norway(self):
        for name in ("Kari Eksempel", "KARI EKSEMPEL", "Eksempel", "Kari Eksempel m.fl.", "Eksempel kraftverk", "Kraftverk v/ Kari Eksempel", "Grunneiere Kari og Ola Eksempel", "Sameiet Kari Eksempel", "kari@eksempel.no", HIDDEN):
            self.assertEqual(norwegian(name), HIDDEN, name)
        for name in ("Elva Kraft AS", "STATKRAFT ENERGI AS", "Eksempel kommune", "Elva Kraftlag", "Elva grunneierlag", "Fallrettseiere i Elva", "SIRA KVINA KRAFTSELSKAP", "NORD-TRØNDELAG ELEKTRISITETSVE"):
            self.assertEqual(norwegian(name), name)
        self.assertEqual(norwegian("Elva Kraftlag v/Kari Eksempel"), "Elva Kraftlag", "the group stays, the person goes")
        self.assertEqual([norwegian(None), norwegian("")], [None, None], "not known is not private")

    def test_archive(self):
        for name in ("Mr Eksempel", "Mrs K Eksempel", "Eksempel and Mrs K Eksempel", "Mr K Eksempel Farm Ltd", "Kari Eksempel - kari@eksempel.com"):
            self.assertEqual(archive(name), HIDDEN, name)
        for name in ("Vattenfall", "MS Solar 2 LLC", "Dr Eksempel Mills Limited", None, ""):
            self.assertEqual(archive(name), name)
        # written like a person, without a title (made up, except the companies)
        for name in ("Karen Eksempel", "Eksempel, Karen", "K. Eksempel", "K E Eksempel", "K & E Eksempel", "KE Brown", "KE and OE Brown", "Karen Eksempel & Son", "Karen Eksempel-Brown", "Karen and Peter Eksempel", "Karen Eksempel of Eksempelton", "Ing. Karel Eksempel", "José de la Eksempel", "Karen Eksempel Jr"):
            self.assertEqual(archive(name), HIDDEN, name)
        for name in ("RWE Npower", "E.ON UK", "EPR Scotland", "Ville de Magog", "K Eksempel Farms", "Karen Eksempel Limited", "Karen Eksempel Farm", "Eksempel City Council", "John Deere Dubuque Works", "San Jose Water", "Low Carbon", "Hazel Capital", "Adam Opel AG", "Moser Baer", "Philip Morris USA - Park 500", "Sidney Sugars Incorporated", "AES Andres", "S4N Worsted/", "U S Bureau of Reclamation", "F/V Parko Xanthi"):
            self.assertEqual(archive(name), name)
        self.assertEqual([archive("Eksempel Renewables (Karen Eksempel)"), archive("Karen Eksempel/ Powergen")], ["Eksempel Renewables", "Powergen"], "the company stays, the person goes")
        self.assertEqual([archive("Eksempel Energy (EE) / Karen Eksempel"), archive("Eksempel Power (Karen Eksempel/Peel Energy)")], ["Eksempel Energy (EE)", "Eksempel Power (Peel Energy)"])
        # two companies with a person's name stay, on the whole name only
        for name in ("John Laing", "Bernard Matthews", "Eksempel Solar/ John Laing", "Eksempel Power (John Laing/Peel Energy)"):
            self.assertEqual(archive(name), name)
        for name in ("John Eksempel", "Bernard Eksempel", "John Laing Eksempel", "John Eksempel Laing", "Karen John Laing", "Mr John Laing"):
            self.assertEqual(archive(name), HIDDEN, name)
        self.assertEqual(archive("Eksempel Solar/ John Eksempel"), "Eksempel Solar")
        self.assertEqual(archive("Eksempel Solar Ltd - Kari - kari@eksempel.com"), "Eksempel Solar Ltd")


class Collectors(unittest.TestCase):
    """The names do not come back at the next run, and a file that is still new enough is cleaned too."""

    def run_on(self, name, rows, collect):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / name
            if rows is not None:
                path.write_text(json.dumps({"schema_version": 1, "generated": now(), "rows": rows}), encoding="utf-8")
            collect(Path(folder))
            text = path.read_text(encoding="utf-8")
            self.assertNotIn("Kari", text)
            return json.loads(text)

    def test_nve_layers(self):
        def answer(url, timeout):
            if "returnCountOnly" in url:
                return {"count": 2}
            return {"type": "FeatureCollection", "features": [{"properties": {"OBJECTID": i, "vannkraftStasjonNavn": "X", "maksYtelse_MW": 2, "vannkraftverkEier": o}, "geometry": {"type": "Point", "coordinates": [10, 61]}} for i, o in ((1, "Kari Eksempel"), (2, "Elva AS"))]}
        for kind in ("stations", "projects"):
            name = f"nve-{kind}-v1.json"
            d = self.run_on(name, None, lambda f: energy_geography.refresh(kind, f, answer))
            self.assertEqual([r["vannkraftverkEier"] for r in d["rows"]], [HIDDEN, "Elva AS"])
            self.assertEqual([r["maksYtelse_MW"] for r in d["rows"]], [2, 2], "the station keeps its size")
            self.assertEqual(d["owners_not_shown"], 1)
            self.run_on(name, [{"id": 1, "vannkraftverkEier": "Kari Eksempel"}], lambda f: energy_geography.refresh(kind, f, None))

    def test_plant_register_and_its_owners(self):
        raw = [{"VannKraftverkID": i, "Navn": f"P{i}", "MaksYtelse": 1, "ElspotomraadeNummer": 1, "HovedEier": "Kari Eksempel" if i % 2 else "Elva AS", "HovedEier_OrgNr": "987654321" if i % 2 else "123456789"} for i in range(1, 121)]

        def collect(folder):
            hydro_extended.refresh_plants(folder / "hydro-plants-v1.json", lambda url, timeout: raw)
            asset_reference.owners(folder)
            self.assertEqual([r["orgnr"] for r in json.loads((folder / "hydro-owners-v1.json").read_text(encoding="utf-8"))["rows"]], ["123456789"])
        d = self.run_on("hydro-plants-v1.json", None, collect)
        self.assertEqual((len(d["rows"]), d["owners_not_shown"]), (120, 60), "every plant stays")
        self.assertNotIn("987654321", json.dumps(d), "nor the number of a private owner")
        self.run_on("hydro-plants-v1.json", [{"id": i, "owner": "Kari Eksempel", "owner_orgnr": "987654321"} for i in range(100)], lambda f: hydro_extended.refresh_plants(f / "hydro-plants-v1.json", None))

    def test_the_first_version_of_the_file(self):
        d = clean("nve-projects-v1.json", {"rows": [{"vannkraftverkEier": "", "ownerNotShown": True}, {"vannkraftverkEier": ""}]})
        self.assertEqual((d["rows"], d["owners_not_shown"]), ([{"vannkraftverkEier": HIDDEN}, {"vannkraftverkEier": ""}], 1), "private stays private, not known stays not known")

    def test_archives(self):
        self.run_on("europe-plants-v1.json", [{"id": "a", "owner": "Mrs Kari Eksempel"}], asset_reference.europe)
        check, global_assets.validate = global_assets.validate, lambda d: d
        try:
            self.run_on(global_assets.FILE, [{"id": "a", "owner": "Mrs Kari Eksempel"}], global_assets.collect)
        finally:
            global_assets.validate = check


@unittest.skipIf(FETCH, "Fetch cleans the files itself")
class PublicFiles(unittest.TestCase):
    def test_the_files_with_the_rule(self):
        found = {name: left(name, json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))) for name in FILES}
        self.assertEqual({k: n for k, n in found.items() if n}, {}, "owners that may not be shown, by file")

    def test_cleaning_again_changes_nothing(self):
        for name in FILES:
            text = (ROOT / "data" / name).read_text(encoding="utf-8")
            self.assertTrue(json.dumps(clean(name, json.loads(text))) == json.dumps(json.loads(text)), name)

    def test_the_owners_list_follows_the_register(self):
        read = lambda n: json.loads((ROOT / "data" / n).read_text(encoding="utf-8"))  # noqa: E731
        self.assertTrue(asset_reference.aggregate(read("hydro-plants-v1.json"))["rows"] == read("hydro-owners-v1.json")["rows"])

    def test_no_titles_and_no_email_addresses_in_any_owner_field(self):
        bad = {}
        for path in sorted((ROOT / "data").rglob("*.json")):
            try:
                n = sum(1 for v in owners(json.loads(path.read_text(encoding="utf-8"))) if MAIL.search(v) or TITLED.search(v))
            except (ValueError, UnicodeDecodeError):
                continue
            if n:
                bad[path.relative_to(ROOT).as_posix()] = n
        self.assertEqual(bad, {}, "owner fields with a title or an email address, by file")


class SiteBuild(unittest.TestCase):
    def test_an_older_copy_is_cleaned_in_the_build(self):
        text = (ROOT / "scripts/build_public_site.py").read_text(encoding="utf-8")
        self.assertIn('for name in OWNER_FILES:clean_file(out/"data"/name)', text)
        self.assertLess(text.index("for name in OWNER_FILES:"), text.index("    generate(out)\n"), "before the plant pages are written")
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "europe-plants-v1.json"
            path.write_text(json.dumps({"rows": [{"owner": "Mr Eksempel"}]}), encoding="utf-8")
            self.assertEqual([clean_file(path), clean_file(path)], [True, False])


if __name__ == "__main__":
    unittest.main()
