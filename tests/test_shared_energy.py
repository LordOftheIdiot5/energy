import copy,json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from open_history import append
from publication_policy import project_shared
from shared_energy import refresh_shared,validate_shared

DAY={"startUtc":"2026-12-21T00:00:00Z","endUtc":"2026-12-22T00:00:00Z","status":"ok"}
def point(**value):return {"startUtc":"2026-12-21T00:00:00Z","resolutionMinutes":15,"curveType":"A03",**value}
LOAD={**DAY,"id":"load-forecast:NO1","kind":"day_ahead_load_forecast","zone":"NO1","article":"6.1.b","unit":"MW","points":[point(mw=4388.0)]}
FLOW={**DAY,"id":"flow:NO1:SE3","kind":"physical_flow","from":"NO1","to":"SE3","article":"12.1.g","unit":"MW","points":[point(mw=0.0)]}
PRICE={**DAY,"id":"imbalance-price:NO1","kind":"imbalance_price","zone":"NO1","article":"17.1.g","unit":"EUR/MWh","points":[point(price=157.49,category="excess_balance")]}
OUTAGE={**DAY,"id":"transmission-unavailability:NO1:SE3","kind":"transmission_unavailability","from":"NO1","to":"SE3","article":"10.1","unit":"MW","status":"skipped_time_budget"}

def source(*series,generated="2026-12-22T12:00:00Z"):
    return copy.deepcopy({"schemaVersion":1,"generated":generated,"source":"ENTSO-E Transparency Platform","sourceUrl":"https://transparency.entsoe.eu/","license":"CC BY 4.0","licenseUrl":"https://creativecommons.org/licenses/by/4.0/","changes":"Selected areas.","series":list(series)})

class SharedEnergy(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name);self.path=self.root/"entsoe-open.json"
    def refresh(self,doc):refresh_shared(self.path,lambda url,timeout:doc)
    def stored(self):return json.loads(self.path.read_text(encoding="utf-8"))

    def test_extra_kinds_are_dropped_and_readers_accept_the_file(self):
        self.refresh(source(LOAD,PRICE,FLOW,OUTAGE))
        d=self.stored()
        self.assertEqual(d["series"],[LOAD,FLOW])
        self.assertIn("keeps only",d["changes"])
        self.assertEqual(validate_shared(d),d)
        self.assertEqual(project_shared(d),d)
        self.assertEqual(append(self.root,{"generated":"2026-12-22T12:05:00+00:00"}),2)

    def test_supported_file_is_stored_unchanged(self):
        self.refresh(source(LOAD,FLOW))
        self.assertEqual(self.stored(),source(LOAD,FLOW))

    def test_malformed_supported_series_rejects_the_file(self):
        self.refresh(source(LOAD,generated="2026-12-21T12:00:00Z"));before=self.path.read_bytes()
        for bad in ({**FLOW,"unit":"kW"},{**FLOW,"article":"17.1.g"},{**FLOW,"points":[point(mw=None)]},{**FLOW,"points":[point(mw=float("nan"))]},{k:v for k,v in FLOW.items() if k!="kind"}):
            with self.subTest(bad=bad),self.assertRaises(ValueError):self.refresh(source(LOAD,bad,PRICE))
            self.assertEqual(self.path.read_bytes(),before)

    def test_points_in_dropped_kinds_do_not_count(self):
        with self.assertRaisesRegex(ValueError,"No reported points"):self.refresh(source({**LOAD,"status":"retained"},PRICE))
        self.assertFalse(self.path.exists())

    def test_older_source_keeps_the_current_file(self):
        self.refresh(source(LOAD,PRICE));before=self.path.read_bytes()
        self.refresh(source(FLOW,PRICE,generated="2026-12-20T12:00:00Z"))
        self.assertEqual(self.path.read_bytes(),before)

if __name__=="__main__":unittest.main()
