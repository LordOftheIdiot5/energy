"""The hourly data file for the hour simulation (scripts/nordic_hours.py), on small made-up source files worked out by hand."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import nordic_hours as n


class NordicHours(unittest.TestCase):
    def test_spot_is_imbalance_price_less_its_difference(self):
        self.assertAlmostEqual(n.spot({"imblSalesPrice": 72.20, "imblSpotDifferencePrice": -2.16}), 74.36)
        self.assertIsNone(n.spot({"imblSalesPrice": 72.20, "imblSpotDifferencePrice": None}))

    def test_a_sum_with_a_part_missing_is_missing(self):
        self.assertEqual(n.total(1, 2), 3)
        self.assertIsNone(n.total(1, None))

    def test_flows_are_moved_one_hour_and_three_borders_turned(self):
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "flows").mkdir()
            rows = [("SE4", "DK2", -1185), ("SE2", "SE3", 5682), ("FI", "SE1", -1550), ("NO2", "EN", 1433), ("LV", "EE", 5)]
            (Path(t) / "flows" / "2026-01-10T10.json").write_text(json.dumps([{"OutAreaElspotId": a, "InAreaElspotId": b, "Value": v} for a, b, v in rows]))
            for _ in range(2):       # the second time from the kept pack
                self.assertEqual(n.flows(Path(t)), {("SE4", "DK2", "2026-01-10T09"): 1185, ("SE2", "SE3", "2026-01-10T09"): 5682,
                                                    ("SE1", "FI", "2026-01-10T09"): 1550, ("NO2", "GB", "2026-01-10T09"): 1433})

    def test_what_is_left_over_in_SE1_went_to_NO4(self):
        # SE1 makes 2000 and uses 1200: 800 to send; 500 went to SE2 and 400 to Finland, so 100 came in from NO4
        made = {("SE1", "h"): {"hydro": 2000}}
        flow = {("SE1", "SE2", "h"): 500, ("SE1", "FI", "h"): 400}
        self.assertEqual(n.worked_out(flow, {("SE1", "h"): 1200}, made, "h"), {("NO4", "SE1"): 100})
        self.assertEqual(n.worked_out({}, {("SE1", "h"): 1200}, made, "h"), {("NO4", "SE1"): None})

    def test_least_squares_finds_the_weights(self):
        rows = [[1000, 0], [0, 1000], [1000, 1000], [500, -500]]
        a, b = n.least_squares(rows, [.9 * x - .1 * y for x, y in rows], ridge=1e-6)
        self.assertAlmostEqual(a, .9, 6)
        self.assertAlmostEqual(b, -.1, 6)


if __name__ == "__main__":
    unittest.main()
