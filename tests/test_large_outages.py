import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import large_outages as m

PLANTS = {"rows": [["L1", "Gravelines nuclear power plant", "FR", "nuclear", 5706.0, 2.1, 51.0, ""],
                   ["L2", "Twin power station", "DE", "gas", 800.0, 9.0, 50.0, ""],
                   ["L3", "Twin power plant", "DE", "gas", 500.0, 10.0, 51.0, ""],
                   ["L4", "Irsching power station", "DE", "gas", 1400.0, 11.6, 48.8, ""]]}


def plant(unit, name="", zone="FR", fuel="Nuclear", total=900.0, i="1"):
    return {"id": "entsoe:" + i, "source": "entsoe-plants", "what": "plant", "plant": name, "unit": unit, "unitEic": "x",
            "fuel": fuel, "zone": zone, "kind": "fault", "start": "2026-12-20T00:00:00Z", "end": "2026-12-30T00:00:00Z",
            "updated": "2026-12-22T08:00:00Z", "mwTotal": total, "mwOut": total, "mwAvailable": 0.0}


LINE = {"id": "entsoe:l", "source": "entsoe-lines", "what": "line", "from": "FR", "to": "ES", "kind": "planned",
        "start": "2026-12-20T00:00:00Z", "end": "2026-12-30T00:00:00Z", "updated": None, "mwOut": None, "mwTotal": None,
        "mwAvailable": 1200.0, "assets": [{"eic": "10T-1", "name": "Line A"}, {"eic": "10T-2", "name": ""}]}


def shared(*rows, generated="2026-12-23T16:00:00Z"):
    src = [{"id": "entsoe-" + w, "name": w, "url": "https://transparency.entsoe.eu/", "licence": "x", "credit": "ENTSO-E",
            "asOf": generated, "openLicence": w == "lines", "termsUrl": "y"} for w in ("lines", "plants")]
    return {"schemaVersion": 1, "source": "ENTSO-E Transparency Platform", "generated": generated, "sources": src,
            "outages": list(rows)}


def ref(*a, **k):
    return m.project(shared(plant(*a, **k)), PLANTS)["outages"][0]


class LargeOutageTest(unittest.TestCase):
    def test_certain_match_gives_place(self):
        r = ref("GRAVELINES 1")
        self.assertEqual((r["plantRef"], r["country"], r["lon"], r["lat"], r["mwOut"]), ("L1", "FR", 2.1, 51.0, 900.0))
        self.assertEqual(set(r), set(m.FIELDS))

    def test_never_a_guess(self):
        for r in (ref("GRAVELINES 1", fuel="Gas"), ref("GRAVELINES 1", zone="BE"), ref("GRAVELINES NORD 1"),
                  ref("GRAVELINES 1", total=9000.0), ref("Twin 1", zone="DE-LU", fuel="Gas", total=300.0),
                  ref("1"), ref("GRAVELINES 1", fuel="Unknown")):
            self.assertEqual((r["plantRef"], r["lon"], r["lat"]), (None, None, None))

    def test_shared_zone_gets_a_country_only_from_the_plant(self):
        self.assertEqual(ref("KW Irsching Block 5", zone="DE-LU", fuel="Gas")["country"], "DE")
        self.assertIsNone(ref("Other 5", zone="DE-LU", fuel="Gas")["country"])
        self.assertEqual(ref("Other", zone="NO2")["country"], "NO")

    def test_line(self):
        r = m.project(shared(LINE), PLANTS)["outages"][0]
        self.assertEqual((r["name"], r["zone"], r["country"], r["mwOut"]), ("Line A; 10T-2", "FR>ES", None, None))

    def test_validate_refuses_unknown_source_and_bad_rows(self):
        good = m.project(shared(plant("A")), PLANTS)
        for change in ({"source": "nordpool"}, {"kind": "maybe"}, {"mwOut": float("nan")}, {"lon": 1.0}, {"extra": 1}):
            with self.assertRaises(ValueError):
                m.validate({**good, "outages": [{**good["outages"][0], **change}]})

    def test_refresh_keeps_the_newer_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / m.PLANTS).write_text(json.dumps(PLANTS), encoding="utf-8")
            m.refresh(tmp, lambda url, timeout: shared(plant("GRAVELINES 1")))
            first = (Path(tmp) / m.NAME).read_text(encoding="utf-8")
            m.refresh(tmp, lambda url, timeout: shared(generated="2026-12-23T12:00:00Z"))
            with self.assertRaises(ValueError):
                m.refresh(tmp, lambda url, timeout: {"schemaVersion": 9})
            self.assertEqual((Path(tmp) / m.NAME).read_text(encoding="utf-8"), first)


if __name__ == "__main__":
    unittest.main()
