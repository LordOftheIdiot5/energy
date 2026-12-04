import csv,io,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import eia930_us_grid as e
from test_eia930_us_grid import fixture,NOW
class Renewable(unittest.TestCase):
    def source(self):
        r=csv.DictReader(io.StringIO(fixture().decode()))
        fields=list(e.RENEWABLE_COLUMNS.values())
        f=io.StringIO();w=csv.DictWriter(f,fieldnames=r.fieldnames+fields);w.writeheader()
        for row in r:w.writerow(dict(row,**dict(zip(fields,["-2","","100","0"]))))
        return f.getvalue().encode()
    def test_signed_and_null_separate(self):
        raw=self.source();d=e.summarize(raw,NOW,e.url_for(NOW.date()))
        d["renewableGeneration"]=e.renewable_projection(raw,d);self.assertTrue(e.validate_public(d))
        x=d["renewableGeneration"]["authorities"][0]["hourly"][0]
        self.assertEqual([x[k] for k in e.RENEWABLE_COLUMNS],[-2,None,100,0])
        x["solarWithoutStorageMW"]="12"
        with self.assertRaises(ValueError):e.validate_public(d)
    def test_unapproved_schema(self):
        raw=fixture();d=e.summarize(raw,NOW,e.url_for(NOW.date()))
        with self.assertRaises(ValueError):e.renewable_projection(raw,d)
if __name__=="__main__":unittest.main()
