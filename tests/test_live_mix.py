import copy
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from live_mix import denmark, settle  # noqa: E402
from publication_policy import project_grid  # noqa: E402

NOW = datetime(2026, 12, 24, 9, 20, tzinfo=timezone.utc)
DK = {"Minutes1UTC": "2026-12-24T09:15:00", "ProductionGe100MW": 639.2, "ProductionLt100MW": 545.3, "SolarPower": 268.1,
      "OffshoreWindPower": 2835.0, "OnshoreWindPower": 1634.2, "Exchange_Sum": -801.6}
STATNETT = {"SE": {"hydro": 12000, "wind": 1500, "nuclear": 6000, "consumption": 21000},
            "DK": {"hydro": 2, "wind": 194, "thermal": 1541, "other": 661, "consumption": 4605}}


def back(hours):
    return (NOW - timedelta(hours=hours)).isoformat()


def run(rows=STATNETT, record=DK, previous=None, now=NOW):
    return settle(copy.deepcopy(rows), record, previous, now)


class Denmark(unittest.TestCase):
    def test_energinet_replaces_statnett(self):
        g = run()
        self.assertEqual(g["byCountry"]["DK"], {"wind": 4469, "solar": 268, "thermal": 1184, "consumption": 5119})
        self.assertEqual(g["since"]["DK"], "2026-12-24T09:15:00+00:00")
        self.assertIn("Energinet", g["denmark"]["source"])
        self.assertEqual(g["mix"]["wind"], 1500 + 4469)
        self.assertEqual(g["generation"], 19500 + 5921)
        self.assertEqual(g["renewableShare"], round((12000 + 1500 + 4469 + 268) / 25421 * 100, 1))

    def test_bad_readings_are_refused(self):
        for bad in ({"Minutes1UTC": "2026-12-24T05:00:00"}, {"SolarPower": None}, {"OnshoreWindPower": float("nan")},
                    {"Exchange_Sum": 99999}, {"OffshoreWindPower": -400}):
            with self.assertRaises(ValueError):
                denmark({**DK, **bad}, NOW)
        with self.assertRaises(KeyError):
            denmark({}, NOW)

    def test_energinet_down_keeps_the_last_reading_with_its_own_time(self):
        first = {**run(), "checkedAt": NOW.isoformat()}
        later = run(record=None, previous=first, now=NOW + timedelta(hours=5))
        self.assertEqual(later["byCountry"]["DK"], first["byCountry"]["DK"])
        self.assertEqual(later["since"]["DK"], "2026-12-24T09:15:00+00:00")
        self.assertNotIn("DK", run(record=None, previous=first, now=NOW + timedelta(hours=80))["byCountry"])

    def test_statnetts_danish_figures_never_come_back(self):
        old = {"byCountry": STATNETT, "checkedAt": back(1)}
        g = run(record=None, previous=old)
        self.assertNotIn("DK", g["byCountry"])
        self.assertNotIn("denmark", g)


class Standstill(unittest.TestCase):
    def test_time_is_when_production_last_changed(self):
        first = {**run(now=NOW - timedelta(hours=6)), "checkedAt": back(6)}
        rows = copy.deepcopy(STATNETT)
        rows["SE"]["consumption"] = 20000        # demand moves, production does not: still standing
        self.assertEqual(run(rows, previous=first)["since"]["SE"], back(6))
        rows["SE"]["wind"] = 1501
        self.assertEqual(run(rows, previous=first)["since"]["SE"], NOW.isoformat())

    def test_a_day_without_movement_is_left_out_until_it_moves(self):
        before = {"byCountry": {"SE": STATNETT["SE"]}, "since": {"SE": back(24)}, "checkedAt": back(1)}
        held = run(previous=before)
        self.assertNotIn("SE", held["byCountry"])
        self.assertEqual(held["mix"]["nuclear"], 0)
        again = run(previous={**held, "checkedAt": back(0)}, now=NOW + timedelta(minutes=5))
        self.assertEqual(again["withheld"]["SE"]["since"], back(24))
        rows = copy.deepcopy(STATNETT)
        rows["SE"]["hydro"] += 1
        moved = run(rows, previous={**held, "checkedAt": back(0)})
        self.assertIn("SE", moved["byCountry"])
        self.assertNotIn("withheld", moved)

    def test_public_file_keeps_the_memory(self):
        # the published file is the only memory between runs, so the projection must not lose it
        before = {"byCountry": {"SE": STATNETT["SE"]}, "since": {"SE": back(30)}, "checkedAt": back(1)}
        g = {**run(previous=before), "flows": [], "source": "Statnett driftsdata",
             "sourceUrl": "https://driftsdata.statnett.no/", "checkedAt": NOW.isoformat()}
        p = project_grid(g)
        self.assertEqual(p, project_grid(p))
        self.assertEqual(p["byCountry"]["DK"]["solar"], 268)
        self.assertEqual((p["withheld"], p["since"], p["denmark"]), (g["withheld"], g["since"], g["denmark"]))
        self.assertNotIn("denmark", project_grid({**g, "denmark": {**g["denmark"], "sourceUrl": "https://example.com/"}}))


if __name__ == "__main__":
    unittest.main()
