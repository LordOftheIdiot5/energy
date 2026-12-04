import json,tempfile,sys,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import gb_renewable_mix as g
NOW=datetime(2026,12,4,15,0,tzinfo=timezone.utc)
def fixture():
    rows=[{"DATETIME":(NOW-timedelta(minutes=30*i)).isoformat()[:-6],"WIND":100+i,"WIND_EMB":0,"SOLAR":None if i==1 else 10} for i in range(96) if i!=2]
    fields=[{"id":"DATETIME","type":"timestamp","info":{"description":"Source timestamp UTC"}}]+[{"id":k,"type":"numeric"} for k in g.FIELDS]
    return {"success":True,"result":{"resource_id":g.RESOURCE,"sort":"DATETIME desc","fields":fields,"records":rows}}
class GBMix(unittest.TestCase):
    def test_alignment_and_nulls(self):
        d=g.project(json.dumps(fixture()).encode(),NOW);self.assertTrue(g.validate(d,NOW))
        self.assertEqual(len(d["rows"]),48);self.assertEqual(d["rows"][-1]["WIND"],100)
        self.assertEqual(d["rows"][-1]["WIND_EMB"],0)
        self.assertIsNone(d["rows"][-2]["SOLAR"])
        self.assertTrue(all(d["rows"][-3][k] is None for k in g.FIELDS))
    def test_wrong_schema_duplicate_and_future(self):
        for kind in ("duplicate","future","new_field"):
            d=fixture();r=d["result"]
            if kind=="duplicate":r["records"].append(r["records"][0])
            elif kind=="future":r["records"][0]["DATETIME"]="2026-12-04T15:30:00"
            else:r["fields"].append({"id":"NEW_SOLAR","type":"numeric"})
            with self.assertRaises(ValueError):g.project(json.dumps(d).encode(),NOW)
    def test_last_good_retained_on_failure(self):
        with tempfile.TemporaryDirectory() as td:
            p=Path(td);g.refresh(p,lambda:json.dumps(fixture()).encode(),NOW)
            old=(p/g.NAME).read_bytes()
            with self.assertRaises(ValueError):g.refresh(p,lambda:b"{}",NOW)
            self.assertEqual((p/g.NAME).read_bytes(),old)
if __name__=="__main__":unittest.main()
