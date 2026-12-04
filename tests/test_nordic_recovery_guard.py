import json,tempfile,unittest,sys
from pathlib import Path
from datetime import datetime,timezone,timedelta
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from nordic_recovery_guard import decide,needs_collection,SPECS,LICENSE
NOW=datetime(2026,12,4,15,0,tzinfo=timezone.utc)
def fixture(name,collection,observations):
    _,provider,ids,fields=SPECS[name]
    return {"schema_version":1,"provider":provider,"license":LICENSE,"generated":(NOW-timedelta(minutes=collection)).isoformat(),
      "rows":[{"id":i,"endTime":(NOW-timedelta(minutes=a)).isoformat(),"datasetId":181,"unit":"MW",**dict.fromkeys(fields,0)} for i,a in zip(ids,observations)]}
class NordicRecoveryGuard(unittest.TestCase):
    def test_collection_and_observation_age_are_independent(self):
        for name in SPECS:
            ages=[300]*len(SPECS[name][2])
            self.assertTrue(needs_collection(fixture(name,180,ages),name,NOW))
            self.assertFalse(needs_collection(fixture(name,20,ages),name,NOW))
            self.assertFalse(needs_collection(fixture(name,300,[30]*len(ages)),name,NOW))
    def test_danish_zone_minimum_and_missing_series(self):
        self.assertTrue(needs_collection(fixture("dk",180,[30,300]),"dk",NOW))
        with self.assertRaises(ValueError):needs_collection(fixture("dk",180,[30]),"dk",NOW)
    def test_independent_sources_and_invalid_snapshot(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            (root/SPECS["dk"][0]).write_text(json.dumps(fixture("dk",10,[10,20])))
            self.assertEqual(decide(root,NOW),{"dk":False,"fi":True})
            (root/SPECS["fi"][0]).write_text(json.dumps(fixture("fi",10,[10])))
            self.assertEqual(decide(root,NOW),{"dk":False,"fi":False})
            (root/SPECS["dk"][0]).write_text("{}")
            self.assertEqual(decide(root,NOW),{"dk":True,"fi":False})
if __name__=="__main__":unittest.main()
