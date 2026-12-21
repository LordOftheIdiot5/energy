import json, sys, tempfile, unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import europe_grid as g

NOW = datetime(2026, 12, 21, 7, 40, tzinfo=timezone.utc)
LIC = "CC BY 4.0 (creativecommons.org/licenses/by/4.0), attribution: energy-charts.info"


def stamps(n, minutes=15, end=datetime(2026, 12, 21, 6, 45, tzinfo=timezone.utc)):
    return [(end - timedelta(minutes=minutes * (n - 1 - i))).astimezone(timezone(timedelta(hours=1))).isoformat()
            for i in range(n)]


def power(ec="de", n=96, tail=None, minutes=15, extra=None, lic=LIC):
    series = ["nuclear", "fossil_gas", "wind_onshore", "solar", "hydro_pumped_storage", "load",
              "cross_border_electricity_trading", "renewable_share_of_load", "battery_consumption"] + (extra or [])
    data = []
    for i, ts in enumerate(stamps(n, minutes)):
        v = {"nuclear": 5000.0, "fossil_gas": 9000.0 + i, "wind_onshore": 4000.0, "solar": 0.0,
             "hydro_pumped_storage": 50.0, "load": 20000.0, "cross_border_electricity_trading": -1200.0,
             "renewable_share_of_load": 20.0, "battery_consumption": -3.0}
        for e in extra or []:
            v[e] = 10.0
        data.append({"timestamp": ts, "values": v})
    if tail:
        tail(data)
    return {"schema_version": "2.0", "endpoint": "public_power", "country": ec, "timezone": "Europe/Berlin",
            "interval_minutes": minutes, "unit": "MW", "generated_at": "2026-12-21T08:30:00+01:00",
            "series": [{"id": s} for s in series], "data": data, "license": lic, "deprecated": False}


def flows(ec="fr", n=96, tail=None):
    data = []
    for ts in stamps(n):
        data.append({"timestamp": ts, "values": {"belgium": -1.2, "spain": 2.5, "germany": -2.0, "sum": -0.7}})
    if tail:
        tail(data)
    return {"schema_version": "2.0", "endpoint": "cbpf", "country": ec, "timezone": "Europe/Paris",
            "interval_minutes": 15, "unit": "GW", "generated_at": "2026-12-21T08:30:00+01:00",
            "attributes": {"sign_convention": "positive = import, negative = export"},
            "series": [{"id": s} for s in ("belgium", "spain", "germany", "sum")], "data": data,
            "license": LIC, "deprecated": False}


def frequency(n=3600):
    start = NOW - timedelta(seconds=n)
    data = [{"timestamp": (start + timedelta(seconds=i)).isoformat(), "values": {"frequency": 50.0 + (i % 7 - 3) / 1000}}
            for i in range(n)]
    return {"schema_version": "2.0", "endpoint": "frequency", "country": "de", "timezone": "UTC", "unit": "Hz",
            "attributes": {"region": "DE-Freiburg"}, "data": data, "license": LIC, "deprecated": False}


class Projection(unittest.TestCase):
    def test_power_latest_and_hourly(self):
        p = g.project_power(power(), "de", NOW)
        self.assertEqual(p["latest"]["timeUtc"], "2026-12-21T06:45:00Z")
        self.assertEqual(p["latest"]["mixMw"]["nuclear"], 5000.0)
        self.assertEqual(p["latest"]["mixMw"]["hydro"], 50.0)
        self.assertEqual(p["latest"]["netImportMw"], -1200.0)
        self.assertNotIn("battery", json.dumps(p["latest"]["mixMw"]))  # consumption is never generation
        self.assertEqual(len(p["hourly"]), 24)
        self.assertEqual(p["hourly"][-1][0], "2026-12-21T06:00:00Z")
        self.assertEqual(len(p["hourly"][-1]), 1 + len(g.HOURLY_FIELDS))
        self.assertEqual(p["groupsReported"], ["nuclear", "hydro", "windOnshore", "solar", "gas"])

    def test_partial_trailing_points_are_skipped(self):
        def tail(d):  # newest point: gas not yet reported as 0, older: load missing
            d[-1]["values"]["fossil_gas"] = 0.0
            d[-2]["values"]["load"] = None
        p = g.project_power(power(tail=tail), "de", NOW)
        self.assertEqual(p["latest"]["timeUtc"], "2026-12-21T06:15:00Z")
        self.assertIsNone(p["hourly"][-1][1])  # the 06:00 hour lost a load point: blank, not averaged

    def test_minor_missing_series_is_named(self):
        def tail(d):
            d[-1]["values"]["hydro_pumped_storage"] = None
        p = g.project_power(power(tail=tail), "de", NOW)
        self.assertEqual(p["latest"]["timeUtc"], "2026-12-21T06:45:00Z")
        self.assertEqual(p["latest"]["missingSeries"], ["hydro_pumped_storage"])
        self.assertIsNone(p["latest"]["mixMw"]["hydro"])

    def test_unknown_series_goes_to_other_and_is_named(self):
        p = g.project_power(power(extra=["hydro_marine"]), "de", NOW)
        self.assertEqual(p["otherIncludes"], ["hydro_marine"])
        self.assertEqual(p["latest"]["mixMw"]["other"], 10.0)

    def test_refuses_restricted_licence_or_wrong_country(self):
        with self.assertRaises(ValueError):
            g.project_power(power(lic="restricted to private and internal use"), "de", NOW)
        with self.assertRaises(ValueError):
            g.project_power(power(ec="fr"), "de", NOW)
        bad = power()
        bad["data"][3]["values"]["nuclear"] = float("nan")
        with self.assertRaises(ValueError):
            g.project_power(bad, "de", NOW)

    def test_flows_trailing_zeros_and_units(self):
        def tail(d):
            d[-1]["values"] = {"belgium": -0.8, "spain": 0.0, "germany": 0.0, "sum": -0.8}
        f = g.project_flows(flows(tail=tail), "fr", NOW)
        self.assertEqual(f["latest"]["timeUtc"], "2026-12-21T06:30:00Z")
        self.assertEqual(f["latest"]["byNeighbourMw"]["spain"], 2500.0)
        self.assertEqual([n["code"] for n in f["neighbours"]], ["BE", "ES", "DE"])
        self.assertEqual(f["hourly"][-1][0], "2026-12-21T05:00:00Z")  # 06:00 hour holds a partial point

    def test_frequency_minutes(self):
        f = g.project_frequency(frequency(), NOW)
        self.assertEqual(len(f["minutes"]), 60)
        self.assertTrue(49.99 < f["minutes"][-1][1] < 50.01)
        bad = frequency(120)
        bad["data"][5]["values"]["frequency"] = 60.0
        with self.assertRaises(ValueError):
            g.project_frequency(bad, NOW)


class FakeClock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t

    def sleep(self, s):
        self.t += s


class Run(unittest.TestCase):
    def fake_get(self, calls, limited=()):
        def get(path):
            calls.append(path)
            endpoint, q = path.split("?", 1)
            if endpoint in limited:
                raise g.RateLimited(60)
            if endpoint == "frequency":
                return frequency(600)
            ec = q.split("country=")[1].split("&")[0]
            return power(ec) if endpoint == "public_power" else flows(ec)
        return get

    def test_budget_rate_limit_and_rotation(self):
        clock, calls = FakeClock(), []
        with tempfile.TemporaryDirectory() as tmp:
            d = g.refresh(tmp, get=self.fake_get(calls), now=NOW, clock=clock, sleep=clock.sleep, budget=150)
            power_calls = [c for c in calls if c.startswith("public_power")]
            # burst 4 + 2/min over 150 s = 9 at most: never more than the published limit
            self.assertLessEqual(len(power_calls), 9)
            self.assertGreaterEqual(len(power_calls), 8)
            first = set(d["countries"])
            self.assertIn("DE", first)
            g.validate(d, NOW)
            # The next run starts with the countries never fetched, then the oldest.
            later = NOW + timedelta(minutes=30)
            calls.clear()
            d2 = g.refresh(tmp, get=self.fake_get(calls), now=later, clock=FakeClock(), sleep=lambda s: None, budget=150)
            nxt = [c.split("country=")[1].split("&")[0] for c in calls if c.startswith("public_power")]
            self.assertFalse({g.COUNTRIES[c][0] for c in first} & set(nxt))
            self.assertTrue(first <= set(d2["countries"]))  # earlier countries kept with their own fetch time
            self.assertEqual(d2["countries"]["DE"]["fetchedAt"], "2026-12-21T07:40:00Z")

    def test_parallel_endpoints_overlap_slow_responses(self):
        # Real clock, budget inside the burst: each endpoint has its own thread, so two slow endpoints take about
        # as long as one, and the report carries their timings.
        import time
        base = self.fake_get([])

        def slow(path):
            if not path.startswith("frequency"):
                time.sleep(0.3)
            return base(path)
        began = time.monotonic()
        fresh, report = g.collect({}, NOW, get=slow, budget=1.0)
        elapsed = time.monotonic() - began
        self.assertEqual(report["seconds"]["public_power"]["requests"], report["seconds"]["cbpf"]["requests"])
        n = report["seconds"]["cbpf"]["requests"]
        self.assertGreaterEqual(n, 3)            # each endpoint ran about 1.0 s / 0.3 s requests
        self.assertLess(elapsed, 2 * n * 0.3)    # serial would take 2n x 0.3 s
        self.assertGreaterEqual(report["seconds"]["cbpf"]["mean"], 0.3)
        self.assertEqual(len(fresh["countries"]), n)
        self.assertEqual(len(fresh["flows"]), n)
        self.assertLessEqual(n, g.BURST)         # never above the per-endpoint burst within one second

    def test_rate_limited_endpoint_stops_but_others_continue(self):
        clock, calls = FakeClock(), []
        with tempfile.TemporaryDirectory() as tmp:
            d = g.refresh(tmp, get=self.fake_get(calls, limited=("public_power",)), now=NOW, clock=clock,
                          sleep=clock.sleep, budget=150)
            # A first 429 waits and retries the same request; the second closes the endpoint for the run.
            self.assertEqual(len([c for c in calls if c.startswith("public_power")]), 2)
            self.assertFalse(d["countries"])
            self.assertTrue(d["flows"])

    def test_single_rate_limit_waits_then_resumes(self):
        clock, calls, hits = FakeClock(), [], []
        base = self.fake_get(calls)

        def get(path):
            if path.startswith("cbpf") and len([c for c in calls if c.startswith("cbpf")]) == 3 and not hits:
                hits.append(clock())
                calls.append(path)
                raise g.RateLimited(90)
            return base(path)
        with tempfile.TemporaryDirectory() as tmp:
            d = g.refresh(tmp, get=get, now=NOW, clock=clock, sleep=clock.sleep, budget=600)
        flows = [c for c in calls if c.startswith("cbpf")]
        self.assertEqual(flows[3], flows[4])          # the limited request is retried first
        self.assertGreater(len(d["flows"]), 8)        # and the endpoint keeps going afterwards
        self.assertLessEqual(len(flows), 4 + 1 + 20)  # never above burst + 2 a minute over 600 s, plus the retry

    def test_nothing_collected_keeps_previous_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / g.NAME
            p.write_text("previous", encoding="utf-8")
            def fail(path):
                raise OSError("down")
            with self.assertRaises(RuntimeError):
                g.refresh(tmp, get=fail, now=NOW, clock=FakeClock(), sleep=lambda s: None, budget=10)
            self.assertEqual(p.read_text(encoding="utf-8"), "previous")

    def test_failed_country_moves_to_the_back(self):
        def get(path):
            if path.startswith("public_power?country=de"):
                raise OSError("404")
            return self.fake_get([])(path)
        with tempfile.TemporaryDirectory() as tmp:
            d = g.refresh(tmp, get=get, now=NOW, clock=FakeClock(), sleep=lambda s: None, budget=0.5)
            self.assertEqual(d["lastFailed"], {"public_power:DE": "2026-12-21T07:40:00Z"})
            calls = []
            g.refresh(tmp, get=self.fake_get(calls), now=NOW + timedelta(minutes=30), clock=FakeClock(),
                      sleep=lambda s: None, budget=0.5)
            first = [c for c in calls if c.startswith("public_power")][0]
            self.assertNotIn("country=de", first)

    def test_old_entries_are_dropped(self):
        clock = FakeClock()
        with tempfile.TemporaryDirectory() as tmp:
            g.refresh(tmp, get=self.fake_get([]), now=NOW, clock=clock, sleep=clock.sleep, budget=30)
            later = NOW + timedelta(days=8)
            d = g.refresh(tmp, get=self.fake_get([]), now=later, clock=FakeClock(), sleep=lambda s: None, budget=1)
            self.assertTrue(all(r["fetchedAt"] >= "2026-12-29" for r in d["countries"].values()))


if __name__ == "__main__":
    unittest.main()
