import contextlib
import io
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import flow_direction as watch
from fetch import flow_links

NOON = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)


def feed(**mw):
    """Statnett rows: SE4_DK2=-900 is the reading -900 on the link it calls SE4 to DK2."""
    return [{"OutAreaElspotId": k.split("_")[0], "InAreaElspotId": k.split("_")[1], "Value": v} for k, v in mw.items()]


def minute(at, **mw):
    return {"Minutes1UTC": at.strftime("%Y-%m-%dT%H:%M:%S"), **mw}


def europe(hours, mw):
    """Lithuania's hourly import from Sweden."""
    return {"flows": {"LT": {"neighbours": [{"code": "LV"}, {"code": "SE"}], "hourly": [[h, 5, mw] for h in hours]}}}


class FlowWatch(unittest.TestCase):
    def run_minutes(self, readings, state=None, start=NOON):
        """readings: (Statnett's SE4>DK2 value, Energinet's import from Sweden) every half hour."""
        seen = []
        for i, (ours, theirs) in enumerate(readings):
            now = start + timedelta(minutes=30 * i)
            state = watch.update(state, feed(SE4_DK2=ours), minute(now, Exchange_DK2_SE=theirs, Exchange_Bornholm_SE=0), {}, now)
            seen.append(state["links"]["SE4>DK2"]["status"])
        return state, seen

    def test_todays_signs_are_confirmed(self):
        # Statnett -900 on a turned link is 900 MW to Denmark, which is what Energinet measures.
        self.assertEqual(self.run_minutes([(-900, 890)] * 4)[1], ["confirmed"] * 4)

    def test_statnett_corrects_its_sign(self):
        state, seen = self.run_minutes([(-900, 890)] * 3 + [(900, 890)] * 4)
        self.assertEqual(seen, ["confirmed"] * 3 + ["not confirmed"] * 2 + ["wrong"] * 2)
        # The stored readings are raw, so correcting the list brings the arrow back on the next fetch.
        keep, watch.FLOW_SIGN_TURNED = watch.FLOW_SIGN_TURNED, watch.FLOW_SIGN_TURNED - {("SE4", "DK2")}
        try:
            self.assertEqual(self.run_minutes([(900, 890)], state, NOON + timedelta(hours=4))[1], ["confirmed"])
        finally:
            watch.FLOW_SIGN_TURNED = keep

    def test_small_flows_say_nothing(self):
        self.assertEqual(self.run_minutes([(40, 300), (300, 49)])[1], ["not checked"] * 2)

    def test_a_wrong_link_stays_hidden_when_the_flow_gets_small(self):
        state, _ = self.run_minutes([(900, 890)] * 3)
        _, seen = self.run_minutes([(10, 12)], state, NOON + timedelta(hours=30))
        self.assertEqual(seen, ["wrong"])

    def test_old_or_missing_energinet_minute_is_not_used(self):
        for record in (minute(NOON - timedelta(hours=1), Exchange_DK1_SE=500), {}, minute(NOON, Exchange_DK1_SE=None)):
            self.assertEqual(watch.energinet_values(record, NOON), {})
        self.assertEqual(watch.energinet_values(minute(NOON, Exchange_DK1_SE=500), NOON), {"DK1>SE3": -500})

    def test_energy_charts_hours(self):
        hours = [f"2026-12-20T{h:02d}:00:00Z" for h in (9, 10, 11)]
        # Lithuania imports 690 MW. LT>SE4 is a turned link, so +700 from Statnett also means power into Lithuania.
        for raw, status in ((700, "confirmed"), (-700, "wrong")):
            state = {}
            for h in (9, 10, 11, 12):
                now = NOON.replace(hour=h, minute=20)
                state = watch.update(state, feed(LT_SE4=raw), {}, europe(hours, 690), now)
            self.assertEqual(state["links"]["LT>SE4"]["status"], status)

    def test_flows_without_a_confirmed_direction_are_not_drawn(self):
        rows = feed(SE4_DK2=900, NO2_DK1=300, NO1_NO2=100)
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()) as said:
            get = lambda url: {"records": [minute(NOON, Exchange_DK2_SE=890, Exchange_Bornholm_SE=5, Exchange_DK1_NO=310)]}
            draw, hidden = watch.watch(rows, flow_links(rows), Path(d), get, NOON)
            self.assertEqual(draw, [{"from": "NO2", "to": "DK1", "mw": 300}, {"from": "NO1", "to": "NO2", "mw": 100}])
            self.assertEqual(hidden, [{"areas": ["DK2", "SE4"], "mw": 900, "comparedWith": "Energinet"}])
            path = Path(d) / watch.FILE
            self.assertEqual(watch.check(path, NOON), 0)                       # one reading: hidden, not yet a failure
            for i in (1, 2):
                watch.watch(rows, flow_links(rows), Path(d), lambda u, t=NOON + timedelta(minutes=i): {"records": [
                    minute(t, Exchange_DK2_SE=890, Exchange_Bornholm_SE=5)]}, NOON + timedelta(minutes=i))
            self.assertEqual(watch.check(path, NOON), 1)
            self.assertIn("::error::SE4>DK2", said.getvalue())

    def test_source_down_and_old_check(self):
        def down(url):
            raise OSError
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()):
            rows, path = feed(SE4_DK2=-900), Path(d) / watch.FILE
            self.assertEqual(watch.check(path, NOON), 1)                       # never stored
            self.assertEqual(len(watch.watch(rows, flow_links(rows), Path(d), down, NOON)[0]), 1)
            self.assertEqual(watch.check(path, NOON + timedelta(hours=2)), 0)
            self.assertEqual(watch.check(path, NOON + timedelta(hours=4)), 1)

    def test_readings_are_kept_for_a_day(self):
        state = {}
        for h in range(30):
            state = watch.update(state, feed(SE4_DK2=-900), {}, {}, NOON + timedelta(hours=h))
        self.assertEqual(len(state["samples"]), 24)
        json.dumps(state)


if __name__ == "__main__":
    unittest.main()
