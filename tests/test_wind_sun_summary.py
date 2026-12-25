"""The figures of the Solar & Wind page: twelve whole months or nothing, old countries by year, no source mixed with another."""
import json, sys, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import wind_sun_summary as W


def ssb(values, area="NO", what="VindKraft"):
    return [{"period": p, "measure": what, "dimensions": {"Prisomraade": area}, "labels": {"Prisomraade": area}, "value": v} for p, v in values.items()]


def norway(rows):
    return W.norway({"rows": rows, "generated": "2026-12-15T00:00:00Z", "source_page": "s", "license": "l"})


MONTHS = [f"{y}M{m:02d}" for y in (2024, 2025) for m in range(1, 13)]
fuel = lambda twh, share: {"twh": twh, "share": share}
land = lambda name, rows, kind="Country or economy": {"name": name, "type": kind, "rows": rows}


def ember(monthly, yearly=None):
    yearly = yearly or [land(g["name"], [{"period": "2024", "solar": fuel(1, 5), "wind": fuel(2, 10)}, {"period": "2025", "solar": fuel(3, 10), "wind": fuel(2, 8)}], g["type"]) for g in monthly]
    return W.ember({"yearly": {"geographies": yearly, "sourceModified": "2026-12-01T00"}, "monthly": {"geographies": monthly, "sourceModified": "2026-12-21T00"}})


def run(first, n, solar=fuel(1.0, 10.0), wind=fuel(2.0, 20.0)):
    return [{"period": W.name(W.at(first) + i), "solar": solar, "wind": wind} for i in range(n)]


class Summary(unittest.TestCase):
    def test_twelve_months_against_the_twelve_before(self):
        rows = [r for w in ("VindKraft", "SolKraft", "ProdTotal") for r in ssb({p: 1e6 if p < "2025" else 2e6 for p in MONTHS}, what=w)]
        n = norway(rows)
        self.assertEqual((n["from"], n["to"], n["wind"]), ("2025-01", "2025-12", {"now": 24, "before": 12}))

    def test_a_missing_month_is_no_sum_and_not_zero(self):
        rows = ssb({p: None if p == "2025M03" else 1e6 for p in MONTHS}) + ssb({p: 1e6 for p in MONTHS}, what="SolKraft") + ssb({p: 1e6 for p in MONTHS}, what="ProdTotal")
        n = norway(rows)
        self.assertEqual((n["wind"], n["solar"]["now"], n["year"]["period"]), ({"now": None, "before": 12}, 12, "2024"))

    def test_an_old_country_gets_its_last_year(self):
        d = ember([land("New", run("2024-12", 24)), land("Old", run("2024-08", 24)), land("Edge", run("2024-09", 24))])
        P = {p["name"]: p for p in d["places"]}
        self.assertIn("from", P["New"]); self.assertIn("from", P["Edge"])      # August 2026 against November: three months
        self.assertNotIn("from", P["Old"]); self.assertEqual((P["Old"]["to"], P["Old"]["year"]["period"]), ("2026-07", "2025"))

    def test_all_power_made_comes_from_amount_and_share(self):
        P = ember([land("A", run("2024-12", 24)), land("B", run("2024-12", 24, fuel(0.001, 0.01), fuel(0.001, 0.02)))])["places"]
        self.assertEqual(P[0]["all"]["now"], 120)
        self.assertIsNone(P[1]["all"]["now"])      # the rounding is too coarse to say

    def test_no_wind_reported_is_no_figure(self):
        p = ember([land("A", run("2024-12", 24, wind=None))])["places"][0]
        self.assertIsNone(p["wind"]["now"]); self.assertEqual(p["solar"]["now"], 12)

    def test_first_year_only_when_it_stayed(self):
        y = lambda *v: [land("World", [{"period": str(2020 + i), "solar": fuel(s, 1), "wind": fuel(w, 1)} for i, (s, w) in enumerate(v)], "Region"), land("A", [{"period": "2022", "solar": fuel(1, 1), "wind": fuel(1, 1)}])]
        m = [land("A", run("2024-12", 24))]
        self.assertEqual(ember(m, y((1, 2), (2, 3), (4, 3)))["first"]["year"], "2022")
        self.assertIsNone(ember(m, y((1, 2), (4, 3), (2, 3)))["first"])
        self.assertIsNone(ember(m, y((4, 2), (4, 3), (5, 3)))["first"])      # already so when the figures begin

    def test_regions_never_among_the_largest(self):
        d = ember([land("World", run("2024-12", 24), "Region"), land("A", run("2024-12", 24))])
        self.assertEqual([r["name"] for r in d["top"]["solar"]], ["A"]); self.assertEqual(d["top"]["countries"], 1)

    def test_the_real_files(self):
        read = lambda f: json.loads((ROOT / "data" / f).read_text(encoding="utf-8"))
        doc = read("ssb-14093-v1.json"); n = W.norway(doc)
        get = lambda what, area: {r["period"]: r["value"] for r in doc["rows"] if r["measure"] == what and r["dimensions"]["Prisomraade"] == area}
        wind = get("VindKraft", "NO"); last = sorted(p for p in wind if p <= n["to"].replace("-", "M"))[-12:]
        # This also runs before each hourly collection, so a gap in the source must not fail it: then there is no sum
        if n["wind"]["now"] is None:
            self.assertTrue(any(wind[p] is None for p in last) or len(last) < 12)
        else:
            self.assertAlmostEqual(n["wind"]["now"], sum(wind[p] for p in last) / 1e6, 5)
            if all(a["wind"] is not None for a in n["areas"]):
                self.assertAlmostEqual(sum(a["wind"] for a in n["areas"]), n["wind"]["now"], 3)      # the areas add up to the country
        e = read("ember-renewables-v1.json"); d = W.ember(e); world = next(p for p in d["places"] if p["name"] == "World")
        rows = next(g for g in e["monthly"]["geographies"] if g["name"] == "World")["rows"][-12:]
        if all(r["solar"] and r["solar"]["twh"] is not None for r in rows):
            self.assertAlmostEqual(world["solar"]["now"], sum(r["solar"]["twh"] for r in rows), 5)
        self.assertEqual((world["from"], world["to"]), (rows[0]["period"], rows[-1]["period"]))
        self.assertFalse([p["name"] for p in d["places"] if "from" in p and p["all"]["now"] and max(p[f]["now"] or 0 for f in ("wind", "solar")) > p["all"]["now"]])


if __name__ == "__main__":
    unittest.main()
