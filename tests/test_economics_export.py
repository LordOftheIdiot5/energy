import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import economics_export as X  # noqa: E402
import build_public_site as B  # noqa: E402

NOTICE = "Physical benchmark economics. They are not profit, EBITDA, realised prices, company results or forecasts."


def model(mid="fertiliser.urea_gas", value=180.0, label="Urea less gas feedstock", kind="estimated"):
    return {"model_id": mid, "label": label, "unit": "USD/t", "kind": kind, "coverage": "complete", "status": "ready",
            "latest": {"period": "2026-11", "value": value,
                       "inputs": [{"key": "urea", "series_id": "WB-MONTHLY|price|urea", "source": "World Bank"}]}}


def fake(calls, overview=None, fail_company=False):
    overview = overview or {"schema": "nordl.economics.overview.v1", "notice": NOTICE, "models": [model()],
                            "benchmarks": [{"id": "urea", "source": "World Bank", "licence": "CC BY 4.0"}],
                            "companies": [{"id": "YAR.OL", "name": "Yara", "exposures": [{"model": "fertiliser.urea_gas", "status": "ready"}]},
                                          {"id": "ORSTED.CO", "name": "Ørsted", "exposures": [{"model": "power.capture_price", "status": "blocked"}]}]}

    def read(path, params=()):
        calls.append((path, list(params)))
        if path.endswith("/overview"):
            return overview
        if fail_company:
            raise OSError("down")
        return {"company": {"id": dict(params)["id"]}, "panels": [model()]}
    return read


class EconomicsExport(unittest.TestCase):
    def test_build_reads_overview_and_only_computable_companies(self):
        calls = []
        d = X.build(fake(calls))
        self.assertEqual([c[0] for c in calls], ["/api/v1/economics/overview", "/api/v1/economics/company"])
        self.assertEqual(calls[1][1], [("id", "YAR.OL")])
        self.assertEqual(list(d["companies"]), ["YAR.OL"])
        self.assertEqual(d["schema"], "nordl.economics.export.v1")

    def test_company_failure_does_not_block_overview(self):
        d = X.build(fake([], fail_company=True))
        self.assertEqual(d["companies"], {})

    def test_validation_rejects_bad_wording_kind_values_and_provenance(self):
        good = X.build(fake([]))
        for mutate in (lambda m: m.update(label="Refining profit"), lambda m: m.update(kind="guess"),
                       lambda m: m["latest"].update(value=float("nan")), lambda m: m["latest"].update(inputs=[{"series_id": "x"}])):
            bad = json.loads(json.dumps(good))
            mutate(bad["overview"]["models"][0])
            with self.assertRaises(ValueError):
                X.validate(bad)
        nothing = json.loads(json.dumps(good))
        nothing["overview"]["models"][0]["latest"] = None
        with self.assertRaises(ValueError):
            X.validate(nothing)
        unattributed = json.loads(json.dumps(good))
        unattributed["overview"]["benchmarks"][0]["licence"] = ""
        with self.assertRaises(ValueError):
            X.validate(unattributed)

    def test_refresh_keeps_last_good_and_respects_interval(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / X.NAME
            now = datetime(2026, 12, 19, 12, tzinfo=timezone.utc)
            recent = {"generated_at": (now - timedelta(hours=1)).isoformat(), "keep": 1}
            path.write_text(json.dumps(recent), encoding="utf-8")
            self.assertEqual(X.refresh(tmp, now), recent)  # inside the interval: no network
            old = {"generated_at": (now - timedelta(hours=7)).isoformat(), "keep": 2}
            path.write_text(json.dumps(old), encoding="utf-8")
            import os
            saved = os.environ.pop("ENERGY_READ_TOKEN", None)
            try:
                with self.assertRaises(ValueError):
                    X.refresh(tmp, now)
            finally:
                if saved is not None:
                    os.environ["ENERGY_READ_TOKEN"] = saved
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), old)

    def test_public_build_ships_it_only_when_present_and_valid(self):
        self.assertNotIn("economics-v1.json", B.DATA)
        B.validate_economics(X.build(fake([])))
        with self.assertRaises(ValueError):
            B.validate_economics({"schema": "x"})


if __name__ == "__main__":
    unittest.main()
