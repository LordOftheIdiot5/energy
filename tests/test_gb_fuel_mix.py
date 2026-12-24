import json,tempfile,sys,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import gb_fuel_mix as g
NOW=datetime(2026,12,13,19,5,tzinfo=timezone.utc)
def fixture(latest=datetime(2026,12,13,18,30,tzinfo=timezone.utc),n=47):
    out=[]
    for i in range(n):
        t=latest-timedelta(minutes=30*(n-1-i))
        data=[{"fuelType":k,"generation":v} for k,v in (("BIOMASS",3000),("CCGT",10000+i),("COAL",0),("INTFR",400),("INTGRNL",74),("NUCLEAR",4050),("PS",250),("WIND",13000))]
        out.append({"startTime":t.strftime("%Y-%m-%dT%H:%M:00Z"),"settlementPeriod":(i%48)+1,"data":data})
    return json.dumps(out).encode()
class GBFuel(unittest.TestCase):
    def test_projection(self):
        d=g.project(fixture(),NOW);self.assertTrue(g.validate(d,NOW))
        self.assertEqual(len(d["rows"]),47);self.assertEqual(d["latestSourceTime"],"2026-12-13T18:30:00Z")
        self.assertEqual(d["rows"][-1]["fuels"]["CCGT"],10046);self.assertEqual(d["rows"][-1]["fuels"]["INTGRNL"],74)
        self.assertIn("Elexon Limited copyright and database right",d["attribution"])
        self.assertIn("excludes embedded solar",d["note"]);self.assertNotIn("market-index",json.dumps(d))
    def test_rejects(self):
        def edit(fn):
            d=json.loads(fixture());fn(d);return json.dumps(d).encode()
        cases=[edit(lambda d:d[0]["data"].append({"fuelType":"SOLARX","generation":5})),
               edit(lambda d:d[0]["data"].append({"fuelType":"WIND","generation":5})),
               edit(lambda d:d[0]["data"][1].update(generation=-5)),
               edit(lambda d:d[0]["data"][1].update(generation=None)),
               edit(lambda d:d[0]["data"][1].update(generation=1e9)),
               edit(lambda d:d.append(d[0])),
               edit(lambda d:d[-1].update(startTime="2026-12-13T19:30:00Z")),
               edit(lambda d:d[3].update(startTime="2026-12-13T08:15:00Z")),
               edit(lambda d:d[3].update(extra=1)),
               edit(lambda d:d[3].update(data=[{"fuelType":"OIL","generation":0}])),
               json.dumps({"data":[]}).encode(),b"[]"]
        for raw in cases:
            with self.assertRaises(ValueError):g.project(raw,NOW)
    def test_interconnector_and_pumping_may_be_negative(self):
        d=json.loads(fixture());d[-1]["data"]+= [{"fuelType":"INTNSL","generation":-1200}]
        d[-1]["data"]=[x if x["fuelType"]!="PS" else {"fuelType":"PS","generation":-300} for x in d[-1]["data"]]
        p=g.project(json.dumps(d).encode(),NOW);self.assertEqual((p["rows"][-1]["fuels"]["INTNSL"],p["rows"][-1]["fuels"]["PS"]),(-1200,-300))
    def test_last_good_and_no_regression(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td);g.refresh(p,lambda:fixture(),NOW);old=(p/g.NAME).read_bytes()
            with self.assertRaises(ValueError):g.refresh(p,lambda:b"{}",NOW)
            with self.assertRaises(ValueError):g.refresh(p,lambda:fixture(datetime(2026,12,13,17,0,tzinfo=timezone.utc)),NOW)
            self.assertEqual((p/g.NAME).read_bytes(),old)
    def test_earlier_half_hours_are_kept_up_to_36_hours(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td);day=timedelta(hours=1)
            g.refresh(p,lambda:fixture(datetime(2026,12,13,0,30,tzinfo=timezone.utc)),NOW-18*day)
            d=g.refresh(p,lambda:fixture(),NOW);t=[g.utc(r["startUtc"]) for r in d["rows"]]
            self.assertEqual(len(t),72);self.assertEqual(t,[t[-1]-g.STEP*n for n in range(71,-1,-1)])           # 36 hours in a row
            self.assertEqual(d["rows"][-47:],g.project(fixture(),NOW)["rows"])                                   # Elexon's own answer is untouched
            self.assertIn("Half-hours before 2026-12-12T19:30:00Z are kept",d["note"]);self.assertTrue(g.validate(d,NOW))
            self.assertEqual(g.refresh(p,lambda:fixture(),NOW)["rows"],d["rows"])                                # again: nothing grows or doubles
            holed=json.loads(fixture());del holed[5]
            self.assertEqual(len(g.refresh(p,lambda:json.dumps(holed).encode(),NOW)["rows"]),71)                # a half-hour Elexon withdraws stays out
if __name__=="__main__":unittest.main()
