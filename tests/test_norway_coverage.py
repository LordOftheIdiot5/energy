"""Nkom's workbooks: small made-up files for the rules, then the published file."""
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import norway_coverage as nc  # noqa: E402

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PLACES = [["Midtre Å", "Vest og Sør", 1, 2], ["Bø", "Nord", 1, 2], ["Bø", "Vest og Sør", 1, 2]]
FIXED_GROUPS = {"A": "x", "C": "Teknologidekning", "E": "Hastighet - alle teknologier på fast bredbånd", "G": "Hastighet for FTB"}
FIXED_HEADS = {"C": "Fiber", "D": "FTB", "E": "≥ 100", "F": "≥ 1000", "G": "≥ 100"}
MOBILE_GROUPS = {"C": "4G", "E": "5G", "G": "4G + 5G"}
MOBILE_HEADS = {"C": "Basis", "D": "≥ 100", "E": "Basis", "F": "≥ 100", "G": "Basis", "H": "≥ 100"}


def book(path, sheets):
    """sheets: {name: [{column: value}]}; text goes in the shared list, as in Nkom's files."""
    shared, parts = [], {}
    for i, rows in enumerate(sheets.values(), 1):
        xml = ""
        for n, row in enumerate(rows, 1):
            cells = ""
            for col, v in row.items():
                if isinstance(v, str):
                    shared.append(v)
                    cells += f'<c r="{col}{n}" t="s"><v>{len(shared) - 1}</v></c>'
                else:
                    cells += f'<c r="{col}{n}"><v>{v!r}</v></c>'
            xml += f'<row r="{n}">{cells}</row>'
        parts[f"xl/worksheets/sheet{i}.xml"] = f'<worksheet xmlns="{MAIN}"><sheetData>{xml}</sheetData></worksheet>'
    parts["xl/sharedStrings.xml"] = f'<sst xmlns="{MAIN}">' + "".join(f"<si><t>{s}</t></si>" for s in shared) + "</sst>"
    parts["xl/workbook.xml"] = f'<workbook xmlns="{MAIN}" xmlns:r="{REL}"><sheets>' + "".join(f'<sheet name="{s}" sheetId="{i}" r:id="r{i}"/>' for i, s in enumerate(sheets, 1)) + "</sheets></workbook>"
    parts["xl/_rels/workbook.xml.rels"] = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(f'<Relationship Id="r{i}" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(sheets) + 1)) + "</Relationships>"
    with zipfile.ZipFile(path, "w") as z:
        for name, text in parts.items():
            z.writestr(name, text)


def county_rows(groups, heads, start):
    letters, rows, n = list(heads), [{"A": "Title"}, groups, {"A": "Fylke", **heads}], start
    for block in (None, "Tettbygde områder", "Spredtbygde områder"):
        if block:
            rows += [{}, {"A": block}]
        for name in ("Vest og sør", "Nord", "Norge"):
            rows.append({"A": name, **{c: round(n + i / 100, 4) for i, c in enumerate(letters)}})
            n += .1
    return rows


def town_rows(groups, heads, start):
    letters, rows, n = list(heads), [{"A": "Title"}, groups, {"A": "Kommune", "B": "Fylke", **heads}], start
    for name, county in (("MIDTRE Å", "VEST OG SØR"), ("BØ", "NORD"), ("BØ", "VEST OG SØR")):
        rows.append({"A": name, "B": county, **{c: round(n + i / 100, 4) for i, c in enumerate(letters)}})
        n += .1
    return rows


class NorwayCoverage(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.fixed = {"Dekning_fbb_fylker_husstander": county_rows(FIXED_GROUPS, FIXED_HEADS, 0), "Dekning_fbb_kommuner_husstander": town_rows(FIXED_GROUPS, FIXED_HEADS, .3)}
        self.mobile = {"Dekning_mob_fylker_husstander": county_rows(MOBILE_GROUPS, MOBILE_HEADS, .05), "Dekning_mob_fylker_areal": county_rows(MOBILE_GROUPS, MOBILE_HEADS, .1)[:6],
                       "Dekning_mob_kommuner_husstander": town_rows(MOBILE_GROUPS, MOBILE_HEADS, .4), "Dekning_mob_kommuner_areal": town_rows(MOBILE_GROUPS, MOBILE_HEADS, .5)}

    def doc(self):
        a, b = Path(self.tmp.name) / "a.xlsx", Path(self.tmp.name) / "b.xlsx"
        book(a, self.fixed)
        book(b, self.mobile)
        return nc.build(a, b, PLACES, 2025, "2026-12-27")

    def test_the_right_cells(self):
        d = self.doc()
        self.assertEqual(list(d["fields"]), ["fibre", "gigabit", "home5g", "home5g100", "land5g", "land"])
        self.assertEqual(d["norway"], {"name": "Norway", "all": [20, 23, 27, 28, 32, 34], "rural": [80, 83, 87, 88, None, None]})
        self.assertEqual([c["name"] for c in d["counties"]], ["Nord", "Vest og Sør"])
        self.assertEqual(d["counties"][1]["all"], [.0, 3, 7, 8, 12, 14])
        self.assertEqual(d["municipalities"], [["Bø", "Nord", 40, 43, 52, 53, 62, 64], ["Bø", "Vest og Sør", 50, 53, 62, 63, 72, 74], ["Midtre Å", "Vest og Sør", 30, 33, 42, 43, 52, 54]])

    def test_missing_is_not_zero(self):
        del self.fixed["Dekning_fbb_kommuner_husstander"][4]["C"]
        del self.fixed["Dekning_fbb_fylker_husstander"][4]["C"]
        d = self.doc()
        self.assertEqual(d["municipalities"][0][2:4], [None, 43])
        self.assertEqual(d["counties"][0]["all"][:2], [None, 13])

    def test_nearly_all_is_not_all(self):
        self.assertEqual([nc.percent(x) for x in ("1", "0", "0.999996", "0.000001", "0.92142")], [100, 0, 99.99, .01, 92.14])

    def test_it_stops_when_something_is_not_as_expected(self):
        for v in (1.2, -.1):
            with self.subTest(share=v), self.assertRaises(ValueError):
                nc.percent(str(v))
        self.mobile["Dekning_mob_kommuner_areal"].pop()
        with self.assertRaisesRegex(ValueError, "same places"):
            self.doc()

    def test_a_moved_or_renamed_column_is_found_or_refused(self):
        for r in self.fixed["Dekning_fbb_fylker_husstander"][2:]:
            if "C" in r:
                r["C"], r["D"] = r["D"], r["C"]
        self.assertEqual(self.doc()["norway"]["all"][0], 20)
        self.fixed["Dekning_fbb_fylker_husstander"][2]["D"] = "Fibre"
        with self.assertRaisesRegex(ValueError, "headings not found"):
            self.doc()

    def test_a_place_that_stands_twice_or_is_unknown(self):
        self.fixed["Dekning_fbb_kommuner_husstander"].append(dict(self.fixed["Dekning_fbb_kommuner_husstander"][-1]))
        with self.assertRaisesRegex(ValueError, "stands twice"):
            self.doc()
        self.fixed["Dekning_fbb_kommuner_husstander"].pop()
        for s in (self.fixed["Dekning_fbb_kommuner_husstander"], self.mobile["Dekning_mob_kommuner_husstander"], self.mobile["Dekning_mob_kommuner_areal"]):
            s[-1]["A"] = "NYBY"
        with self.assertRaisesRegex(ValueError, "not in the list"):
            self.doc()

    def test_published_file(self):
        d = json.loads((ROOT / "data/internet/norway-coverage-v1.json").read_text(encoding="utf-8"))
        self.assertEqual((len(d["counties"]), len(d["municipalities"]), d["year"]), (15, 357, 2025))
        self.assertIn("Nkom", d["attribution"])
        self.assertIsNone(d["licence"])     # none was found: the file does not claim one
        self.assertEqual(list(d["fields"]), list(nc.FIELDS))
        self.assertEqual(d["norway"]["all"], [92.14, 96.3, 99.76, 71.43, 78.49, 83.84])
        self.assertEqual({m[1] for m in d["municipalities"]}, {c["name"] for c in d["counties"]})
        known = {(p[0], p[1]) for p in json.loads((ROOT / "data/norway-places-v1.json").read_text(encoding="utf-8"))["places"]}
        self.assertEqual({(m[0], m[1]) for m in d["municipalities"]} - known, set())
        rows = [d["norway"]["all"], *(c["all"] for c in d["counties"]), *(m[2:] for m in d["municipalities"])]
        for fibre, gigabit, home, fast, land5, land in rows:
            self.assertTrue(all(0 <= v <= 100 for v in (fibre, gigabit, home, fast, land5, land)))
            self.assertLessEqual(fast, home)
            self.assertLessEqual(land5, land)
        for i in range(6):      # the country lies between its lowest and highest county, and a county between its municipalities
            self.assertTrue(min(c["all"][i] for c in d["counties"]) <= d["norway"]["all"][i] <= max(c["all"][i] for c in d["counties"]))
            for c in d["counties"]:
                own = [m[2 + i] for m in d["municipalities"] if m[1] == c["name"]]
                self.assertTrue(min(own) - .01 <= c["all"][i] <= max(own) + .01, (c["name"], i))


if __name__ == "__main__":
    unittest.main()
