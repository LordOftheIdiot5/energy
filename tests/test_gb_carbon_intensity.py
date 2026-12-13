import json,tempfile,sys,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import gb_carbon_intensity as g
NOW=datetime(2026,12,13,19,5,tzinfo=timezone.utc)
def period(t,forecast,actual=None,index="moderate"):
    return {"from":g.stamp(t),"to":g.stamp(t+g.STEP),"intensity":{"forecast":forecast,"actual":actual,"index":index}}
def fixture(now=NOW):
    base=g.floor(now)
    past=[period(base-g.STEP*(49-i),100+i,90+i if i<40 else None,"low") for i in range(49)]
    # The API repeats the boundary period in both windows.
    ahead=[past[-1]]+[period(base+g.STEP*i,151+i) for i in range(29)]
    return json.dumps({"data":past}).encode(),json.dumps({"data":ahead}).encode()
class GBCarbon(unittest.TestCase):
    def test_projection_labels_forecast_and_actual(self):
        d=g.project(fixture(),NOW);self.assertTrue(g.validate(d,NOW))
        self.assertEqual(d["currentPeriodUtc"],"2026-12-13T19:00Z")
        cur=[r for r in d["rows"] if r["status"]=="current"];self.assertEqual(len(cur),1)
        self.assertEqual((cur[0]["forecast"],cur[0]["actual"]),(151,None))
        self.assertTrue(all(r["actual"] is None for r in d["rows"] if r["status"]=="forecast"))
        self.assertEqual(d["rows"][0]["actual"],90);self.assertIsNone(d["rows"][45]["actual"])
        self.assertEqual(len(d["rows"]),49+29)
        self.assertEqual(d["units"],"gCO2/kWh");self.assertIn("CC BY 4.0",d["attribution"])
    def test_rejects_bad_payloads(self):
        past,ahead=fixture()
        def edit(raw,fn):
            d=json.loads(raw);fn(d);return json.dumps(d).encode()
        cases=[
            (edit(past,lambda d:d["data"][3]["intensity"].update(index="extreme")),ahead),
            (edit(past,lambda d:d["data"][3]["intensity"].update(forecast=-4)),ahead),
            (edit(past,lambda d:d["data"][3]["intensity"].update(forecast=12.5)),ahead),
            (edit(past,lambda d:d["data"][3]["intensity"].update(extra=1)),ahead),
            (edit(past,lambda d:d["data"].pop(10)),ahead),
            (edit(past,lambda d:d["data"][-1]["intensity"].update(forecast=999)),ahead),
            (past,edit(ahead,lambda d:d["data"][5]["intensity"].update(actual=120))),
            (past,edit(ahead,lambda d:d["data"][4].update(to=d["data"][5]["to"]))),
            (past,edit(ahead,lambda d:d["data"][0]["intensity"].update(forecast=1))),
            (past,json.dumps({"data":[]}).encode()),
            (past,b"<html>"),
            (past,json.dumps({"data":json.loads(ahead)["data"],"error":"x"}).encode()),
        ]
        for raws in cases:
            with self.assertRaises((ValueError,json.JSONDecodeError)):g.project(raws,NOW)
    def test_missing_current_period(self):
        past,ahead=fixture();d=json.loads(ahead);d["data"]=d["data"][:1]
        with self.assertRaises(ValueError):g.project((past,json.dumps(d).encode()),NOW)
    def test_last_good_retained_and_no_regression(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td);g.refresh(p,lambda now:fixture(),NOW)
            old=(p/g.NAME).read_bytes()
            with self.assertRaises(ValueError):g.refresh(p,lambda now:(b"{}",b"{}"),NOW)
            self.assertEqual((p/g.NAME).read_bytes(),old)
            earlier=NOW-timedelta(hours=1)
            with self.assertRaises(ValueError):g.refresh(p,lambda now:fixture(earlier),NOW)
            self.assertEqual((p/g.NAME).read_bytes(),old)
            later=NOW+timedelta(minutes=30);g.refresh(p,lambda now:fixture(later),later)
            self.assertEqual(json.loads((p/g.NAME).read_text())["currentPeriodUtc"],"2026-12-13T19:30Z")
if __name__=="__main__":unittest.main()
