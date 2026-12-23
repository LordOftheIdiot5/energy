import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from fetch import FLOW_SIGN_TURNED, flow_links


def row(a, b, mw):
    return {"OutAreaElspotId": a, "InAreaElspotId": b, "Value": mw}


class FlowDirection(unittest.TestCase):
    def test_four_links_are_turned(self):
        for a, b in FLOW_SIGN_TURNED:
            self.assertEqual(flow_links([row(a, b, 500.2)]), [{"from": b, "to": a, "mw": 500}])
            self.assertEqual(flow_links([row(a, b, -500.2)]), [{"from": a, "to": b, "mw": 500}])

    def test_all_other_links_keep_their_sign(self):
        for a, b in (("NO2", "DK1"), ("SE4", "PL"), ("FI", "SE3"), ("SE3", "SE4"), ("DK2", "DE")):
            self.assertEqual(flow_links([row(a, b, 40)]), [{"from": a, "to": b, "mw": 40}])
            self.assertEqual(flow_links([row(a, b, -40)]), [{"from": b, "to": a, "mw": 40}])

    def test_only_statnetts_own_name_order_is_turned(self):
        # If Statnett ever renames a link the other way round, the correction must not follow it blindly.
        self.assertEqual(flow_links([row("DK2", "SE4", 10)]), [{"from": "DK2", "to": "SE4", "mw": 10}])

    def test_empty_values_and_order(self):
        rows = [row("NO1", "NO2", None), row("NO1", "NO3", 0.3), row("NO1", "NO5", -20), row("SE2", "SE3", 6989)]
        self.assertEqual([l["mw"] for l in flow_links(rows)], [6989, 20])
        self.assertEqual(flow_links(None), [])


if __name__ == "__main__":
    unittest.main()
