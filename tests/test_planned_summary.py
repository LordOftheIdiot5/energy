"""The figures of the Planned projects page: each station once, pumps in no sum, old entries apart, power and storage never added."""
import json, sys, unittest
from datetime import datetime, timezone
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import planned_summary as p


def ms(day):
    return int(datetime.fromisoformat(day).replace(tzinfo=timezone.utc).timestamp() * 1000)


def st(i, code, mw, day, name=None, case=None):
    return {"id": i, "kdbNr": case or i, "vannkraftStasjonNavn": name or f"S{i}", "konsesjonStatus": code, "konsesjonStatusDato": ms(day), "maksYtelse_MW": mw, "kommuneNavn": "X"}


def gb(i, status, tech, mw, updated, name=None):
    return {"id": str(i), "name": name or f"P{i}", "technology": tech, "reported_mw": mw, "status_short": status, "updated": updated, "geometry": [1.0, 52.0]}


class Planned(unittest.TestCase):
    def nve(self, rows):
        return p.norway({"rows": rows, "generated": "2026-12-24T11:06:22+00:00", "source": "s", "license": "l"})

    def repd(self, rows):
        base = [gb(90, "Under Construction", "Battery", 1, "2026-01-01"), gb(91, "Awaiting Construction", "Battery", 1, "2026-01-01"), gb(92, "Application Submitted", "Battery", 1, "2026-01-01")]
        return p.britain({"rows": base + rows, "release": "2026-10", "published": "2026-11-13", "counts": {"outside_great_britain": 5}, "source": "s", "license": "l", "attribution": "a"})

    def test_station_counts_once_and_pumps_are_in_no_sum(self):
        n = self.nve([st(1, 2, 10, "2025-01-01", "Kivatn", 7), st(2, 2, 12, "2026-01-01", "kivatn ", 7), st(3, 2, 5, "2026-01-01", "Other", 7), st(4, 2, -40, "2026-01-01"), st(5, 3, None, "2026-01-01"), st(6, 4, 0, "2026-01-01")])
        self.assertEqual({k: n["waiting"][k] for k in ("stations", "withSize", "mw", "pumps")}, {"stations": 5, "withSize": 2, "mw": 17, "pumps": 1})   # the newest of the two Kivatn

    def test_old_permissions_stand_apart_on_the_exact_day(self):
        n = self.nve([st(1, 5, 1, "2021-12-24"), st(2, 5, 2, "2021-12-23"), st(3, 25, 4, "2026-03-01"), st(4, 6, 8, "2026-03-01"), st(5, 2, 16, "2011-01-01")])
        self.assertEqual((n["cut"], n["given"]["mw"], n["givenOld"]["mw"], n["givenYear"]["stations"], n["refusedYear"]["stations"], n["waiting"]["stations"], n["waitingOld"]["stations"]), ("2021-12-24", 5, 2, 1, 1, 0, 1))

    def test_early_plans_have_their_own_line(self):
        n = self.nve([st(1, 1, 600, "2025-01-01", "Nedre Driva"), st(2, 11, 165, "2026-01-01"), st(3, 9, 3, "2026-01-01"), st(4, 77, 3, "2026-01-01")])
        self.assertEqual((n["notice"]["mw"], n["draft"]["mw"], n["building"]["stations"], n["waiting"]["stations"]), (600, 165, 1, 0))
        self.assertEqual([(c["code"], c["nve"]) for c in n["codes"]], [(1, "Melding"), (9, "Under bygging"), (11, "Utkast søknad"), (77, "Code 77")])

    def test_britain_two_years_and_no_sum_of_power_and_storage(self):
        b = self.repd([gb(1, "Under Construction", "Wind Offshore", 2955, "2024-10-01"), gb(2, "Under Construction", "Wind Offshore", 2400, "2024-09-30"), gb(3, "Under Construction", "Hydrogen", 7, "2026-01-01"),
                       gb(4, "Awaiting Construction", "Battery", 99, "2025-01-01", "Lane"), gb(5, "Awaiting Construction", "Battery", 1200, "2026-01-01", "Lane"), gb(6, "Awaiting Construction", "Battery", None, "2026-01-01")])
        q = b["building"]
        self.assertEqual((b["cut"], q["projects"], q["power"]["mw"], q["storage"]["mw"], q["hydrogen"]["mw"], b["buildingOld"]["projects"]), ("2024-10-01", 3, 2955, 1, 7, 1))
        self.assertEqual((b["permission"]["projects"], b["permission"]["storage"]["mw"], b["permission"]["noSize"]), (3, 1201, 1))
        self.assertNotIn("mw", q)

    def test_a_stage_that_vanishes_stops_the_build(self):
        with self.assertRaises(ValueError):
            p.britain({"rows": [gb(1, "Under Construction", "Battery", 1, "2026-01-01")], "release": "2026-10", "published": "2026-11-13", "counts": {}, "source": "s", "license": "l", "attribution": "a"})

    def test_the_real_registers(self):
        d = p.build(ROOT / "data"); n, b = d["norway"], d["britain"]; by = {c["code"]: c["stations"] for c in n["codes"]}
        self.assertEqual(n["given"]["stations"] + n["givenOld"]["stations"], sum(by.get(c, 0) for c in p.GIVEN)); self.assertEqual(n["waiting"]["stations"] + n["waitingOld"]["stations"], sum(by.get(c, 0) for c in p.WAITING))
        stage = {s["name"]: s["projects"] for s in b["stages"]}
        self.assertEqual(b["building"]["projects"] + b["buildingOld"]["projects"], stage["Under Construction"])
        for k in p.GB:
            self.assertEqual(sum(r[k]["projects"] for r in b["kinds"]), b[k]["projects"])
        self.assertTrue(all(c["code"] in p.CODES for c in n["codes"]), "a stage NVE added needs a name")
        text = json.dumps(d, ensure_ascii=False); self.assertLess(len(text), 40000); self.assertNotIn("vannkraftverkEier", text); self.assertNotIn("Private owner", text)


if __name__ == "__main__":
    unittest.main()
