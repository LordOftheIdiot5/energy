"""The data files for the maps on near.html (planned projects) and materials and trade (grid equipment)."""
import json
import sys
import unittest
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import grid_equipment_trade as trade  # noqa: E402
import planned_other_countries as plan  # noqa: E402


def load(name):
    return json.loads((ROOT / "data" / name).read_text(encoding="utf-8"))


def register(**k):
    return {"rows": [], "source": "s", "release": "r", "published": "p", "license": "l", "rights": "l", "attribution": "a", **k}


def cube(rows):
    """A small Eurostat answer: {(reporter, partner): value}."""
    dims = {"reporter": sorted({r for r, _ in rows}), "partner": sorted({p for _, p in rows}), "flow": ["1"]}
    value = {str(dims["reporter"].index(r) * len(dims["partner"]) + dims["partner"].index(p)): v for (r, p), v in rows.items()}
    return {"id": list(dims), "size": [len(v) for v in dims.values()], "value": value,
            "dimension": {k: {"category": {"index": {c: i for i, c in enumerate(v)}}} for k, v in dims.items()}}


class Planned(unittest.TestCase):
    def test_british_status_and_missing_size(self):
        row = {"name": " A ", "geometry": [-1.5, 52.0], "technology": "Solar Photovoltaics", "reported_mw": 0, "updated": "2026-01-02", "status_short": "Awaiting Construction"}
        d = plan.gb(register(rows=[row, {**row, "status_short": "Application Refused"}, {**row, "geometry": None}]))
        self.assertEqual(d["rows"], [[-1.5, 52.0, "A", "solar", None, "granted", "2026-01-02"]])     # 0 MW is "not known", never zero
        self.assertEqual(d["leftOut"], {"Application Refused": 1, "No usable place": 1})
        self.assertEqual([plan.size(v) for v in (0.04, 12.34, 0, None, True)], [0.04, 12.3, None, None, None])   # a small one is not rounded to zero

    def test_american_units_become_one_project(self):
        u = {"inventory": "planned", "plant_id": "1", "plant": "P", "coordinates": [-90.0, 30.0], "technology": "Batteries", "nameplate_mw": 10.0,
             "status": "(U) Under construction", "date": "2027-05"}
        d = plan.us(register(rows=[u, {**u, "nameplate_mw": 5.5, "date": "2027-02"}, {**u, "status": "(P) Planned"}, {**u, "inventory": "operating"},
                                   {**u, "status": "(ZZ) New"}, {**u, "plant_id": "2", "nameplate_mw": None}, {**u, "plant_id": "2"}]))
        self.assertEqual(d["byStep"], {"early": 1, "building": 2})
        self.assertIn([-90.0, 30.0, "P", "battery", 15.5, "building", "2027-02"], d["rows"])
        self.assertIn([-90.0, 30.0, "P", "battery", None, "building", "2027-05"], d["rows"])         # one size missing: no sum
        self.assertEqual(d["leftOut"], {"Status not known": 1})

    def test_sea_areas(self):
        ring = [[4, 54], [6, 54], [6, 56], [4, 56], [4, 54]]
        f = {"geometry": {"type": "MultiPolygon", "coordinates": [[[[0, 0], [.1, 0], [.1, .1], [0, 0]]], [ring]]},
             "properties": {"country": "Germany", "name": None, "power_mw": 0, "status": "Approved", "updateyear": None}}
        other = [{**f, "properties": {**f["properties"], **p}} for p in ({"country": "United Kingdom"}, {"status": "Production"})]
        d = plan.sea({"features": [f, *other]}, "now")
        self.assertEqual(d["rows"], [[5.0, 55.0, "", "wind at sea", None, "granted", None, "Germany"]])
        self.assertEqual(sum(d["leftOut"].values()), 2)
        with self.assertRaises(ValueError):
            plan.sea({"features": [{**f, "properties": {**f["properties"], "status": "Something new"}}]}, "now")

    def test_published_files(self):
        box = {"gb": (-9, 49, 3, 62), "us": (-180, 13, 180, 72), "sea": (-32, 26, 32, 67)}
        for n, (w, s, e, north) in box.items():
            d = load(f"planned-{n}-v1.json")
            self.assertEqual(d["count"], len(d["rows"]))
            self.assertEqual(sum(d["byStep"].values()), d["count"])
            self.assertEqual(d["withoutSize"], sum(r[4] is None for r in d["rows"]))
            self.assertTrue(d["attribution"] and d["license"].startswith("http") and d["source"].startswith("https://"))
            for r in d["rows"]:
                self.assertEqual(len(r), len(d["rowFields"]))
                self.assertTrue(w <= r[0] <= e and s <= r[1] <= north, r)
                self.assertTrue(r[4] is None or r[4] > 0, r)
                self.assertIn(r[5], d["steps"])

    def test_files_match_the_registers(self):
        for n, make, src in (("gb", plan.gb, "uk-repd-projects-v1.json"), ("us", plan.us, "eia860m-generators-v1.json")):
            ours, register_now = load(f"planned-{n}-v1.json"), load(src)
            if ours["release"] == register_now["release"]:      # a newer register is no error; our file then says its own date
                self.assertEqual(ours, make(register_now), f"run: python scripts/planned_other_countries.py {n}")


class Trade(unittest.TestCase):
    def test_eu_sums_and_codes(self):
        rows = {("DE", "CN"): 100, ("DE", "XS"): 40, ("DE", "QW"): 5, ("DE", "EXT_EU27_2020"): 145, ("DE", "AT"): 200, ("DE", "INT_EU27_2020"): 200, ("DE", "WORLD"): 345}
        pairs, rest = trade.eu_rows(cube(rows))
        self.assertEqual(pairs, {("CN", "DE"): 100, ("RS", "DE"): 40, ("AT", "DE"): 200})
        self.assertEqual(rest, 5)
        with self.assertRaises(ValueError):
            trade.eu_rows(cube({**rows, ("DE", "EXT_EU27_2020"): 9999}))

    def test_month_with_only_outside_trade_is_not_complete(self):
        full = {(c, "INT_EU27_2020"): 1 for c in trade.EU}
        self.assertTrue(trade.complete(cube(full)))
        self.assertFalse(trade.complete(cube({k: v for k, v in full.items() if k[0] != "MT"})))
        self.assertFalse(trade.complete(cube({(c, "EXT_EU27_2020"): 1 for c in trade.EU})))
        self.assertEqual(trade.back("2026-01", 1), "2025-12")

    def test_ports_are_matched_exactly_or_not_at_all(self):
        towns = trade.town_points("USPS|NAME|INTPTLAT|INTPTLONG\nME|Portland city|43.6|-70.2\nTX|Twin town|1|2\nTX|Twin CDP|3|4\nMO|St. Louis city|38.6|-90.2\n")
        self.assertEqual(trade.port_point("PORTLAND, ME", towns), [-70.2, 43.6])
        self.assertEqual(trade.port_point("ST. LOUIS, MO", towns), [-90.2, 38.6])
        for unsure in ("TWIN, TX", "PORTLAND, OR", "PORTLAND INTL AIRPORT, ME", "CALEXICO-EAST", ""):
            self.assertIsNone(trade.port_point(unsure, towns), unsure)

    def test_published_file(self):
        d, ours = load("grid-equipment-trade-v1.json"), load("equipment-port-imports-v1.json")
        trade.check(d)
        self.assertEqual(d["places"]["portsWithoutPoint"], sum(not p["at"] for p in d["ports"].values()))
        self.assertTrue(all(c["name"] for c in d["countries"].values()))
        if d["us"]["period"] != ours["period"][:7]:
            self.skipTest("The monthly Census file is newer than the trade file")
        for g, o in zip(d["groups"], ours["categories"]):
            self.assertEqual(g["hs6"], o["hs6"])
            self.assertEqual(sum(r[2] for r in g["us"]), o["reportedPortValueUSD"])
            ports = defaultdict(int)
            for _, port, v in g["us"]:
                ports[port] += v
            self.assertEqual(dict(ports), {p["portCode"]: p["valueUSD"] for p in o["ports"] if p["valueUSD"]})


if __name__ == "__main__":
    unittest.main()
