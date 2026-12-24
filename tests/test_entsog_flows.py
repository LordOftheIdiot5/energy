import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import entsog_flows as e  # noqa: E402

NOW = datetime(2026, 12, 21, 9, 0, tzinfo=timezone.utc)


def row(cc, day, adjacent, direction, kwh, bz=None, status="Provisionnal", ends=None):
    start = datetime.fromisoformat(day + "T06:00:00+01:00")
    return {"indicator": "Physical Flow", "periodType": "day", "unit": "kWh/d", "countryKey": cc,
            "countryLabel": cc + " name", "bzKey": bz or (cc + "---------"), "directionKey": direction,
            "adjacentSystemsKey": adjacent, "value": kwh, "flowStatus": status,
            "periodFrom": start.isoformat(), "periodTo": ends or (start + timedelta(days=1)).isoformat(),
            "lastUpdateDateTime": day + "T08:00:00+01:00"}


def sample():
    rows = []
    for day in ("2026-12-19", "2026-12-20"):
        rows += [
            row("DE", day, "LNG Terminals", "entry", 250e6, bz="DE-THE-----"),
            row("DE", day, "Storage", "exit", 190e6, bz="DE-THE-----"),
            row("DE", day, "Storage", "entry", 36e6, bz="DE-THE-----"),
            row("DE", day, "TransmissionNL---------", "entry", 1000e6, bz="DE-THE-----"),
            row("DE", day, "TransmissionNL---------", "entry", 500e6, bz="DE-THE-----"),
            row("DE", day, "TransmissionPL---------", "exit", 100e6, bz="DE-THE-----"),
            row("DE", day, "TransmissionDE-THE-----", "entry", 999e6, bz="DE-THE-----"),  # own zone
            row("UK", day, "TransmissionUK-IUK", "entry", 50e6, bz="UK---------"),       # same country
            row("UK", day, "IE---------|TransmissionUK-NI", "exit", 20e6, bz="UK---------"),
            row("UK", day, "Final Consumers", "entry", 3e6, bz="UK---------"),           # unmapped
        ]
    rows.append(row("DE", "2026-12-21", "TransmissionNL---------", "entry", 111e6, bz="DE-THE-----"))  # running
    rows.append({**row("DE", "2026-12-20", "Storage", "exit", 1e6), "indicator": "Allocation"})
    return rows


class EntsogFlows(unittest.TestCase):
    def doc(self, rows=None):
        return e.document(e.project(rows or sample(), NOW), NOW, e.request_url(NOW))

    def test_projection(self):
        d = e.validate(self.doc())
        self.assertEqual(d["days"], ["2026-12-19", "2026-12-20"])  # the running gas day is left out
        de = dict(zip(d["rowFields"], d["countries"]["DE"]["rows"][-1]))
        self.assertEqual((de["lng"], de["storageInjection"], de["storageWithdrawal"]), (250.0, 190.0, 36.0))
        self.assertEqual((de["imports"], de["exports"]), (1500.0, 100.0))  # own zone is not an import
        self.assertIsNone(de["production"])  # nothing reported: null, not zero
        self.assertEqual(de["status"], "provisional")
        self.assertEqual(d["countries"]["DE"]["neighbours"]["NL"], [["2026-12-19", 1500.0, None], ["2026-12-20", 1500.0, None]])
        self.assertEqual(d["countries"]["DE"]["latestGasDay"], "2026-12-20")
        self.assertEqual(d["attribution"], "ENTSOG TP [21-12-2026] https://transparency.entsog.eu/")

    def test_same_country_zones_and_combined_keys(self):
        d = self.doc()
        uk = d["countries"]["UK"]
        self.assertEqual(sorted(uk["neighbours"]), ["IE+UK-NI"])  # UK-IUK is transit inside the country
        r = dict(zip(d["rowFields"], uk["rows"][-1]))
        self.assertEqual((r["imports"], r["exports"], r["otherEntry"]), (None, 20.0, 3.0))
        self.assertEqual(e.neighbour("Transmission"), "unspecified")
        self.assertIsNone(e.neighbour("Storage"))

    def test_missing_value_makes_the_total_unknown(self):
        rows = sample() + [row("DE", "2026-12-20", "TransmissionNL---------", "entry", None, bz="DE-THE-----")]
        d = self.doc(rows)
        de = dict(zip(d["rowFields"], d["countries"]["DE"]["rows"][-1]))
        self.assertIsNone(de["imports"])
        self.assertEqual(dict(zip(d["rowFields"], d["countries"]["DE"]["rows"][0]))["imports"], 1500.0)

    def month(self, change=lambda day, rows: rows):
        out = []
        for i in range(1, 21):
            day = f"2026-12-{i:02d}"
            big = {**row("UK", day, "Distribution", "exit", 1900e6), "operatorKey": "BIG"}
            small = {**row("UK", day, "Final Consumers", "exit", 2e6 if i % 2 else 0), "operatorKey": "SMALL"}
            store = {**row("UK", day, "Storage", "entry", 0 if i > 5 else 50e6), "operatorKey": "STORE"}
            out += change(day, [big, small, store])
        return e.validate(self.doc(out))["countries"]["UK"]["incomplete"]

    def test_missing_operator_is_marked(self):
        last = "2026-12-20"
        self.assertEqual(self.month(), {})      # a store at rest and a small user at zero are not gaps
        self.assertEqual(self.month(lambda d, r: r[1:] if d == last else r), {last: ["distribution"]})
        zero = lambda d, r: [{**r[0], "value": 0}, *r[1:]] if d == last else r
        self.assertEqual(self.month(zero), {last: ["distribution"]})   # ENTSOG shows some missing reports as 0
        self.assertEqual(self.month(lambda d, r: r[:2] if d == last else r), {last: ["storageWithdrawal"]})
        self.assertEqual(self.doc()["countries"]["DE"]["incomplete"], {})   # two days are too few to know what is usual

    def test_incomplete_is_checked(self):
        d = self.doc()
        d["countries"]["DE"]["incomplete"] = {"2026-12-20": ["other"]}
        with self.assertRaises(ValueError):
            e.validate(d)
        del d["countries"]["DE"]["incomplete"]     # files from before the mark existed stay valid
        e.validate(d)

    def test_refusals(self):
        with self.assertRaises(ValueError):
            e.project([], NOW)
        with self.assertRaises(ValueError):
            e.project(sample() + [row("DE", "2026-12-20", "Storage", "exit", float("nan"))], NOW)
        d = self.doc()
        with self.assertRaises(ValueError):
            e.validate({**d, "attribution": "ENTSOG TP [01-01-2026] https://transparency.entsog.eu/"})
        with self.assertRaises(ValueError):
            e.validate({**d, "termsUrl": "https://example.com"})

    def test_refresh_throttle_and_keep_previous(self):
        calls = []

        def get(url):
            calls.append(url)
            return {"aggregatedData": sample()}
        with tempfile.TemporaryDirectory() as tmp:
            self.assertIsNotNone(e.refresh(tmp, get=get, now=NOW))
            self.assertIn("indicator=Physical%20Flow", calls[0])
            self.assertIsNone(e.refresh(tmp, get=get, now=NOW + timedelta(hours=2)))
            self.assertEqual(len(calls), 1)
            before = (Path(tmp) / e.NAME).read_bytes()

            def broken(url):
                raise OSError("down")
            with self.assertRaises(OSError):
                e.refresh(tmp, get=broken, now=NOW + timedelta(hours=7))
            self.assertEqual((Path(tmp) / e.NAME).read_bytes(), before)
            with self.assertRaises(ValueError):
                e.refresh(tmp, get=lambda u: {"aggregatedData": []}, now=NOW + timedelta(hours=7))
            self.assertEqual((Path(tmp) / e.NAME).read_bytes(), before)
            json.loads(before)


class EntsogHourly(unittest.TestCase):
    def rows(self):
        out = []

        def hour(t, points, value=10e6, ends=None):
            start = datetime(2026, 12, 21, 0, tzinfo=timezone.utc) + timedelta(hours=t)
            for i in range(points):
                out.append({**row("DE", "2026-12-21", "TransmissionNL---------", "entry", value, bz="DE-THE-----"),
                            "periodType": "hour", "unit": "kWh/h", "periodFrom": start.isoformat(),
                            "periodTo": (start + timedelta(hours=1)).isoformat()})
        for t in range(6):
            hour(t, 20)
        hour(6, 19)           # 95% of 20: counts
        hour(7, 12)           # half reported: blank
        hour(8, 2, value=0)   # two placeholder zeros: blank
        hour(12, 20, value=0)  # a future hour: dropped
        return out

    def test_partial_and_future_hours(self):
        now = datetime(2026, 12, 21, 9, 30, tzinfo=timezone.utc)
        d = e.validate(e.document(e.project(self.rows(), now, "hour"), now, e.request_url(now, "hour"), "hour"), "hour")
        self.assertEqual(d["unit"], "GWh/h")
        self.assertEqual(d["hours"][-1], "2026-12-21T08:00:00Z")  # nothing after now
        de = {r[0]: dict(zip(d["rowFields"], r)) for r in d["countries"]["DE"]["rows"]}
        self.assertEqual(de["2026-12-21T05:00:00Z"]["imports"], 200.0)
        self.assertEqual(de["2026-12-21T06:00:00Z"]["imports"], 190.0)
        self.assertIsNone(de["2026-12-21T07:00:00Z"]["imports"])
        self.assertIsNone(de["2026-12-21T08:00:00Z"]["imports"])
        self.assertEqual(d["countries"]["DE"]["latestHour"], "2026-12-21T06:00:00Z")
        self.assertIn("periodType=hour", e.request_url(now, "hour"))
        with self.assertRaises(ValueError):
            e.validate(d)  # an hourly file is not a daily file

    def test_reference_follows_the_gas_day(self):
        # Gas day 20 Dec (until 05:00 UTC on 21 Dec) has 20 points an hour; gas day 21 Dec has 18 (fewer points
        # report), then a half-reported hour. 18 of 20 would fail a whole-window reference; per gas day it passes.
        pts = {f"2026-12-21T{h:02d}:00:00Z": 20 for h in range(0, 5)}
        pts.update({f"2026-12-21T{h:02d}:00:00Z": 18 for h in range(5, 10)})
        pts["2026-12-21T10:00:00Z"] = 9
        refs = e.hour_references(pts)
        self.assertEqual(refs["2026-12-21T04:00:00Z"], 20)
        self.assertEqual(refs["2026-12-21T05:00:00Z"], 18)
        self.assertEqual(refs["2026-12-21T10:00:00Z"], 18)
        # Too early in a gas day to know its usual count: the previous gas day's reference stands.
        early = {**{f"2026-12-21T{h:02d}:00:00Z": 20 for h in range(0, 5)},
                 "2026-12-21T05:00:00Z": 18, "2026-12-21T06:00:00Z": 18}
        self.assertEqual(e.hour_references(early)["2026-12-21T06:00:00Z"], 20)
        self.assertEqual(e.gas_day_of_hour("2026-12-21T04:00:00Z"), "2026-12-20")
        self.assertEqual(e.gas_day_of_hour("2026-07-01T04:00:00Z"), "2026-07-01")  # summer: 06:00 CEST = 04:00 UTC
        self.assertEqual(e.gas_day_of_hour("2026-07-01T03:00:00Z"), "2026-06-30")

    def test_hourly_refresh_interval(self):
        now = datetime(2026, 12, 21, 9, 30, tzinfo=timezone.utc)
        calls = []

        def get(url):
            calls.append(url)
            return {"aggregatedData": self.rows()}
        with tempfile.TemporaryDirectory() as tmp:
            e.refresh(tmp, get=get, now=now, period="hour")
            self.assertIsNone(e.refresh(tmp, get=get, now=now + timedelta(minutes=30), period="hour"))
            self.assertIsNotNone(e.refresh(tmp, get=get, now=now + timedelta(minutes=57), period="hour"))
            self.assertEqual(len(calls), 2)
            self.assertTrue((Path(tmp) / e.HOURLY_NAME).exists() and not (Path(tmp) / e.NAME).exists())


if __name__ == "__main__":
    unittest.main()
