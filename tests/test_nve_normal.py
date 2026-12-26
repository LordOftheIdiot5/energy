"""NVE's normal: complete or refused, the twenty years behind it are tested and never assumed, and no rewrite without a change."""
import json, statistics, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import nve_normal as n
from hydro_extended import SOURCE, hydro_backfill


def fill(year, week, area):
    return .3 + ((year * 7 + week * 3 + area * 5) % 60) / 100


def series(years=range(1995, 2027)):
    return [{"omrType": t, "omrnr": a, "iso_aar": y, "iso_uke": w, "fyllingsgrad": fill(y, w, a), "fylling_TWh": 10.0}
            for (t, a) in n.ZONES for y in years for w in range(1, 53)]


def normal(first, last):
    out = []
    for (t, a) in n.ZONES:
        for w in range(1, 53):
            every = [fill(y, w, a) for y in range(1995, 2026)]
            out.append({"omrType": t, "omrnr": a, "iso_uke": w, "minFyllingsgrad": min(every), "maxFyllingsgrad": max(every),
                        "medianFyllingsGrad": statistics.median(fill(y, w, a) for y in range(first, last + 1))})
    return out


class NveNormal(unittest.TestCase):
    def test_the_years_are_found_by_test(self):
        self.assertEqual(n.median_years(series(), n.normals(normal(2006, 2025))), [2006, 2025])
        self.assertEqual(n.median_years(series(), n.normals(normal(2005, 2024))), [2005, 2024])
        self.assertIsNone(n.median_years(series(), n.normals(normal(1995, 2025))), "another method: no years are claimed")

    def test_incomplete_or_impossible_is_refused(self):
        with self.assertRaises(ValueError):
            n.normals(normal(2006, 2025)[:-1])
        bad = normal(2006, 2025); bad[0]["medianFyllingsGrad"] = 1.4
        with self.assertRaises(ValueError):
            n.normals(bad)

    def test_file_is_only_rewritten_on_change(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "n.json"
            n.refresh(p, series(), normal(2006, 2025), "first"); before = p.read_bytes()
            n.refresh(p, series(), normal(2006, 2025), "second"); self.assertEqual(before, p.read_bytes())
            with self.assertRaises(ValueError):
                n.refresh(p, series(range(2020, 2027)), normal(2006, 2025), "third")
            self.assertEqual(before, p.read_bytes(), "a short answer never replaces the file")

    def test_our_history_uses_the_same_method(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "h.json"; p.write_text(json.dumps({"schema_version": 1, "source": SOURCE, "rows": []}))
            raw = [r for r in series() if r["omrType"] == "EL"]
            for r in raw:                                # a reading just over 100% counts in the median and has no row of its own
                if (r["omrnr"], r["iso_aar"], r["iso_uke"]) == (1, 2010, 34):
                    r["fyllingsgrad"] = 1.001
            hydro_backfill(p, raw, "now"); rows = {(r["zone"], r["year"], r["week"]): r for r in json.loads(p.read_text())["rows"]}
            self.assertNotIn(("NO1", 2010, 34), rows)
            for zone, area in (("NO1", 1), ("NO4", 4)):
                v = [1.001 if (area, y) == (1, 2010) else fill(y, 34, area) for y in range(2006, 2026)]
                self.assertAlmostEqual(rows[zone, 2026, 34]["normal_pct"], statistics.median(v) * 100, places=2)

    def test_published_file(self):
        d = json.loads((ROOT / "data/hydro-normal-v1.json").read_text(encoding="utf-8"))
        self.assertEqual({r["zone"] for r in d["rows"]}, set(n.ZONES.values()))
        self.assertGreater(len(d["norway"]), 1600)
        self.assertTrue(d["license"].startswith("https://"))


if __name__ == "__main__":
    unittest.main()
